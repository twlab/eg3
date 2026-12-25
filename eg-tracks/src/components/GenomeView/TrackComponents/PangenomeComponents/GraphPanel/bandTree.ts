/* A site's commonest version and the versions against it, from a band's nodes and links. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */

/** The part of a band model the site trees read. Segments 0..R-1 are the reference's steps, R.. the
    nodes off it; a link's ends are segment ends (0 the first point, 1 the last). */
export interface BandGraph {
  R: number;
  SID: Int32Array;
  SLEN: Int32Array;
  LA: Int32Array;
  LAE: Uint8Array;
  LB: Int32Array;
  LBE: Uint8Array;
  LH: Int32Array;
  CM0: Int32Array;
  CMEM: Int32Array;
  SITE_LINKS: number[][];
  refEndX(i: number, e: number): number;
  graphs: Map<number, SiteGraph>;
}

interface Edge {
  a: number;
  b: number;
  h: number;
}
/** Where a version leaves (enters) the reference or another version: an oriented node, its haplotypes,
    and the place (bases on the reference, or along the version it leaves). */
interface Port {
  v: number;
  h: number;
  x?: number;
  pos?: number;
}
interface SiteGraph {
  outE: Map<number, Edge[]>;
  inE: Map<number, Edge[]>;
  edges: Edge[];
  entries: Port[];
  exits: Port[];
  tree: TreeNode | false | null;
}

/** A version: its nodes in order (segs), the bases before each (cum, at least 1 a node), its length
    L, its other versions (kids), the links that skip along it (a deletion inside it). */
export interface TreeNode {
  path: number[];
  segs: number[];
  cum: number[];
  L: number;
  kids: TreeNode[];
  skips: [number, number][];
  pIn?: number;
  pOut?: number;
  w?: number;
  dead?: boolean;
  deep?: number;
  xIn?: number;
  xOut?: number;
}

/** A site's graph over oriented nodes: v = 2 * segment + (0 forward, 1 reverse). */
function siteGraph(G: BandGraph, c: number): SiteGraph {
  let g = G.graphs.get(c);
  if (g) return g;
  const outE = new Map<number, Edge[]>(),
    inE = new Map<number, Edge[]>(),
    edges: Edge[] = [],
    entries: Port[] = [],
    exits: Port[] = [];
  const push = (m: Map<number, Edge[]>, key: number, e: Edge) => {
    let a = m.get(key);
    if (!a) m.set(key, (a = []));
    a.push(e);
  };
  const isRef = (s: number) => s < G.R;
  for (const n of G.SITE_LINKS[c]) {
    const a = G.LA[n],
      b = G.LB[n],
      va = 2 * a + (G.LAE[n] === 1 ? 0 : 1),
      vb = 2 * b + (G.LBE[n] === 0 ? 0 : 1);
    if (!isRef(a) && !isRef(b)) {
      const e = { a: va, b: vb, h: G.LH[n] };
      edges.push(e);
      push(outE, va, e);
      push(inE, vb, e);
    } else if (isRef(a)) entries.push({ v: vb, x: G.refEndX(a, G.LAE[n]), h: G.LH[n] });
    else exits.push({ v: va, x: G.refEndX(b, G.LBE[n]), h: G.LH[n] });
  }
  g = { outE, inE, edges, entries, exits, tree: null };
  G.graphs.set(c, g);
  return g;
}

interface Best {
  w: number;
  len: number;
  prev: number;
  prevId: number;
  pos: number | undefined;
  x: number | undefined;
}
interface Widest {
  path: number[];
  w: number;
  pIn: number | undefined;
  pOut: number | undefined;
  xIn: number | undefined;
  xOut: number | undefined;
  dead: boolean;
}
/** The widest path (most haplotypes by its weakest link) from an entry to an exit; ties: the longer,
    then the lower node id. Nodes are taken in an order that follows the links (Kahn's; a cycle's back
    links dropped). No way out: a dead end, the widest reach from its entry. */
