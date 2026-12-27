/* What both sources share: a site's smallest loop, the sites planned at a zoom, their shapes. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */
import {
  FOLD_PX,
  LARGE_MIN,
  LONG_FR,
  LONG_PX,
  LOOP_STYLE,
  MIN_LEGS,
  ROOM,
  SIZE_UP,
  SMALL_LOOP,
  STROKE,
} from "./constants";
import { arcHalfAngle, logH, loopShape, lowerBound } from "./geometry";
import type { LoopPts, Pt } from "./geometry";

/** A site's commonest version against the reference: where it leaves and comes back (bases), its
    length (bases) and the haplotypes on it (its weakest link). */
export interface Trunk {
  xIn: number;
  xOut: number;
  L: number;
  w: number;
}

/** A site at a zoom: a loop or a lane, its room between its neighbours (px from the origin). */
export interface Plan {
  c: number;
  kind: "loop" | "lane";
  roomLo: number;
  roomHi: number;
  ax: number;
  bx: number;
  len: number;
  stretch: number;
  w: number;
  lane: number;
}

export interface ShapeNode {
  seg: number;
  pts: Pt[];
  dot?: boolean;
  haps: number;
}
/** A site drawn at its true size: its strokes (nodes) and grey links, in px from the origin, y up. */
export interface Shape {
  nodes: ShapeNode[];
  links: Pt[][];
  top: number;
  trunkTop: number;
  /** The curve of its commonest version when that is a loop: what its see-through fill lies under. */
  trunk?: Pt[];
  /** Its reach in x, kept once worked out. */
  fx0?: number;
  fx1?: number;
}

/** A site's smallest loop: from kTrue on it is drawn at its true size. x from its middle. */
export interface LoopSprite {
  lane: false;
  kTrue: number;
  xs: Float64Array;
  hs: Float64Array;
  x0: number;
  x1: number;
  top: number;
  hMin: number;
  /** Its middle, in bases. */
  mid: number;
  haps: number;
  w: number;
}
/** A site never drawn as a loop: a lane beside the line. */
export interface LaneSprite {
  lane: true;
}
export type Sprite = LoopSprite | LaneSprite;

/** A deletion's bow, in bases; site: the listed site (files) or -1. */
export interface Del {
  a: number;
  b: number;
  site: number;
}

/** Every site that may go in the ridge, by its middle: id >= 0 a loop candidate, else a deletion
    (-1 - its number). size: what decides it (a deletion is in the ridge when narrower than half a
    pixel); big: its size on the card. */
export interface RidgeSites {
  pos: Float64Array;
  size: Float64Array;
  id: Int32Array;
  big: Float64Array;
}

/** The part of a model the layout reads, the same for both sources. Loop candidates are numbered
    0..n-1 by where they start (clo). */
export interface ModelCore {
  kind: "band" | "files";
  contig: string;
  haplotypes: number;
  /** x of the shapes is in px from here. */
  origin: number;
  n: number;
  clo: Float64Array;
  chi: Float64Array;
  /** Bases that must reach half a pixel for a site to be planned (and to count as a neighbour). */
  measure: Float64Array;
  /** The largest of each block of 64 measures, to find the nearest planned neighbour fast. */
  blockMax: Float64Array;
  /** The site's size: who keeps the room, the label, the smallest height. */
  csize: Float64Array;
  maxSpan: number;
  trunk(c: number): Trunk | null;
  spriteHaps(c: number): number;
  /** A site under 50 bases is drawn on its own only from 1 px. */
  skipSmall(c: number, k: number): boolean;
  /** A lane site is drawn when this wide on screen. */
  laneDrawn(c: number, k: number): boolean;
  shape(p: Plan, cap: number, k: number): Shape;
  dels(lo: number, hi: number, k: number): Del[];
  ridgeSites: RidgeSites;
  /** The ridge's 5th and 95th percentile at this zoom. */
  ridgeScale(k: number): [number, number];
  /** Counted sites (the files' bins) added to the ridge's columns. */
  binsInto(raw: Float64Array, vs: number, k: number): void;
  /** The reference line on screen: [x0, x1] pieces. */
  refSegments(vs: number, ve: number, k: number, W: number): [number, number][];
  /** Kept between frames: plans and shapes for one zoom, sprites for good. */
  sm: { k: number; plans: Map<number, Plan>; shapes: Map<string, Shape> };
  sprites: Map<number, Sprite | null>;
}

