/* ══════════════════════════════════════════════════════════════════════════
   Sites of the graph: pairs of anchors, their clusters, and whether a
   stretch is sealed (PLAN-merge.md in eg3/claude-memory, 2026-11-03).

   Rule D keys a site by the anchor before and the anchor after a walk
   reads with a bubble between. Where walks differ over one stretch of
   reference but anchor different nodes, the pairs overlap, and the place
   is one site to the graph: a snarl (Paten et al. 2018; vg deconstruct's
   record), the smallest pair of nodes every walk through the stretch
   enters and leaves by. The merge finds it: overlapping pairs join into
   a cluster, and a cluster whose outer anchors seal the stretch - every
   way in through the one, every way out through the other, nothing
   between linked outside - is one merged site. A cluster that does not
   seal (the band cut inside it, or an edge out) stays as its pairs.

   Nothing here reads bases: the pairs come from the pointer's pass over
   the walks, the seal from the graph's edges.
   ══════════════════════════════════════════════════════════════════════════ */

/** A pair of anchors by reference step index. */
export interface Pair {
  k0: number;
  k1: number;
}

/** A cluster of pairs overlapping on the reference, with its outer anchors. */
export interface Cluster {
  k0: number;
  k1: number;
  pairs: Pair[];
}

/**
 * Pairs joined by overlap on the reference. A pair's stretch is the
 * reference between its anchors; two stretches overlap when they share a
 * base, or when one is an insertion site (no base) lying strictly inside
 * the other. Two insertion sites at one place are one pair. Pairs that
 * only touch at an anchor are not joined: that anchor is a node both read,
 * the boundary between two sites. `pos[k]` is the reference coordinate of
 * step k's first base.
 */
export function clustersOf(pairs: Pair[], pos: number[]): Cluster[] {
  void pos;
  const distinct = new Map<string, Pair>();
  for (const p of pairs) distinct.set(`${p.k0}>${p.k1}`, p);
  const list = [...distinct.values()].sort((a, b) => a.k0 - b.k0 || a.k1 - b.k1);
  /* Two pairs are one site unless the node between them is anchored by
     both: their open spans of reference steps, (k0, k1), must not meet.
     An anchor of the one lying strictly inside the other's span is a
     node that other walk skips, so no boundary; two insertion sites at
     one place are one pair; an insertion site right after a pair's exit
     touches it at that anchor only and stays apart. */
  const clusters: Cluster[] = [];
  for (const p of list) {
    /* The pairs come in order of their first anchor, so every pair q already in a cluster
       starts at or before p, and their open spans meet exactly when q ends after p starts
       (max(k0) < min(k1), p's own span being open): the cluster's own end says whether one
       of its pairs does, without asking each. And only the last cluster can: a cluster was
       begun by a pair that every cluster before it had ended at or before, and the pairs
       since start no earlier, so none of those has grown or will. */
    const into = clusters[clusters.length - 1];
    if (!into || !(into.k1 > p.k0)) {
      clusters.push({ k0: p.k0, k1: p.k1, pairs: [p] });
      continue;
    }
    into.pairs.push(p);
    into.k0 = Math.min(into.k0, p.k0);
    into.k1 = Math.max(into.k1, p.k1);
  }
  return clusters.sort((a, b) => a.k0 - b.k0);
}

/** An oriented node, "id+" or "id-". */
export type Handle = string;
export const handleOf = (id: string, reverse: boolean): Handle => `${id}${reverse ? "-" : "+"}`;
export const flipHandle = (h: Handle): Handle => `${h.slice(0, -1)}${h.endsWith("+") ? "-" : "+"}`;
export const nodeOfHandle = (h: Handle) => h.slice(0, -1);

/** The graph's edges over oriented nodes, both strands. */
export interface Adjacency {
  out: Map<Handle, Set<Handle>>;
  inn: Map<Handle, Set<Handle>>;
}

/** Adjacency from the worker's edge lists (a link `from -> to` under the
    node it leaves, with each end's strand), both strands of each. */