function widest(G: BandGraph, g: SiteGraph, segs: Set<number>, entries: Port[], exits: Port[]): Widest | null {
  const SID = G.SID,
    SLEN = G.SLEN;
  let rev = false;
  if (!entries.length && exits.length) {
    rev = true;
    [entries, exits] = [exits, entries];
  }
  const outOf = (v: number): Edge[] => (rev ? g.inE.get(v) : g.outE.get(v)) || [],
    far = (e: Edge) => (rev ? e.a : e.b);
  const V = new Set<number>();
  for (const s of segs) {
    V.add(2 * s);
    V.add(2 * s + 1);
  }
  const indeg = new Map<number, number>();
  for (const v of V)
    for (const e of outOf(v)) {
      const w = far(e);
      if (V.has(w)) indeg.set(w, (indeg.get(w) || 0) + 1);
    }
  const used = [...V].filter((v) => g.outE.has(v) || g.inE.has(v) || entries.some((x) => x.v === v));
  const order: number[] = [],
    seen = new Set<number>();
  const byId = (p: number, q: number) => SID[p >> 1] - SID[q >> 1] || p - q;
  let ready = used.filter((v) => !indeg.get(v)).sort(byId);
  while (order.length < used.length) {
    if (!ready.length) {
      const left = used.filter((v) => !seen.has(v)).sort(byId);
      ready = [left[0]];
    }
    const v = ready.shift() as number;
    if (seen.has(v)) continue;
    seen.add(v);
    order.push(v);
    for (const e of outOf(v)) {
      const w = far(e);
      if (!V.has(w) || seen.has(w)) continue;
      indeg.set(w, (indeg.get(w) as number) - 1);
      if (indeg.get(w) === 0) ready.push(w);
    }
  }
  const best = new Map<number, Best>();
  const better = (w: number, len: number, prevId: number, cur: Best | undefined) =>
    !cur || w > cur.w || (w === cur.w && (len > cur.len || (len === cur.len && prevId < cur.prevId)));
  for (const en of entries) {
    if (!V.has(en.v)) continue;
    const len = SLEN[en.v >> 1];
    if (better(en.h, len, -1, best.get(en.v))) best.set(en.v, { w: en.h, len, prev: -1, prevId: -1, pos: en.pos, x: en.x });
  }
  const done = new Set<number>();
  for (const u of order) {
    done.add(u);
    const bu = best.get(u);
    if (!bu) continue;
    for (const e of outOf(u)) {
      const v = far(e);
      if (!V.has(v) || done.has(v)) continue;
      const w = Math.min(bu.w, e.h),
        len = bu.len + SLEN[v >> 1];
      if (better(w, len, SID[u >> 1], best.get(v))) best.set(v, { w, len, prev: u, prevId: SID[u >> 1], pos: bu.pos, x: bu.x });
    }
  }
  let end: number | null = null,
    endW = -1,
    endLen = -1,
    exitPos: number | undefined = 0,
    exitX: number | undefined = 0,
    dead = false;
  for (const ex of exits) {
    const b = best.get(ex.v);
    if (!b) continue;
    const w = Math.min(b.w, ex.h);
    if (w > endW || (w === endW && b.len > endLen)) {
      end = ex.v;
      endW = w;
      endLen = b.len;
      exitPos = ex.pos;
      exitX = ex.x;
    }
  }
  if (end === null) {
    dead = true;
    for (const [v, b] of best)
      if (b.w > endW || (b.w === endW && b.len > endLen)) {
        end = v;
        endW = b.w;
        endLen = b.len;
      }
    if (end === null) return null;
  }
  const path: number[] = [];
  for (let v: number = end, guard = 0; v !== -1 && guard < 100000; v = (best.get(v) as Best).prev, guard++) path.push(v);
  path.reverse();
  const b0 = best.get(path[0]) as Best;
  let pIn = b0.pos,
    pOut = dead ? b0.pos : exitPos,
    xIn = b0.x,
    xOut = dead ? b0.x : exitX;
  if (rev) {
    path.reverse();
    [pIn, pOut] = [pOut, pIn];
    [xIn, xOut] = [xOut, xIn];
  }
  return { path, w: endW, pIn, pOut, xIn, xOut, dead };
}