export function blockMaxOf(v: Float64Array): Float64Array {
  const B = new Float64Array(Math.ceil(v.length / 64));
  for (let i = 0; i < v.length; i++) if (v[i] > B[i >> 6]) B[i >> 6] = v[i];
  return B;
}
/* The nearest site before (after) c planned at zoom k. A whole block is skipped when its largest
   measure is short: the test is the same as on each one, since a larger measure gives a larger product. */
function prevDrawn(m: ModelCore, c: number, k: number): number {
  const thr = FOLD_PX - 1e-9,
    v = m.measure,
    B = m.blockMax;
  let p = c - 1;
  while (p >= 0) {
    if ((p & 63) === 63 && B[p >> 6] * k < thr) {
      p -= 64;
      continue;
    }
    if (v[p] * k >= thr) return p;
    p--;
  }
  return -1;
}
function nextDrawn(m: ModelCore, c: number, k: number): number {
  const thr = FOLD_PX - 1e-9,
    v = m.measure,
    B = m.blockMax;
  let p = c + 1;
  while (p < m.n) {
    if ((p & 63) === 0 && B[p >> 6] * k < thr) {
      p += 64;
      continue;
    }
    if (v[p] * k >= thr) return p;
    p++;
  }
  return -1;
}

/** The site's commonest version as a loop at zoom k, with room halfway to its planned neighbours;
    null where it is not a loop at that zoom. */
function trunkAt(m: ModelCore, c: number, tr: Trunk, k: number): { sh: LoopPts; top: number; mid: number } | null {
  const ax = (tr.xIn - m.origin) * k,
    bx = (tr.xOut - m.origin) * k,
    stretch = Math.abs(bx - ax),
    len = tr.L * k;
  if (!(len > stretch + Math.max(LONG_PX, LONG_FR * stretch))) return null;
  const P = prevDrawn(m, c, k),
    Nx = nextDrawn(m, c, k);
  let roomLo = P >= 0 ? ((m.chi[P] + m.clo[c]) / 2 - m.origin) * k : -1e9,
    roomHi = Nx >= 0 ? ((m.chi[c] + m.clo[Nx]) / 2 - m.origin) * k : 1e9;
  roomLo = Math.min(roomLo, Math.min(ax, bx));
  roomHi = Math.max(roomHi, Math.max(ax, bx));
  if (roomHi - roomLo < MIN_LEGS) {
    const mm = (ax + bx) / 2;
    roomLo = mm - MIN_LEGS / 2;
    roomHi = mm + MIN_LEGS / 2;
  }
  const sh = loopShape(Math.min(ax, bx), Math.max(ax, bx), len, roomLo, roomHi, Infinity);
  let top = 0;
  for (const h of sh.hs) top = Math.max(top, h);
  return { sh, top, mid: (ax + bx) / 2 };
}

/** A site's smallest loop, worked out once. Its smallest height: SIZE_UP x logH(size) from 50 bases,
    SMALL_LOOP under that. A site whose commonest version is not 30 % longer than the stretch it
    leaves is a lane, never a loop. kTrue, the zoom where its loop reaches the smallest height, is
    found by growing the zoom x1.5 and then halving the gap; the loop there is kept, x from its middle.
    null: a site that cannot be drawn. */
