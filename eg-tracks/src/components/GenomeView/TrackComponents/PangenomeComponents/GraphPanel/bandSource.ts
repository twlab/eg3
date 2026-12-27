/* The band source: a band of the graph (nodes, links, sites) made ready for the layout. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */
import {
  BRANCH_ROOM,
  CAP_FR,
  END_GAP,
  FOLD_PX,
  HUMP_WIDE,
  PANEL_H,
  ROOM,
  KER,
  KR,
  LANE,
  LANE_K,
  LANE_MIN,
  LARGE_MIN,
  LONG_FR,
  LONG_PX,
  LOOP_STYLE,
  MAX_DEPTH,
  MIN_LEGS,
  OWN_PX,
  SQ2,
  STEP,
} from "./constants";
import { at, laneCurve, levelOf, loopShape, lowerBound, mkCurve, slice } from "./geometry";
import type { Curve, Pt } from "./geometry";
import { deepL, siteTree } from "./bandTree";
import type { BandGraph, TreeNode } from "./bandTree";
import { blockMaxOf } from "./plan";
import type { Del, ModelCore, Plan, RidgeSites, Shape, Trunk } from "./plan";
import type { GraphBand } from "./types";

/** A band ready for the layout. Loop candidates are the band's groups: nodes off the reference
    joined by links, numbered by where they first touch the reference. */
export interface BandModel extends ModelCore, BandGraph {
  kind: "band";
  source: GraphBand;
  S: number;
  HAPS: Int32Array;
  RX: Float64Array;
  REV: Uint8Array;
  BAND0: number;
  BAND1: number;
  COMPOF: Int32Array;
  CBASES: Float64Array;
  /* the site list: FROM, REF, SIZE (the longest way, the reference's included), ways */
  N: number;
  FROM: Int32Array;
  REF: Int32Array;
  SIZE: Int32Array;
  /** Each group's largest listed site inside its span (-1: none). */
  REP: Int32Array;
}