export function adjacencyOf(edges: Record<string, Array<{ to: string; from_is_reverse?: boolean; to_is_reverse?: boolean }>>): Adjacency {
  const out = new Map<Handle, Set<Handle>>();
  const inn = new Map<Handle, Set<Handle>>();
  const link = (a: Handle, b: Handle) => {
    if (!out.has(a)) out.set(a, new Set());
    if (!inn.has(b)) inn.set(b, new Set());
    out.get(a)!.add(b);
    inn.get(b)!.add(a);
  };
  for (const [from, list] of Object.entries(edges)) {
    for (const e of list) {
      link(handleOf(from, !!e.from_is_reverse), handleOf(String(e.to), !!e.to_is_reverse));
      link(handleOf(String(e.to), !e.to_is_reverse), handleOf(from, !e.from_is_reverse));
    }
  }
  return { out, inn };
}

/**
 * Whether the stretch from the entrance to the exit is sealed in the
 * graph: going forward from the entrance's inner side, without passing
 * the exit, reaches a set of nodes that the exit closes; none of them is
 * entered from outside or leaves to outside; nothing reaches the
 * entrance again or the exit's far side; and going backward from the exit
 * without passing the entrance reaches the same set, so every node inside
 * leads to the exit and the exit is not bypassed. A superbubble (Onodera
 * et al. 2013), vg's ultrabubble: a snarl with no cycle and no tip.
 * Returns the interior node ids when sealed, null when not.
 *
 * `stop` ends the search early with "not sealed": it names the handles
 * from which the search could only go on to fail (see `sealStops`). The
 * answer is the same with or without it; a stretch that does not seal is
 * otherwise followed out over the rest of the band before it fails.
 */
export function sealedInterior(adj: Adjacency, entrance: Handle, exit: Handle, stop?: (h: Handle) => boolean): Set<string> | null {
  const entranceFlip = flipHandle(entrance);
  const exitFlip = flipHandle(exit);
  const seen = new Set<Handle>([entrance]);
  const stack = [entrance];
  while (stack.length) {
    const v = stack.pop()!;
    if (v === exit) continue;
    for (const w of adj.out.get(v) ?? []) {
      if (w === entrance || w === entranceFlip || w === exitFlip) return null;
      if (stop && w !== exit && stop(w)) return null;
      if (!seen.has(w)) {
        seen.add(w);
        stack.push(w);
      }
    }
  }
  if (!seen.has(exit)) return null;
  for (const v of seen) {
    if (v === entrance || v === exit) continue;
    for (const u of adj.inn.get(v) ?? []) if (!seen.has(u)) return null;
    for (const w of adj.out.get(v) ?? []) if (!seen.has(w)) return null;
  }
  for (const u of adj.inn.get(exit) ?? []) if (!seen.has(u)) return null;
  if (!sameBackward(adj, entrance, exit, seen)) return null;
  const interior = new Set<string>();
  for (const v of seen) if (v !== entrance && v !== exit) interior.add(nodeOfHandle(v));
  return interior;
}

/**
 * The early stops of the seal's search for a site between two steps of
 * the band's reference walk (PLAN-speed.md section 1). `stops(k0, k1)`
 * names the handles at which `sealedInterior`, asked about the stretch
 * from step k0 to step k1, is bound to answer "not sealed", so that it can
 * answer there at once. A handle is a stop when the reference reads its
 * node exactly once, at step k, and
 *
 *   - k < k0, on either strand: on the reference's strand the reference's
 *     own edges lead from it into the entrance, which fails the search; on
 *     the other strand its in-edges lead back, step by step, to the
 *     entrance's other strand, which the search never takes in, so a node
 *     inside is entered from outside;
 *   - k > k1, on the strand opposite the reference's: its out-edges lead
 *     to the exit's other strand, which fails the search;
 *   - k > k1, on the reference's strand, where the band's last reference
 *     node cannot reach the exit: the search takes in every reference node
 *     after it, the last one too, and seals only if going backward from
 *     the exit reaches them all, so only if the last one leads back to the
 *     exit. Where it can (a repeat that loops back into the exit) the
 *     handle is no stop, and the search runs as before.
 *
 * A node the reference reads inside the site, more than once, or not at
 * all is never a stop. Whether the last node reaches a handle is one
 * search of the band, made here once.
 *
 * `inner(exit)` is the third case alone, for a stretch whose ends are any
 * two handles (a site inside an allele): where the band's last reference
 * node cannot reach the exit, a handle on the reference's strand, read
 * once at step k, is a stop unless the exit is itself a later step of the
 * reference on its strand (the search would end there, sealed or not,
 * before taking in the rest). From such a handle the search follows the
 * reference's own edges to the band's last node, or fails on the way at
 * the entrance or at the entrance's or exit's other strand. Undefined
 * where the last node reaches the exit: no stop, the search as before.
 */
