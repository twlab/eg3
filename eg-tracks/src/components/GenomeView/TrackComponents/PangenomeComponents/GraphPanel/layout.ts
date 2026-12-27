/* The graph panel's frame: everything the Combined row works out before it paints. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */
import {
  AXIS,
  BLUE,
  FOLD_PX,
  FOOT,
  FP_CLEAR,
  KER,
  KR,
  LABELS_MAX,
  LABEL_CLEAR,
  LARGE_MIN,
  PANEL_H,
  RULER_H,
  STROKE,
  THEME,
} from "./constants";
import type { Ground } from "./constants";
import { bowTop, coreThick, heat, lowerBound, sizeText } from "./geometry";
import type { Pt } from "./geometry";
import { makeBandModel } from "./bandSource";
import type { BandModel } from "./bandSource";
import { makeFilesModel } from "./filesSource";
import type { FilesModel } from "./filesSource";
import { planSites, reach, shapesFor, spriteOf, syncK } from "./plan";
import type { Plan, Shape, Sprite, LoopSprite } from "./plan";
import type { GraphSource, GraphView } from "./types";

/** A source made ready once, with the caches kept between frames. */
export type GraphModel = BandModel | FilesModel;

export function makeGraphModel(source: GraphSource): GraphModel {
  return source.kind === "band" ? makeBandModel(source) : makeFilesModel(source);
}

/** What a site's card shows. ways: [bases, haplotypes], most haplotypes first (the files hold only the
    commonest); waysAll: ways off the reference in all. Places from 0. */
export interface SiteFacts {
  from: number;
  to: number;
  refBases: number;
  size: number;
  ways: [number, number][];
  waysAll: number;
  /** Haplotypes reading every reference step of it; null where not known. */
  straight: number | null;
  /** The files only: haplotypes off the reference, with a walk there, on a deletion. */
  off?: number;
  present?: number;
  deleted?: number;
}

/** What is under the pointer. */
export type Hit =
  /** A node off the reference, drawn at its loop's true size. */
  | { kind: "node"; seg: number; id: number; bases: number; haplotypes: number; of: number }
  /** A reference node (the band only): [from, to) on the contig, from 0. */
  | { kind: "refNode"; seg: number; id: number; bases: number; contig: string; from: number; to: number }
  /** A loop (the band: drawn under its true size; the files: any). site: the largest listed site in
      it (null when it has none: from, to and basesOff are then the group's). smaller: how many smaller
      sites lie under it. */
  | { kind: "loop"; key: number; contig: string; site: SiteFacts | null; from: number; to: number; basesOff: number | null; smaller: number; of: number }
  /** The ridge: sites not drawn on their own within 15 px of the pointer, [from, to) on the contig. largest:
      the largest of them in bases; null when none is listed (all under listedFrom bases). */
  | { kind: "ridge"; contig: string; from: number; to: number; count: number; largest: number | null; listedFrom: number | null };

export interface LayoutOptions {
  ground: Ground;
  /** The thing under the pointer: drawn with a ring. */
  hot?: Hit | null;
  /** A ruler under the line (22 px), as the source page draws it. Off in the app, where the tracks' ruler is under
      the panel: the panel is then 18 px shorter, its line 4 px over the bottom. */
  ruler?: boolean;
  /** A label's width in px in LABEL_FONT; give the canvas's measureText for exact labels. */
  measure?: (text: string) => number;
}

/** A site drawn on its own. key: the band's group or the files' loop candidate. site: the files'
    listed site, or the band's largest listed site in the group (-1: none). x0, x1, top: its box, px. */
export interface PlacedLoop {
  key: number;
  site: number;
  from: number;
  to: number;
  size: number;
  /** At its true size: the band draws its nodes, the files one stroke. */
  full: boolean;
  /** A lane beside the line, never a loop. */
  lane: boolean;
  x0: number;
  x1: number;
  top: number;
  /** Its one stroke on screen, when drawn under its true size (or, the files, at it). */
  pts: Pt[] | null;
  haps: number;
}
export interface Bow {
  from: number;
  to: number;
  ax: number;
  bx: number;
  site: number;
}
/** A stroke at true size: a node (the band) or a whole loop (the files: seg -1, key its candidate). */
export interface Strand {
  seg: number;
  key: number;
  pts: Pt[];
  dot: boolean;
  colour: string;
}