export function spriteOf(m: ModelCore, c: number): Sprite | null {
  const had = m.sprites.get(c);
  if (had !== undefined) return had;
  let o: Sprite | null = null;
  const tr = m.trunk(c);
  if (tr) {
    const L = tr.L,
      S0 = Math.abs(tr.xOut - tr.xIn);
    const hMin = m.csize[c] >= LARGE_MIN ? SIZE_UP * logH(m.csize[c]) : SMALL_LOOP;
    if (!(L > S0 * (1 + LONG_FR))) o = { lane: true };
    else {
      const pass = (k: number) => {
        const t = trunkAt(m, c, tr, k);
        return t && t.top >= hMin ? t : null;
      };
      const th = arcHalfAngle(S0, L),
        kK = LONG_PX / (L - S0);
      let lo = kK,
        hi = Math.max(kK * 1.001, th > 0 ? (hMin * 2 * th) / (L * (1 - Math.cos(th))) : kK * 2),
        t: ReturnType<typeof pass> = null;
      for (let g = 0; g < 80 && !(t = pass(hi)); g++) {
        lo = hi;
        hi *= 1.5;
      }
      for (let it = 0; t && it < 40 && hi / lo > 1 + 1e-7; it++) {
        const mm = Math.sqrt(lo * hi),
          tm = pass(mm);
        if (tm) {
          hi = mm;
          t = tm;
        } else lo = mm;
      }
      if (t) {
        const n = t.sh.xs.length,
          xs = new Float64Array(n),
          hs = Float64Array.from(t.sh.hs);
        /* taller than the panel's room: smaller as a whole, its feet where they are */
        const f = t.top > ROOM ? ROOM / t.top : 1,
          a = Math.min(t.sh.xs[0], t.sh.xs[n - 1]),
          b = Math.max(t.sh.xs[0], t.sh.xs[n - 1]);
        let x0 = Infinity,
          x1 = -Infinity;
        for (let i = 0; i < n; i++) {
          xs[i] = fitX(t.sh.xs[i], a, b, f) - t.mid;
          hs[i] *= f;
          x0 = Math.min(x0, xs[i]);
          x1 = Math.max(x1, xs[i]);
        }
        t.top *= f;
        o = {
          lane: false,
          kTrue: hi,
          xs,
          hs,
          x0: x0 - STROKE / 2,
          x1: x1 + STROKE / 2,
          top: t.top + STROKE / 2,
          hMin,
          mid: (tr.xIn + tr.xOut) / 2,
          haps: m.spriteHaps(c),
          w: tr.w,
        };
      }
    }
  }
  m.sprites.set(c, o);
  return o;
}

/** Plans and shapes hold for one zoom. */
export function syncK(m: ModelCore, k: number): void {
  if (k !== m.sm.k) {
    m.sm.k = k;
    m.sm.plans.clear();
    m.sm.shapes.clear();
  }
}

/** The sites planned in [a, b] at zoom k (half a pixel or more), each a loop or a lane, with room
    halfway to the planned sites either side (at least MIN_LEGS px). A plan is kept for the zoom.
    Lanes on the reference: clusters of overlapping sites, more haplotypes nearer the line. */
export function planSites(m: ModelCore, k: number, a: number, b: number): Plan[] {
  const list: number[] = [];
  let before = -1;
  for (let c = lowerBound(m.clo, a - m.maxSpan); c < m.n && m.clo[c] <= b; c++) {
    if (m.measure[c] * k < FOLD_PX - 1e-9) continue;
    if (m.chi[c] < a) {
      before = c;
      continue;
    }
    list.push(c);
  }
  let after = -1;
  for (let c = lowerBound(m.clo, b + 1e-9); c < m.n; c++)
    if (m.measure[c] * k >= FOLD_PX - 1e-9 && m.clo[c] > b) {
      after = c;
      break;
    }
  const all = (before >= 0 ? [before] : []).concat(list, after >= 0 ? [after] : []);
  const plans: Plan[] = [];
  for (let q = 0; q < all.length; q++) {
    const c = all[q];
    if (c === before || c === after) continue;
    let p = m.sm.plans.get(c);
    if (!p) {
      const tr = m.trunk(c);
      if (!tr) continue;
      const ax = (tr.xIn - m.origin) * k,
        bx = (tr.xOut - m.origin) * k,
        stretch = Math.abs(bx - ax),
        len = tr.L * k;
      const kind = len > stretch + Math.max(LONG_PX, LONG_FR * stretch) ? "loop" : "lane";
      const P = q > 0 ? all[q - 1] : -1,
        Nx = q < all.length - 1 ? all[q + 1] : -1;
      let roomLo = P >= 0 ? ((m.chi[P] + m.clo[c]) / 2 - m.origin) * k : -1e9,
        roomHi = Nx >= 0 ? ((m.chi[c] + m.clo[Nx]) / 2 - m.origin) * k : 1e9;
      roomLo = Math.min(roomLo, Math.min(ax, bx));
      roomHi = Math.max(roomHi, Math.max(ax, bx));
      if (roomHi - roomLo < MIN_LEGS) {
        const mm = (ax + bx) / 2;
        roomLo = mm - MIN_LEGS / 2;
        roomHi = mm + MIN_LEGS / 2;
      }
      p = { c, kind, roomLo, roomHi, ax, bx, len, stretch, w: tr.w, lane: 0 };
      m.sm.plans.set(c, p);
    }
    plans.push(p);
  }
  const ln = plans
    .filter((p) => p.kind === "lane")
    .map((p) => {
      const lo = Math.min(p.ax, p.bx),
        hi = Math.max(p.ax, p.bx),
        sc = (lo + hi) / 2;
      return { p, a: Math.min(lo, sc - p.len / 2) - 1.5, b: Math.max(hi, sc + p.len / 2) + 1.5 };
    });
  ln.sort((x, y) => x.a - y.a);
  for (let i = 0; i < ln.length; ) {
    let j = i + 1,
      end = ln[i].b;
    while (j < ln.length && ln[j].a < end) {
      end = Math.max(end, ln[j].b);
      j++;
    }
    const cl = ln.slice(i, j).sort((x, y) => y.p.w - x.p.w || x.a - y.a),
      taken: [number, number][][] = [];
    for (const it of cl) {
      let l = 1;
      while ((taken[l] || []).some(([a0, b0]) => it.a < b0 && a0 < it.b)) l++;
      (taken[l] = taken[l] || []).push([it.a, it.b]);
      it.p.lane = l;
    }
    i = j;
  }
  return plans;
}