export interface SealStops {
  site(k0: number, k1: number): (h: Handle) => boolean;
  inner(exit: Handle): ((h: Handle) => boolean) | undefined;
}
export function sealStops(steps: ReadonlyArray<{ id: string; reverse: boolean }>, adj: Adjacency): SealStops {
  const reachedFromLast = new Set<Handle>();
  const last = steps[steps.length - 1];
  if (last) {
    const from = handleOf(last.id, last.reverse);
    reachedFromLast.add(from);
    const stack = [from];
    while (stack.length) {
      const v = stack.pop()!;
      for (const w of adj.out.get(v) ?? []) {
        if (!reachedFromLast.has(w)) {
          reachedFromLast.add(w);
          stack.push(w);
        }
      }
    }
  }
  /* The step of each node the reference reads once. */
  const stepOf = new Map<string, number>();
  const readTwice = new Set<string>();
  steps.forEach((step, k) => {
    if (stepOf.has(step.id)) readTwice.add(step.id);
    else stepOf.set(step.id, k);
  });
  for (const id of readTwice) stepOf.delete(id);
  const onStrand = (h: Handle, k: number) => h === handleOf(steps[k].id, steps[k].reverse);
  return {
    site(k0, k1) {
      const exit = steps[k1];
      /* The reasons above follow the reference's walk from the stop to the
         entrance, the exit's other strand or the band's end, and need it
         to meet the site's own two nodes nowhere else on the way. */
      if (readTwice.has(steps[k0].id) || readTwice.has(exit.id)) return () => false;
      const lastReachesExit = reachedFromLast.has(handleOf(exit.id, exit.reverse));
      return (h) => {
        const k = stepOf.get(nodeOfHandle(h));
        if (k === undefined) return false;
        if (k < k0) return true;
        if (k <= k1) return false;
        return !onStrand(h, k) || !lastReachesExit;
      };
    },
    inner(exit) {
      if (reachedFromLast.has(exit) || readTwice.has(nodeOfHandle(exit))) return undefined;
      /* The exit's step, where it is a step of the reference on its strand. */
      const exitStep = stepOf.get(nodeOfHandle(exit));
      const exitAt = exitStep !== undefined && onStrand(exit, exitStep) ? exitStep : -1;
      return (h) => {
        const k = stepOf.get(nodeOfHandle(h));
        return k !== undefined && onStrand(h, k) && exitAt <= k;
      };
    },
  };
}

/** The nodes reached backward from the exit, not through the entrance,
    are exactly the nodes reached forward: the superbubble's second half. */
function sameBackward(adj: Adjacency, entrance: Handle, exit: Handle, forward: Set<Handle>): boolean {
  const back = new Set<Handle>([exit]);
  const stack = [exit];
  while (stack.length) {
    const v = stack.pop()!;
    if (v === entrance) continue;
    for (const u of adj.inn.get(v) ?? []) {
      if (!forward.has(u)) return false;
      if (!back.has(u)) {
        back.add(u);
        stack.push(u);
      }
    }
  }
  return back.size === forward.size;
}

/**
 * The band keeps only the edges between its own nodes, so a stretch can
 * look sealed in the band and leak in the whole graph. With the graph's
 * own records at hand - `successors(id, reverse)` giving the node ids an
 * oriented node leads to, null where the record is not known - every
 * interior node's edges on both strands, the entrance's inner side and
 * the exit's inner side are checked against the whole graph.
 */
export function leaksInGraph(
  interior: Set<string>,
  entrance: { id: string; reverse: boolean },
  exit: { id: string; reverse: boolean },
  successors: (id: string, reverse: boolean) => string[] | null,
): boolean {
  const inside = (id: string) => interior.has(id) || id === entrance.id || id === exit.id;
  const check = (id: string, reverse: boolean) => {
    const next = successors(id, reverse);
    if (next === null) return true;
    return next.some((n) => !inside(n));
  };
  if (check(entrance.id, entrance.reverse)) return true;
  if (check(exit.id, !exit.reverse)) return true;
  for (const id of interior) if (check(id, false) || check(id, true)) return true;
  return false;
}

/* ══════════════════════════════════════════════════════════════════════════
   The same checks on numbers (2026-12-19, PLAN-one-walk.md fix 9).

   The checks above follow tables of sets of handle names ("12+"). A band's
   tally asks them about nearly every node, and making the names and the
   sets cost more than the checks. Here the band's links are two lists of
   numbers, a handle is its place in the band's list of handles, and a
   search marks the places it has seen in a list of numbers. The answers are
   the same; the checks above stay for the test tools and as the reference
   these are compared with.
   ══════════════════════════════════════════════════════════════════════════ */