export function makeBandModel(src: GraphBand): BandModel {
  /* segments 0..R-1 are the reference's steps, R.. the nodes off it */
  const R = src.refLen.length,
    M = src.nodeLen.length,
    S = R + M;
  const SID = new Int32Array(S),
    SLEN = new Int32Array(S),
    HAPS = new Int32Array(S).fill(-1);
  const RX = new Float64Array(R + 1),
    REV = new Uint8Array(R);
  const segOfId = new Map<number, number>();
  {
    let x = src.refStart;
    for (let i = 0; i < R; i++) {
      const id = src.refId[i];
      SID[i] = id;
      SLEN[i] = src.refLen[i];
      RX[i] = x;
      x += src.refLen[i];
      segOfId.set(id, i);
    }
    RX[R] = x;
    for (let i = 0; i < R; i++) if (src.refRev[i]) REV[i] = 1;
    for (let j = 0; j < M; j++) {
      const s = R + j,
        id = src.nodeId[j];
      SID[s] = id;
      SLEN[s] = src.nodeLen[j];
      HAPS[s] = src.nodeHaps[j];
      segOfId.set(id, s);
    }
  }
  const BAND0 = RX[0],
    BAND1 = RX[R];
  /* links as segment ends: end 0 = the first point, 1 = the last; leaving forward is through the last */
  const NL = src.linkFrom.length;
  const LA = new Int32Array(NL),
    LAE = new Uint8Array(NL),
    LB = new Int32Array(NL),
    LBE = new Uint8Array(NL),
    LH = new Int32Array(NL);
  for (let n = 0; n < NL; n++) {
    const h = src.linkFrom[n],
      h2 = src.linkTo[n];
    const a = segOfId.get(Math.floor(h / 2)),
      b = segOfId.get(Math.floor(h2 / 2));
    if (a === undefined || b === undefined) {
      LA[n] = -1;
      continue;
    }
    LA[n] = a;
    LAE[n] = h % 2 === 0 ? 1 : 0;
    LB[n] = b;
    LBE[n] = h2 % 2 === 0 ? 0 : 1;
    LH[n] = src.linkHaps[n];
  }
  const isRef = (s: number) => s < R;
  /* where a reference step's end lies: a forward step's first point is its first base */
  const refEndX = (i: number, e: number) => ((e === 1) !== (REV[i] === 1) ? RX[i + 1] : RX[i]);

  /* groups: nodes off the reference joined by links (union-find); their span where they touch the reference */
  const COMPOF = new Int32Array(S).fill(-1);
  const par = new Int32Array(M);
  for (let j = 0; j < M; j++) par[j] = j;
  const find = (j: number) => {
    while (par[j] !== j) {
      par[j] = par[par[j]];
      j = par[j];
    }
    return j;
  };
  for (let n = 0; n < NL; n++)
    if (LA[n] >= 0 && !isRef(LA[n]) && !isRef(LB[n])) {
      const a = find(LA[n] - R),
        b = find(LB[n] - R);
      if (a !== b) par[a] = b;
    }
  const lo0 = new Float64Array(M).fill(Infinity),
    hi0 = new Float64Array(M).fill(-Infinity),
    bases0 = new Float64Array(M);
  for (let j = 0; j < M; j++) bases0[find(j)] += SLEN[R + j];
  /* a link between two reference steps whose ends lie apart skips reference: a deletion */
  const DELS: [number, number, number][] = [];
  for (let n = 0; n < NL; n++) {
    if (LA[n] < 0) continue;
    const a = LA[n],
      b = LB[n];
    if (isRef(a) !== isRef(b)) {
      const [r, re, o] = isRef(a) ? [a, LAE[n], b] : [b, LBE[n], a];
      const x = refEndX(r, re),
        c = find(o - R);
      if (x < lo0[c]) lo0[c] = x;
      if (x > hi0[c]) hi0[c] = x;
    } else if (isRef(a)) {
      const xa = refEndX(a, LAE[n]),
        xb = refEndX(b, LBE[n]);
      if (xa !== xb) DELS.push([Math.min(xa, xb), Math.max(xa, xb), n]);
    }
  }
  const roots: number[] = [];
  for (let j = 0; j < M; j++) if (find(j) === j && lo0[j] <= hi0[j]) roots.push(j);
  roots.sort((p, q) => lo0[p] - lo0[q] || p - q);
  const NC = roots.length,
    CLO = new Float64Array(NC),
    CHI = new Float64Array(NC),
    CBASES = new Float64Array(NC),
    CM0 = new Int32Array(NC + 1);
  const cidOfRoot = new Map(roots.map((r, c) => [r, c] as [number, number]));
  {
    const cnt = new Int32Array(NC);
    for (let j = 0; j < M; j++) {
      const c = cidOfRoot.get(find(j));
      if (c !== undefined) {
        COMPOF[R + j] = c;
        cnt[c]++;
      }
    }
    for (let c = 0; c < NC; c++) {
      CLO[c] = lo0[roots[c]];
      CHI[c] = hi0[roots[c]];
      CBASES[c] = bases0[roots[c]];
      CM0[c + 1] = CM0[c] + cnt[c];
    }
  }
  const CMEM = new Int32Array(CM0[NC]);
  {
    const fill = CM0.slice(0, NC);
    for (let s = R; s < S; s++) {
      const c = COMPOF[s];
      if (c >= 0) CMEM[fill[c]++] = s;
    }
  }
  let MAX_SPAN = 0;
  for (let c = 0; c < NC; c++) MAX_SPAN = Math.max(MAX_SPAN, CHI[c] - CLO[c]);
  DELS.sort((p, q) => p[0] - q[0]);
  const DEL_LO = Float64Array.from(DELS, (d) => d[0]);
  let MAX_DEL = 0;
  for (const d of DELS) MAX_DEL = Math.max(MAX_DEL, d[1] - d[0]);
  /* the links of each group */
  const SITE_LINKS: number[][] = Array.from({ length: NC }, () => []);
  for (let n = 0; n < NL; n++) {
    if (LA[n] < 0) continue;
    const c = !isRef(LA[n]) ? COMPOF[LA[n]] : !isRef(LB[n]) ? COMPOF[LB[n]] : -1;
    if (c >= 0) SITE_LINKS[c].push(n);
  }

  /* the site list; a site's size is its longest way, the reference's own included */
  const N = src.siteFrom.length,
    FROM = src.siteFrom,
    REF = src.siteRef,
    SIZE = new Int32Array(N);
  for (let i = 0; i < N; i++) {
    let sz = REF[i];
    for (let q = src.siteWay0[i]; q < src.siteWay0[i + 1]; q++) if (src.wayBases[q] > sz) sz = src.wayBases[q];
    SIZE[i] = sz;
  }
  /* each group's largest listed site whose reference span lies in the group's span; its size is the
     group's size (the group's own bases off the reference when it has none) */
  const REP = new Int32Array(NC).fill(-1),
    CSIZE = new Float64Array(NC);
  for (let c = 0; c < NC; c++) {
    for (let i = lowerBound(FROM, CLO[c]); i < N && FROM[i] <= CHI[c]; i++)
      if (FROM[i] + REF[i] <= CHI[c] && (REP[c] < 0 || SIZE[i] > SIZE[REP[c]])) REP[c] = i;
    CSIZE[c] = REP[c] >= 0 ? SIZE[REP[c]] : CBASES[c];
  }

  /* every group and every deletion, by its middle, for the ridge */
  const ridgeSites: RidgeSites = (() => {
    const all: [number, number, number][] = [];
    for (let c = 0; c < NC; c++) all.push([(CLO[c] + CHI[c]) / 2, CBASES[c], c]);
    DELS.forEach(([a, b], d) => all.push([(a + b) / 2, b - a, -1 - d]));
    all.sort((p, q) => p[0] - q[0]);
    const size = Float64Array.from(all, (x) => x[1]);
    return { pos: Float64Array.from(all, (x) => x[0]), size, id: Int32Array.from(all, (x) => x[2]), big: size };
  })();
  /* the ridge's scale at a zoom level: the 5th and 95th percentile of smoothed counts over the level's
     columns that hold a site under half a pixel (up to 2,000 of them, evenly spread) */
  const coreLevels = new Map<number, { kq: number; p5: number; p95: number }>();
  const coreLevel = (L: number) => {
    let lv = coreLevels.get(L);
    if (lv) return lv;
    const kq = Math.pow(SQ2, L),
      thr = FOLD_PX / kq,
      cnt = new Map<number, number>();
    for (let i = 0; i < ridgeSites.pos.length; i++)
      if (ridgeSites.size[i] < thr) {
        const c = Math.floor((ridgeSites.pos[i] - BAND0) * kq);
        cnt.set(c, (cnt.get(c) || 0) + 1);
      }
    const held = [...cnt.keys()].sort((p, q) => p - q),
      Sn = Math.min(2000, held.length),
      vals = new Float64Array(Sn);
    for (let t = 0; t < Sn; t++) {
      const c = held[Math.floor(((t + 0.5) / Sn) * held.length)];
      let v = 0;
      for (let d = -KR; d <= KR; d++) v += (cnt.get(c + d) || 0) * KER[d + KR];
      vals[t] = v;
    }
    vals.sort();
    lv = { kq, p5: Sn ? vals[Math.floor(0.05 * (Sn - 1))] : 0, p95: Sn ? vals[Math.floor(0.95 * (Sn - 1))] : 0 };
    coreLevels.set(L, lv);
    return lv;
  };

  const m: BandModel = {
    kind: "band",
    source: src,
    contig: src.contig,
    haplotypes: src.haplotypes,
    origin: BAND0,
    n: NC,
    clo: CLO,
    chi: CHI,
    measure: CBASES,
    blockMax: blockMaxOf(CBASES),
    csize: CSIZE,
    maxSpan: MAX_SPAN,
    R,
    S,
    SID,
    SLEN,
    HAPS,
    RX,
    REV,
    BAND0,
    BAND1,
    LA,
    LAE,
    LB,
    LBE,
    LH,
    COMPOF,
    CBASES,
    CM0,
    CMEM,
    SITE_LINKS,
    refEndX,
    graphs: new Map(),
    N,
    FROM,
    REF,
    SIZE,
    REP,
    ridgeSites,
    sm: { k: NaN, plans: new Map(), shapes: new Map() },
    sprites: new Map(),
    trunk(c: number): Trunk | null {
      const t = siteTree(m, c);
      return t ? { xIn: t.xIn as number, xOut: t.xOut as number, L: t.L, w: t.w as number } : null;
    },
    /* a loop's colour: the haplotypes through the longest node of its commonest version */
    spriteHaps(c: number): number {
      const t = siteTree(m, c);
      if (!t) return 0;
      let longest = t.segs[0];
      for (const s of t.segs) if (SLEN[s] > SLEN[longest]) longest = s;
      return HAPS[longest];
    },
    skipSmall: (c: number, k: number) => CSIZE[c] < LARGE_MIN && CBASES[c] * k < OWN_PX,
    laneDrawn: (c: number, k: number) => CBASES[c] * k >= OWN_PX,
    shape: (p: Plan, cap: number, k: number) => siteShape(m, p.c, k, cap, p),
    /* the deletions in [lo, hi] half a pixel wide or more */
    dels(lo: number, hi: number, k: number): Del[] {
      const out: Del[] = [];
      for (let d = lowerBound(DEL_LO, lo - MAX_DEL); d < DELS.length && DELS[d][0] <= hi; d++) {
        const [a, b] = DELS[d];
        if (b >= lo && (b - a) * k >= FOLD_PX - 1e-9) out.push({ a, b, site: -1 });
      }
      return out;
    },
    ridgeScale(k: number): [number, number] {
      const lv = coreLevel(levelOf(k));
      return [lv.p5 * (lv.kq / k), lv.p95 * (lv.kq / k)];
    },
    binsInto() {},
    /* one blue line; a step long enough on screen is its own stroke with a gap at each end,
       shorter ones are joined into runs */
    refSegments(vs: number, ve: number, k: number, W: number): [number, number][] {
      const SX = (x: number) => (x - vs) * k;
      const iA = Math.max(0, lowerBound(RX, vs) - 1),
        iB = Math.min(R - 1, lowerBound(RX, ve));
      const out: [number, number][] = [];
      /* a piece turned round by the clamp lies wholly off the canvas (the view is past the band): none */
      const add = (x0: number, x1: number) => {
        if (x1 >= x0) out.push([x0, x1]);
      };
      let ra: number | null = null,
        rb = 0;
      const flush = () => {
        if (ra !== null) {
          add(Math.max(-10, ra), Math.min(W + 10, rb));
          ra = null;
        }
      };
      for (let i = iA; i <= iB; i++) {
        const a = SX(RX[i]),
          b = SX(RX[i + 1]);
        if (b - a >= 2 * END_GAP + 1) {
          flush();
          add(Math.max(-10, a + END_GAP), Math.min(W + 10, b - END_GAP));
        } else {
          if (ra === null) ra = a;
          rb = b;
        }
      }
      flush();
      return out;
    },
  };
  return m;
}