export interface Frame {
  kind: "band" | "files";
  view: GraphView;
  width: number;
  height: number;
  /** The line's y. */
  base: number;
  /** px a base. */
  k: number;
  ground: Ground;
  ruler: boolean;
  placed: PlacedLoop[];
  bows: Bow[];
  /** The reference line's pieces, [x0, x1]. */
  refSegs: [number, number][];
  /** Grey links, on screen. */
  links: Pt[][];
  /** Loops under their true size: one stroke each, on screen. */
  sprites: { key: number; pts: Pt[]; colour: string }[];
  /** The curve each hill's see-through fill lies under, on screen, with the hill's colour. */
  domes: { pts: Pt[]; colour: string }[];
  strands: Strand[];
  rings: { pts: Pt[]; colour: string }[];
  /** The ridge's thickness per pixel, and the sites per pixel it was made from (before smoothing). */
  ridge: Float64Array;
  ridgeCounts: Float64Array;
  /** The files only: the listed sites counted into the ridge's columns. */
  ridgeSites: number[];
  labels: { text: string; x: number; y: number }[];
  /** "heights shown at N%", or null. */
  note: string | null;
  heightScale: number;
  hot: Hit | null;
  model: GraphModel;
  /** Loop candidates drawn on their own. */
  own: Set<number>;
}

interface Cand {
  c: number;
  sp: Sprite;
  full: boolean;
  shape?: Shape;
  x0: number;
  x1: number;
  top: number;
  mid: number;
  pts: Pt[] | null;
}

const estimate = (t: string) => t.length * 5.6;

/** Lay out a frame: the sites of the view and one view either side, each a loop of its own where
    it has room, the larger site first; deletions as bows; every other site counted in the ridge;
    labels and the note. The panel's height is PANEL_H at every zoom. */