/** The band's links by number. A handle (2 * node id + strand) has a place
    in `handles`; the lists hold places. */
export interface Links {
  /** The handles, ascending. */
  handles: number[];
  /** A handle's place, -1 for one the band does not hold. */
  at(handle: number): number;
  /** The place of each handle's other strand. */
  flip: Int32Array;
  /** The places a place leads to: `outTo[outStart[i] .. outStart[i] + outLen[i])`, in the order
      adjacencyOf lists them. `inn` the same for the places that lead to it. */
  outStart: Int32Array;
  outLen: Int32Array;
  outTo: Int32Array;
  innStart: Int32Array;
  innLen: Int32Array;
  innTo: Int32Array;
  /** Two lists of marks for a search, and the number the current search marks with. */
  seen: Int32Array;
  back: Int32Array;
  search: number;
}

/**
 * The links of a band. `handles` are every handle of the band, both strands
 * of each node, ascending; `stored` gives, for a handle, the handles its
 * stored links lead to (each link in one of its two forms, see adjacencyOf).
 * Both forms are noted, in the order adjacencyOf notes them, each once.
 */
export function linksOf(handles: number[], stored: (handle: number, each: (to: number) => void) => void): Links {
  const n = handles.length;
  const place = new Map<number, number>();
  for (let i = 0; i < n; i++) place.set(handles[i], i);
  const at = (handle: number) => place.get(handle) ?? -1;
  const flip = new Int32Array(n);
  for (let i = 0; i < n; i++) {
    flip[i] = at(handles[i] % 2 === 0 ? handles[i] + 1 : handles[i] - 1);
    if (flip[i] < 0) throw new Error(`The band holds one strand only of handle ${handles[i]}`);
  }
  const from: number[] = [];
  const to: number[] = [];
  for (let i = 0; i < n; i++) {
    stored(handles[i], (successor) => {
      const j = at(successor);
      if (j < 0) return;
      from.push(i, flip[j]);
      to.push(j, flip[i]);
    });
  }
  const outStart = new Int32Array(n + 1);
  const innStart = new Int32Array(n + 1);
  for (let k = 0; k < from.length; k++) {
    outStart[from[k] + 1] += 1;
    innStart[to[k] + 1] += 1;
  }
  for (let i = 0; i < n; i++) {
    outStart[i + 1] += outStart[i];
    innStart[i + 1] += innStart[i];
  }
  const outTo = new Int32Array(from.length);
  const innTo = new Int32Array(from.length);
  const outLen = new Int32Array(n);
  const innLen = new Int32Array(n);
  /* A link noted twice counts once, as in a set (a link to a node's own other
     strand is its own other form). */
  const add = (list: Int32Array, start: number, len: Int32Array, i: number, value: number) => {
    const end = start + len[i];
    for (let p = start; p < end; p++) if (list[p] === value) return;
    list[end] = value;
    len[i] += 1;
  };
  for (let k = 0; k < from.length; k++) {
    add(outTo, outStart[from[k]], outLen, from[k], to[k]);
    add(innTo, innStart[to[k]], innLen, to[k], from[k]);
  }
  return { handles, at, flip, outStart, outLen, outTo, innStart, innLen, innTo, seen: new Int32Array(n), back: new Int32Array(n), search: 0 };
}

/**
 * sealedInterior on numbers: whether the stretch from the entrance to the
 * exit (two handles) is sealed. Returns the places the search took in, the
 * entrance's and the exit's among them, in the order it met them; null when
 * the stretch is not sealed. `stop` is asked about a place.
 */