/* ---- one group laid against its curve: its nodes along it, the other versions beside it or standing on it ---- */
function placeNodes(m: BandModel, cv: Curve, segs: number[], out: Shape): void {
  let tot = 0;
  for (const s of segs) tot += Math.max(1, m.SLEN[s]);
  let acc = 0;
  for (const s of segs) {
    const l = Math.max(1, m.SLEN[s]),
      a = (acc / tot) * cv.len,
      b = ((acc + l) / tot) * cv.len;
    acc += l;
    if (b - a >= 2 * END_GAP + 1) out.nodes.push({ seg: s, pts: slice(cv, a + END_GAP, b - END_GAP), haps: m.HAPS[s] });
    else if (b - a >= 0.5) out.nodes.push({ seg: s, pts: slice(cv, a, b), haps: m.HAPS[s] });
    else {
      const p = at(cv, (a + b) / 2);
      out.nodes.push({ seg: s, pts: [[p[0], p[1]]], dot: true, haps: m.HAPS[s] });
    }
  }
}
function track(out: Shape, pts: Pt[]): void {
  for (const p of pts) if (p[1] > out.top) out.top = p[1];
}
interface LaneItem {
  kid: TreeNode;
  sIn: number;
  sOut: number;
  len: number;
  minLane: number;
  parent?: LaneItem;
  s0?: number;
  s1?: number;
  a?: number;
  b?: number;
  lane?: number;
}
function layoutGroup(m: BandModel, cv: Curve, tree: TreeNode, depth: number, k: number, out: Shape): void {
  placeNodes(m, cv, tree.segs, out);
  const L = tree.L,
    toS = (p: number) => (p / L) * cv.len;
  /* a deletion inside it: a low grey bow on the outer side */
  for (const [p0, p1] of tree.skips) {
    const s0 = toS(p0),
      s1 = toS(p1),
      pts: Pt[] = [];
    if (Math.abs(s1 - s0) < LANE_MIN && k < LANE_K) continue;
    for (let i = 0; i <= 12; i++) {
      const t = i / 12,
        s = s0 + (s1 - s0) * t,
        q = at(cv, s),
        hh = 4 * Math.sin(Math.PI * t);
      pts.push([q[0] + q[2] * hh, q[1] + q[3] * hh]);
    }
    out.links.push(pts);
  }
  /* the other versions: longer ones stand on it as loops, the rest go in lanes */
  const lanes: LaneItem[] = [],
    CAP = CAP_FR * (LOOP_STYLE === "hump" ? ROOM : PANEL_H);
  for (const kid of tree.kids) {
    const pIn = kid.pIn as number,
      pOut = kid.pOut as number;
    const sIn = toS(Math.min(pIn, pOut)),
      sOut = toS(Math.max(pIn, pOut)),
      stretch = sOut - sIn,
      len = kid.L * k;
    const long = !kid.dead && depth + 1 <= MAX_DEPTH && len > stretch + Math.max(LONG_PX, LONG_FR * stretch);
    if (kid.dead && depth + 1 <= MAX_DEPTH) {
      /* a dead end: a straight stalk outward from where it hangs, its true length up to the cap */
      const q = at(cv, sIn),
        l = Math.min(len, CAP);
      const st = mkCurve(Float64Array.of(q[0], q[0] + q[2] * l), Float64Array.of(q[1], q[1] + q[3] * l), 1);
      placeAll(m, st, kid, out);
      continue;
    }
    if (!long) {
      /* zoomed out: a small version is left out, unless it carries a long one */
      if (stretch < LANE_MIN && k < LANE_K && deepL(kid) * k < LONG_PX) continue;
      lanes.push({ kid, sIn, sOut, len, minLane: 1 });
      continue;
    }
    if (LOOP_STYLE === "hump") {
      /* a longer version: a strand that leaves the one it stands on level with it, rises over it
         and comes back level. Its height is half of what it is longer by, up to the cap; it is
         at least HUMP_WIDE times as wide as tall where the one under it is long enough. */
      const h = Math.min(CAP, (len - stretch) / 2),
        w = Math.min(cv.len, Math.max(stretch, HUMP_WIDE * h, MIN_LEGS)),
        s0 = Math.max(0, Math.min((sIn + sOut) / 2 - w / 2, cv.len - w)),
        n = Math.max(16, Math.ceil((w + 2 * h) / STEP)),
        X1 = new Float64Array(n + 1),
        Y1 = new Float64Array(n + 1);
      for (let i = 0; i <= n; i++) {
        const q = at(cv, s0 + (w * i) / n);
        X1[i] = q[0];
        Y1[i] = q[1] + (h * (1 - Math.cos((2 * Math.PI * i) / n))) / 2;
      }
      let sign = cv.sign;
      if (pIn > pOut) {
        X1.reverse();
        Y1.reverse();
        sign = -sign;
      }
      const sub = mkCurve(X1, Y1, sign);
      sub.noDown = true;
      layoutGroup(m, sub, kid, depth + 1, k, out);
      continue;
    }
    /* a longer version: its own loop of true length on the chord between where it leaves and comes back */
    const A = at(cv, sIn),
      B = at(cv, sOut),
      mid = at(cv, (sIn + sOut) / 2);
    let ux = B[0] - A[0],
      uy = B[1] - A[1];
    const ch = Math.hypot(ux, uy);
    if (ch > 1) {
      ux /= ch;
      uy /= ch;
    } else {
      ux = mid[3] * cv.sign;
      uy = -mid[2] * cv.sign;
      const l = Math.hypot(ux, uy) || 1;
      ux /= l;
      uy /= l;
    }
    let nx = -uy,
      ny = ux,
      sg = 1;
    if (nx * mid[2] + ny * mid[3] < 0) {
      nx = -nx;
      ny = -ny;
      sg = -1;
    }
    const room = Math.max(ch + 10, BRANCH_ROOM);
    const sh = loopShape(0, ch, len, ch / 2 - room / 2, ch / 2 + room / 2, CAP);
    const n = sh.xs.length,
      X1 = new Float64Array(n),
      Y1 = new Float64Array(n);
    for (let i = 0; i < n; i++) {
      X1[i] = A[0] + ux * sh.xs[i] + nx * sh.hs[i];
      Y1[i] = A[1] + uy * sh.xs[i] + ny * sh.hs[i];
    }
    const sub = mkCurve(X1, Y1, sg);
    if (pIn > pOut) {
      X1.reverse();
      Y1.reverse();
      layoutGroup(m, mkCurve(X1, Y1, -sg), kid, depth + 1, k, out);
    } else layoutGroup(m, sub, kid, depth + 1, k, out);
  }
  /* lanes: in clusters of versions that overlap along it, more haplotypes nearer; a version's own other versions further out */
  const flat: LaneItem[] = [];
  const addDeep = (item: LaneItem, minLane: number) => {
    for (const g of item.kid.kids) {
      const it: LaneItem = { kid: g, sIn: item.sIn, sOut: item.sOut, len: g.L * k, minLane, parent: item };
      flat.push(it);
      addDeep(it, minLane + 1);
    }
  };
  for (const it of lanes) {
    flat.push(it);
    addDeep(it, 2);
  }
  for (const it of flat) {
    const sc = (it.sIn + it.sOut) / 2;
    it.s0 = sc - it.len / 2;
    it.s1 = sc + it.len / 2;
    it.a = Math.min(it.sIn, it.s0) - 1.5;
    it.b = Math.max(it.sOut, it.s1) + 1.5;
    if (it.parent) {
      it.a = Math.min(it.a, it.parent.a as number);
      it.b = Math.max(it.b, it.parent.b as number);
    }
  }
  flat.sort((p, q) => (p.a as number) - (q.a as number));
  for (let i = 0; i < flat.length; ) {
    let j = i + 1,
      end = flat[i].b as number;
    while (j < flat.length && (flat[j].a as number) < end) {
      end = Math.max(end, flat[j].b as number);
      j++;
    }
    const cl = flat.slice(i, j).sort((p, q) => p.minLane - q.minLane || (q.kid.w as number) - (p.kid.w as number) || (p.a as number) - (q.a as number));
    const taken: [number, number][][] = [];
    for (const it of cl) {
      const a = it.a as number,
        b = it.b as number;
      let ln = Math.max(it.minLane, it.parent ? (it.parent.lane as number) + 1 : 1);
      while ((taken[ln] || []).some(([a0, b0]) => a < b0 && a0 < b)) ln++;
      (taken[ln] = taken[ln] || []).push([a, b]);
      it.lane = ln;
    }
    i = j;
  }
  for (const it of flat) {
    const s0 = it.s0 as number,
      s1 = it.s1 as number;
    const h = LANE * (it.lane as number),
      n = Math.max(1, Math.ceil((s1 - s0) / STEP));
    const X1 = new Float64Array(n + 1),
      Y1 = new Float64Array(n + 1);
    for (let i = 0; i <= n; i++) {
      const q = at(cv, s0 + ((s1 - s0) * i) / n);
      X1[i] = q[0] + q[2] * h;
      Y1[i] = q[1] + q[3] * h;
    }
    placeNodes(m, mkCurve(X1, Y1, cv.sign), it.kid.segs, out);
    /* the eased grey links, to where it leaves and back: up over a short rise at the trunk end, then along the lane */
    const ends: [number, number, boolean][] = [
      [it.sIn, s0, true],
      [s1, it.sOut, false],
    ];
    for (const [sa, sb, up] of ends) {
      const pts: Pt[] = [];
      const d = Math.abs(sb - sa),
        rise = Math.min(d, Math.max(4, 1.2 * h)),
        nn = Math.max(10, Math.ceil(d / STEP));
      for (let i = 0; i <= nn; i++) {
        const s = sa + (sb - sa) * (i / nn),
          fromTrunk = up ? Math.abs(s - sa) : Math.abs(sb - s),
          t = rise > 0 ? Math.min(1, fromTrunk / rise) : 1;
        const hh = h * t * t * (3 - 2 * t),
          q = at(cv, s);
        pts.push([q[0] + q[2] * hh, q[1] + q[3] * hh]);
      }
      out.links.push(pts);
    }
  }
}
/** Every node of a group in a row along a curve (dead ends). */
function placeAll(m: BandModel, cv: Curve, tree: TreeNode, out: Shape): void {
  const segs: number[] = [];
  const walk = (t: TreeNode) => {
    segs.push(...t.segs);
    t.kids.forEach(walk);
  };
  walk(tree);
  placeNodes(m, cv, segs, out);
}