export function layoutFrame(model: GraphModel, view: GraphView, opts: LayoutOptions): Frame {
  const m = model;
  const W = Math.max(1, Math.round(view.width)),
    vs = view.start,
    bw = view.bases;
  const k = W / bw,
    ve = vs + bw,
    theme = THEME[opts.ground];
  const measure = opts.measure || estimate;
  syncK(m, k);
  const lo = vs - bw,
    hi = ve + bw,
    off = (vs - m.origin) * k;
  const SX = (x: number) => (x - vs) * k;
  const plans = planSites(m, k, lo, hi),
    planOf = new Map(plans.map((p) => [p.c, p] as [number, Plan]));
  /* candidates: a site at its true size (a lane, or a loop past kTrue) needs its plan */
  const cands: Cand[] = [],
    fullPlans: Plan[] = [];
  for (let c = lowerBound(m.clo, lo - m.maxSpan); c < m.n && m.clo[c] <= hi; c++) {
    if (m.chi[c] < lo) continue;
    if (m.skipSmall(c, k)) continue;
    const sp = spriteOf(m, c);
    if (!sp) continue;
    if (sp.lane && !m.laneDrawn(c, k)) continue;
    const full = sp.lane || k >= sp.kTrue;
    if (full) {
      const p = planOf.get(c);
      if (!p) continue;
      fullPlans.push(p);
    }
    cands.push({ c, sp, full, x0: 0, x1: 0, top: 0, mid: 0, pts: null });
  }
  const { shapes: fullShapes, ys } = shapesFor(m, fullPlans, k);
  for (let j = 0, f = 0; j < cands.length; j++) {
    const d = cands[j];
    if (d.full) {
      const s = fullShapes[f++];
      d.shape = s;
      [d.x0, d.x1] = reach(s, off);
      d.top = s.top + STROKE / 2;
    } else {
      const sp = d.sp as LoopSprite;
      d.mid = (sp.mid - vs) * k;
      d.x0 = d.mid + sp.x0;
      d.x1 = d.mid + sp.x1;
      d.top = sp.top;
    }
  }
  /* the larger site keeps its loop; two sites at true size are the layout's own and never clash */
  cands.sort((p, q) => m.csize[q.c] - m.csize[p.c] || m.clo[p.c] - m.clo[q.c] || p.c - q.c);
  const placed: Cand[] = [];
  for (const d of cands) {
    let ok = true;
    for (const q of placed)
      if ((!d.full || !q.full) && d.x0 < q.x1 + FP_CLEAR && q.x0 < d.x1 + FP_CLEAR) {
        ok = false;
        break;
      }
    if (ok) placed.push(d);
  }
  const own = new Set(placed.map((d) => d.c));
  const dels = m.dels(lo, hi, k);
  /* the height: the same at every zoom; a loop too tall for it was made smaller */
  const H4 = PANEL_H;
  const base = H4 - AXIS;
  const ruler = !!opts.ruler;
  const height = ruler ? H4 : H4 - (RULER_H - FOOT);
  const P = (p: Pt): Pt => [p[0] - off, base - p[1]];
  const inView = (pts: Pt[]) => {
    for (const p of pts) if (p[0] - off > -40 && p[0] - off < W + 40) return true;
    return false;
  };
  const shown = placed.filter((d) => d.full).map((d) => d.shape as Shape);
  const links: Pt[][] = [];
  for (const s of shown) for (const l of s.links) if (inView(l)) links.push(l.map(P));
  const bows: Bow[] = dels.map((d) => ({ from: d.a, to: d.b, ax: SX(d.a), bx: SX(d.b), site: d.site }));
  const refSegs = m.refSegments(vs, ve, k, W);

  /* the ridge: every site not drawn on its own, counted at its middle, smoothed */
  const R = m.ridgeSites;
  const left = (i: number) => {
    const id = R.id[i];
    return id >= 0 ? !own.has(id) : R.size[i] * k < FOLD_PX - 1e-9;
  };
  const cols = W + 2 * KR,
    raw = new Float64Array(cols),
    ridgeSites: number[] = [];
  for (let i = lowerBound(R.pos, vs - KR / k); i < R.pos.length && R.pos[i] < vs + bw + KR / k; i++) {
    if (!left(i)) continue;
    const c = Math.floor((R.pos[i] - vs) * k) + KR;
    if (c >= 0 && c < cols) {
      raw[c]++;
      if (m.kind === "files") ridgeSites.push(R.id[i] >= 0 ? m.ITEM[R.id[i]] : m.DELETIONS[-1 - R.id[i]]);
    }
  }
  m.binsInto(raw, vs, k);
  const [p5, p95] = m.ridgeScale(k);
  const ridge = new Float64Array(W);
  for (let x = 0; x < W; x++) {
    let v = 0;
    for (let d = -KR; d <= KR; d++) v += raw[x + KR + d] * KER[d + KR];
    ridge[x] = coreThick(v, p5, p95);
  }

  /* loops under their smallest height: one stroke each */
  const sprites: Frame["sprites"] = [],
    domes: Frame["domes"] = [];
  for (const d of placed) {
    if (d.full || d.x1 < -40 || d.x0 > W + 40) continue;
    const sp = d.sp as LoopSprite;
    d.pts = Array.from(sp.xs, (x, i) => [d.mid + x, base - sp.hs[i]] as Pt);
    const colour = heat(theme, sp.haps, m.haplotypes);
    sprites.push({ key: d.c, pts: d.pts, colour });
    domes.push({ pts: d.pts, colour });
  }
  /* loops at true size: the band's nodes, the files' one stroke */
  const strands: Strand[] = [];
  for (let j = 0; j < placed.length; j++) {
    const d = placed[j];
    if (!d.full) continue;
    const trunk = (d.shape as Shape).trunk;
    if (trunk && !d.sp.lane && inView(trunk)) domes.push({ pts: trunk.map(P), colour: heat(theme, d.sp.haps, m.haplotypes) });
    for (const nd of (d.shape as Shape).nodes) {
      if (!inView(nd.pts)) continue;
      const pts = nd.pts.map(P);
      strands.push({ seg: nd.seg, key: m.kind === "files" ? d.c : -1, pts, dot: !!nd.dot, colour: heat(theme, nd.haps, m.haplotypes) });
      if (m.kind === "files") d.pts = pts;
    }
  }
  /* the ring round what is under the pointer */
  const hot = opts.hot || null,
    rings: Frame["rings"] = [];
  if (hot && (hot.kind === "node" || hot.kind === "refNode") && m.kind === "band") {
    const hs = strands.find((s) => s.seg === hot.seg);
    let pts: Pt[] | null = hs ? hs.pts : null;
    if (!pts && hot.seg < m.R)
      pts = [
        [SX(m.RX[hot.seg]), base],
        [SX(m.RX[hot.seg + 1]), base],
      ];
    if (pts) rings.push({ pts, colour: hot.seg < m.R ? BLUE : heat(theme, m.HAPS[hot.seg], m.haplotypes) });
  }
  if (hot && hot.kind === "loop") {
    const hd = placed.find((d) => d.c === hot.key && d.pts);
    if (hd) rings.push({ pts: hd.pts as Pt[], colour: heat(theme, hd.sp.lane ? m.spriteHaps(hd.c) : hd.sp.haps, m.haplotypes) });
  }

  /* sizes of the five largest loops in view, only where nothing else is near */
  const boxes: { d: Cand | null; x0: number; x1: number; y0: number; y1: number }[] = placed.map((d) => ({ d, x0: d.x0, x1: d.x1, y0: base - d.top, y1: base }));
  for (const d of dels) boxes.push({ d: null, x0: SX(d.a), x1: SX(d.b), y0: base - bowTop(d.a, d.b, k), y1: base });
  const done: { x0: number; x1: number; y0: number; y1: number }[] = [];
  /* no note on shrunk heights (the user, 2026-12-26: "remove height shown"); heightScale still says it */
  const note: string | null = null;
  const labels: Frame["labels"] = [];
  const lab = placed
    .filter((d) => m.csize[d.c] >= LARGE_MIN && (d.x0 + d.x1) / 2 > 0 && (d.x0 + d.x1) / 2 < W)
    .sort((p, q) => m.csize[q.c] - m.csize[p.c] || m.clo[p.c] - m.clo[q.c])
    .slice(0, LABELS_MAX);
  for (const d of lab) {
    const t = sizeText(m.csize[d.c]),
      tw = measure(t),
      cx = (d.x0 + d.x1) / 2,
      cy = base - d.top - 8;
    const r = { x0: cx - tw / 2, x1: cx + tw / 2, y0: cy - 5, y1: cy + 5 };
    if (r.x0 < 2 || r.x1 > W - 2 || r.y0 < 1) continue;
    const near = (q: { x0: number; x1: number; y0: number; y1: number }) =>
      r.x0 - LABEL_CLEAR < q.x1 && q.x0 < r.x1 + LABEL_CLEAR && r.y0 - LABEL_CLEAR < q.y1 && q.y0 < r.y1 + LABEL_CLEAR;
    if (boxes.some((q) => q.d !== d && near(q)) || done.some(near)) continue;
    done.push(r);
    labels.push({ text: t, x: cx, y: cy });
  }

  return {
    kind: m.kind,
    view: { start: vs, bases: bw, width: W },
    width: W,
    height,
    base,
    k,
    ground: opts.ground,
    ruler,
    placed: placed.map((d) => placedOf(m, d)),
    bows,
    refSegs,
    links,
    sprites,
    domes,
    strands,
    rings,
    ridge,
    ridgeCounts: raw.slice(KR, KR + W),
    ridgeSites,
    labels,
    note,
    heightScale: ys,
    hot,
    model: m,
    own,
  };
}

function placedOf(m: GraphModel, d: Cand): PlacedLoop {
  const common = { key: d.c, full: d.full, lane: d.sp.lane, x0: d.x0, x1: d.x1, top: d.top, pts: d.pts, haps: d.sp.lane ? m.spriteHaps(d.c) : d.sp.haps };
  if (m.kind === "files") {
    const i = m.ITEM[d.c],
      s = m.source.sites[i];
    return { ...common, site: i, from: s.from, to: s.to, size: s.size };
  }
  return { ...common, site: m.REP[d.c], from: m.clo[d.c], to: m.chi[d.c], size: m.csize[d.c] };
}