function shapeAt(m: ModelCore, p: Plan, cap: number, k: number): Shape {
  const key = p.c + ":" + cap + ":" + p.lane;
  let s = m.sm.shapes.get(key);
  if (!s) {
    s = m.shape(p, cap, k);
    m.sm.shapes.set(key, s);
  }
  return s;
}
/** x of a shape made smaller by f: what reaches past its feet [a, b] is drawn in by f, what lies
    between them stays, so the feet keep their places on the line. A hump keeps its width: made
    lower it is still a smooth rise, made narrower too it would be a spike. */
const fitX = (x: number, a: number, b: number, f: number): number => (LOOP_STYLE === "hump" ? x : x < a ? a - (a - x) * f : x > b ? b + (x - b) * f : x);
/** A shape made smaller as a whole by f: every height, and its reach past its feet [a, b]. */
function fitted(s: Shape, a: number, b: number, f: number): Shape {
  const P = (p: Pt): Pt => [fitX(p[0], a, b, f), p[1] * f];
  return { nodes: s.nodes.map((nd) => ({ ...nd, pts: nd.pts.map(P) })), links: s.links.map((l) => l.map(P)), top: s.top * f, trunkTop: s.trunkTop * f, trunk: s.trunk?.map(P) };
}
/** True scale up to the panel's room. A taller site first has its legs shortened (what stands on
    it keeps its size); if it is still too tall it is drawn smaller as a whole, to fit (the user,
    2026-12-26: the panel's height never changes). The same site has the same shape wherever the
    view is. ys: the share of the height shown. */
export function shapesFor(m: ModelCore, plans: Plan[], k: number): { shapes: Shape[]; need: number; ys: number } {
  const avail = ROOM;
  let need = 0;
  const shapes = plans.map((p) => {
    const s = shapeAt(m, p, Infinity, k);
    need = Math.max(need, s.top);
    if (s.top <= avail) return s;
    const key = p.c + ":fit:" + p.lane;
    let fit = m.sm.shapes.get(key);
    if (!fit) {
      fit = shapeAt(m, p, Math.round(Math.max(avail / 2, avail - (s.top - s.trunkTop))), k);
      if (fit.top > avail) fit = fitted(fit, Math.min(p.ax, p.bx), Math.max(p.ax, p.bx), avail / fit.top);
      m.sm.shapes.set(key, fit);
    }
    return fit;
  });
  let shown = 0;
  for (const sh of shapes) shown = Math.max(shown, sh.top);
  const ys = need > avail ? Math.round((shown / need) * 10000) / 10000 : 1;
  if (m.sm.shapes.size > 4000) m.sm.shapes.clear();
  return { shapes, need, ys };
}

/** A true-size site's reach on screen, kept on its shape. */
export function reach(s: Shape, off: number): [number, number] {
  if (s.fx0 === undefined || s.fx1 === undefined) {
    let a = Infinity,
      b = -Infinity;
    for (const nd of s.nodes)
      for (const p of nd.pts) {
        a = Math.min(a, p[0]);
        b = Math.max(b, p[0]);
      }
    for (const l of s.links)
      for (const p of l) {
        a = Math.min(a, p[0]);
        b = Math.max(b, p[0]);
      }
    s.fx0 = a - STROKE / 2;
    s.fx1 = b + STROKE / 2;
  }
  return [s.fx0 - off, s.fx1 - off];
}