/** A group at zoom k: its commonest version against the reference, a loop in its room (under the
    cap) or a lane at its height, with the other versions laid against it. */
function siteShape(m: BandModel, c: number, k: number, cap: number, info: Plan): Shape {
  const tree = siteTree(m, c);
  const out: Shape = { nodes: [], links: [], top: 0, trunkTop: 0 };
  if (!tree) return out;
  const ax = ((tree.xIn as number) - m.BAND0) * k,
    bx = ((tree.xOut as number) - m.BAND0) * k,
    len = tree.L * k;
  const lo = Math.min(ax, bx),
    hi = Math.max(ax, bx);
  let cv: Curve;
  if (info.kind === "loop") {
    const sh = loopShape(lo, hi, len, info.roomLo, info.roomHi, cap);
    const X1 = Float64Array.from(sh.xs),
      Y1 = Float64Array.from(sh.hs);
    if (ax > bx) {
      X1.reverse();
      Y1.reverse();
    }
    cv = mkCurve(X1, Y1, ax > bx ? -1 : 1);
    cv.noDown = true;
    out.trunk = Array.from(X1, (x, i) => [x, Y1[i]] as Pt);
  } else {
    const lane = laneCurve(lo, hi, len, info.lane);
    if (ax > bx) lane.X1.reverse();
    cv = mkCurve(lane.X1, lane.Y1, ax > bx ? -1 : 1);
    out.links.push(...lane.links);
  }
  layoutGroup(m, cv, tree, 1, k, out);
  for (const nd of out.nodes) track(out, nd.pts);
  for (const l of out.links) track(out, l);
  out.trunkTop = 0;
  for (let i = 0; i < cv.y.length; i++) out.trunkTop = Math.max(out.trunkTop, cv.y[i]);
  return out;
}