/** A group's shape, without the zoom: its commonest version and, against it, the other versions (all depths). */
function decompose(G: BandGraph, g: SiteGraph, segs: Set<number>, path: number[]): TreeNode {
  const SID = G.SID,
    SLEN = G.SLEN;
  const trunkSegs = path.map((v) => v >> 1),
    idx = new Map(trunkSegs.map((s, i) => [s, i] as [number, number]));
  const cum = [0];
  for (const s of trunkSegs) cum.push(cum[cum.length - 1] + Math.max(1, SLEN[s]));
  const L = cum[cum.length - 1];
  const left = new Set([...segs].filter((s) => !idx.has(s)));
  /* links that skip along it (a deletion inside it): from one of its nodes to a later or earlier one */
  const skips: [number, number][] = [];
  for (let i = 0; i < path.length; i++)
    for (const e of g.outE.get(path[i]) || []) {
      const j = idx.get(e.b >> 1);
      if (j !== undefined && j !== i + 1 && path[j] === e.b) skips.push([cum[i + 1], cum[j]]);
    }
  /* the other nodes, as groups joined by links */
  const kids: TreeNode[] = [],
    done = new Set<number>();
  for (const s0 of [...left].sort((p, q) => SID[p] - SID[q])) {
    if (done.has(s0)) continue;
    const sub = new Set([s0]),
      st = [s0];
    done.add(s0);
    while (st.length) {
      const s = st.pop() as number;
      for (const v of [2 * s, 2 * s + 1])
        for (const e of [...(g.outE.get(v) || []), ...(g.inE.get(v) || [])]) {
          for (const o of [e.a >> 1, e.b >> 1])
            if (left.has(o) && !done.has(o)) {
              done.add(o);
              sub.add(o);
              st.push(o);
            }
        }
    }
    /* where it leaves this version and comes back, in bases along it; from anywhere else: its start or its end */
    const ins: Port[] = [],
      outs: Port[] = [];
    for (const s of sub)
      for (const v of [2 * s, 2 * s + 1]) {
        for (const e of g.inE.get(v) || [])
          if (!sub.has(e.a >> 1)) {
            const i = idx.get(e.a >> 1);
            ins.push({ v, h: e.h, pos: i !== undefined ? cum[i + 1] : 0 });
          }
        for (const e of g.outE.get(v) || [])
          if (!sub.has(e.b >> 1)) {
            const i = idx.get(e.b >> 1);
            outs.push({ v, h: e.h, pos: i !== undefined ? cum[i] : L });
          }
      }
    for (const en of g.entries) if (sub.has(en.v >> 1)) ins.push({ v: en.v, h: en.h, pos: 0 });
    for (const ex of g.exits) if (sub.has(ex.v >> 1)) outs.push({ v: ex.v, h: ex.h, pos: L });
    const wp = widest(G, g, sub, ins, outs);
    if (!wp) continue;
    const node = decompose(G, g, sub, wp.path);
    Object.assign(node, { pIn: wp.pIn, pOut: wp.pOut, w: wp.w, dead: wp.dead });
    kids.push(node);
  }
  return { path, segs: trunkSegs, cum, L, kids, skips };
}

/** The longest version anywhere under this one, in bases: a short version may carry a long one. */
export function deepL(kid: TreeNode): number {
  if (kid.deep === undefined) {
    let m = kid.L;
    for (const g of kid.kids) m = Math.max(m, deepL(g));
    kid.deep = m;
  }
  return kid.deep;
}

/** Group c's tree, worked out once; false when it has no path. */
export function siteTree(G: BandGraph, c: number): TreeNode | false {
  const g = siteGraph(G, c);
  if (g.tree !== null) return g.tree;
  const segs = new Set<number>();
  for (let m = G.CM0[c]; m < G.CM0[c + 1]; m++) segs.add(G.CMEM[m]);
  const ent = g.entries.map((e) => ({ ...e, pos: e.x })),
    ext = g.exits.map((e) => ({ ...e, pos: e.x }));
  const wp = widest(G, g, segs, ent, ext);
  g.tree = wp ? Object.assign(decompose(G, g, segs, wp.path), { xIn: wp.xIn, xOut: wp.xOut, w: wp.w, dead: wp.dead }) : false;
  return g.tree;
}