export function sealedPlaces(links: Links, entrance: number, exit: number, stop?: (place: number) => boolean): number[] | null {
  const e = links.at(entrance);
  const x = links.at(exit);
  /* A handle the band does not hold has no link: the search stays where it
     starts, or never reaches the exit. */
  if (e < 0 || x < 0) return entrance === exit ? [] : null;
  const { flip, outStart, outLen, outTo, innStart, innLen, innTo, seen, back } = links;
  if (links.search === 2147483647) {
    /* The marks are 32-bit: begun again before a search's number could pass the largest. */
    seen.fill(0);
    back.fill(0);
    links.search = 0;
  }
  const mark = (links.search += 1);
  const entranceFlip = flip[e];
  const exitFlip = flip[x];
  const taken = [e];
  seen[e] = mark;
  const stack = [e];
  while (stack.length) {
    const v = stack.pop()!;
    if (v === x) continue;
    for (let p = outStart[v], end = p + outLen[v]; p < end; p++) {
      const w = outTo[p];
      if (w === e || w === entranceFlip || w === exitFlip) return null;
      if (stop && w !== x && stop(w)) return null;
      if (seen[w] !== mark) {
        seen[w] = mark;
        taken.push(w);
        stack.push(w);
      }
    }
  }
  if (seen[x] !== mark) return null;
  for (const v of taken) {
    if (v === e || v === x) continue;
    for (let p = innStart[v], end = p + innLen[v]; p < end; p++) if (seen[innTo[p]] !== mark) return null;
    for (let p = outStart[v], end = p + outLen[v]; p < end; p++) if (seen[outTo[p]] !== mark) return null;
  }
  for (let p = innStart[x], end = p + innLen[x]; p < end; p++) if (seen[innTo[p]] !== mark) return null;
  /* Backward from the exit, not through the entrance: the same places. */
  let reached = 1;
  back[x] = mark;
  stack.push(x);
  while (stack.length) {
    const v = stack.pop()!;
    if (v === e) continue;
    for (let p = innStart[v], end = p + innLen[v]; p < end; p++) {
      const u = innTo[p];
      if (seen[u] !== mark) return null;
      if (back[u] !== mark) {
        back[u] = mark;
        reached += 1;
        stack.push(u);
      }
    }
  }
  return reached === taken.length ? taken : null;
}

/** sealStops on numbers: `steps` are the reference walk's handles; the stops
    are asked about a place, `inner` about an exit handle. */
export interface PlaceStops {
  site(k0: number, k1: number): (place: number) => boolean;
  inner(exit: number): ((place: number) => boolean) | undefined;
}
export function placeStops(steps: number[], links: Links): PlaceStops {
  const n = links.handles.length;
  const { outStart, outLen, outTo, flip } = links;
  const reachedFromLast = new Uint8Array(n);
  const last = steps.length ? links.at(steps[steps.length - 1]) : -1;
  if (last >= 0) {
    reachedFromLast[last] = 1;
    const stack = [last];
    while (stack.length) {
      const v = stack.pop()!;
      for (let p = outStart[v], end = p + outLen[v]; p < end; p++) {
        const w = outTo[p];
        if (!reachedFromLast[w]) {
          reachedFromLast[w] = 1;
          stack.push(w);
        }
      }
    }
  }
  /* The step of each node the reference reads once, by node and by the
     places of its two strands. */
  const node = (handle: number) => Math.floor(handle / 2);
  const stepOf = new Map<number, number>();
  const readTwice = new Set<number>();
  steps.forEach((handle, k) => {
    if (stepOf.has(node(handle))) readTwice.add(node(handle));
    else stepOf.set(node(handle), k);
  });
  for (const id of readTwice) stepOf.delete(id);
  const stepAt = new Int32Array(n).fill(-1);
  const placeOfStep = steps.map((handle) => links.at(handle));
  for (const k of stepOf.values()) {
    const i = placeOfStep[k];
    if (i < 0) continue;
    stepAt[i] = k;
    stepAt[flip[i]] = k;
  }
  return {
    site(k0, k1) {
      if (readTwice.has(node(steps[k0])) || readTwice.has(node(steps[k1]))) return () => false;
      const exitPlace = placeOfStep[k1];
      const lastReachesExit = exitPlace >= 0 && reachedFromLast[exitPlace] === 1;
      return (place) => {
        const k = stepAt[place];
        if (k < 0) return false;
        if (k < k0) return true;
        if (k <= k1) return false;
        return place !== placeOfStep[k] || !lastReachesExit;
      };
    },
    inner(exit) {
      const x = links.at(exit);
      if ((x >= 0 && reachedFromLast[x] === 1) || readTwice.has(node(exit))) return undefined;
      /* The exit's step, where it is a step of the reference on its strand. */
      const exitStep = stepOf.get(node(exit));
      const exitAt = exitStep !== undefined && exit === steps[exitStep] ? exitStep : -1;
      return (place) => {
        const k = stepAt[place];
        return k >= 0 && place === placeOfStep[k] && exitAt <= k;
      };
    },
  };
}
