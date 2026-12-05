import type { LaneSlots } from "./laneLayout";

/* ══════════════════════════════════════════════════════════════════════════
   The ruler over a haplotype's rows, in a lane with every row shown: where
   everything sits (PLAN-ruler-view.md, in eg3/claude-memory; the picture is
   diagrams/rows-mock). No React: CopyRulerView.tsx draws what this works
   out, in the track's header.

   A haplotype that reads a stretch of the reference more than once has a
   row per pass. The rows lie over each other on the reference; the ruler
   shows where each lies in the haplotype's own sequence. One ruler per
   contig, of two lines on one scale:
   - the reference's line on top, centred on the view, with the view as a
     mark;
   - the haplotype's own line below, from the lowest to the highest own
     coordinate on screen, with a mark where each row is on screen and a
     numbered pin over it.
   The header joins the view's mark to each row's mark with a line.

   Only the view region: a row is read by its stretch on screen and by
   nothing else, so the ruler shows nothing of what the fetch read at the
   view's sides, and it follows the screen on a pan (the user, 2026-12-02:
   "should just show the view region dont need the side regions").
   ══════════════════════════════════════════════════════════════════════════ */

/** A stretch of own sequence, lowest coordinate first. */
export type OwnRange = [number, number];

/** The ruler's measures, down from its band's top and in from the view's
    left (the band is laneLayout.ts RULER_H tall). */
export const RULER = {
  /** Where the two lines start: after their words at the left. */
  left: 244,
  /** The room kept at the view's right. */
  right: 12,
  /** The words' place and width. */
  nameLeft: 4,
  nameWidth: 232,
  nameH: 17,
  /** The reference's line and the haplotype's own. */
  refY: 50,
  ownY: 112,
  /** A mark's height, half above its line. */
  markH: 24,
  /** A mark's least width. */
  markMin: 5,
  /** A pin's centre and radius; pins closer than `pinGap` are moved apart. */
  pinY: 91,
  pinR: 6.5,
  pinGap: 15,
  /** The ticks' numbers' baseline. */
  tickLabelY: 134,
  /** The smallest step between ticks, in pixels. */
  tickMinPx: 110,
} as const;

/** Where a row's stretch on screen lies on the haplotype's own line. */
export interface RulerMark {
  /** The row's place among the lane's rows, from 0. */
  row: number;
  x0: number;
  x1: number;
  /** Its stretch's middle: where its pin points and its line ends. */
  at: number;
  own: OwnRange;
  /** Its words, for a hover. */
  title: string;
}
/** A row's pin. */
export interface RulerPin {
  /** The row's place among the lane's rows, from 0, and its number. */
  row: number;
  n: number;
  /** Its mark's middle. */
  at: number;
  /** Where the pin stands: `at`, unless pins were moved apart. */
  x: number;
}
export interface RulerTick {
  x: number;
  label: string;
}
/** The reference's line. */
export interface RulerRef {
  /** "CHM13". */
  name: string;
  /** "chr17 · 38.90–39.06 Mb": its chromosome and what the line spans;
      the chromosome alone where no row is on screen. */
  label: string;
  /** The line as drawn: not left of the chromosome's first base. */
  x0: number;
  x1: number;
  /** The view's mark, at the line's middle. */
  view: { x0: number; x1: number; at: number; title: string };
}
/** The haplotype's own line. */
export interface RulerOwn {
  /** "linear path chr17 · 39.15–39.31 Mb"; "linear path chr17" where no
      row is on screen. The haplotype's own sequence along its contig; the
      words were "its own" until 2026-12-05 (the user: 'rename " its own" to
      linear path'). */
  label: string;
  /** What the line spans; null where no row is on screen. */
  from: number | null;
  to: number | null;
}
export interface CopyRuler {
  /** From the lane's top. */
  top: number;
  contig: string;
  /** "5 rows": the contig's rows, on screen or not. */
  count: string;
  x0: number;
  x1: number;
  /** Pixels a base, on both lines; 0 where no row is on screen. */
  scale: number;
  ref: RulerRef;
  own: RulerOwn;
  marks: RulerMark[];
  pins: RulerPin[];
  /** Too many pins to stand apart: drawn small, without numbers. */
  crowded: boolean;
  ticks: RulerTick[];
}
/** A lane's rulers as its header draws them. */
export interface LaneRulers {
  /** The view's width, in pixels. */
  width: number;
  /** The lane's height. */
  height: number;
  /** The contig is named in each ruler's title: the lane has rows on more
      than one. */
  nameContigs: boolean;
  rulers: CopyRuler[];
}

/** What this reads of a row: its contig, the stretch of its own
    coordinates on screen (legendRows.ts visibleOwn), null when none is,
    and whether it reads the reference on the other strand from end to
    end. Not what the fetch read of it beyond the screen. */
export interface RulerRow {
  contig: string;
  seen: OwnRange | null;
  reverse: boolean;
}
/** The view: the reference's name, its chromosome, and the stretch of it
    on screen. */
export interface RulerView {
  name: string;
  contig: string;
  from: number;
  to: number;
}

const mb = (at: number): string => (at / 1e6).toFixed(2);

/** The step between ticks: 1, 2 or 5 times a power of ten, `least` bases
    or more. */
export function tickStep(least: number): number {
  if (!(least > 1)) return 1;
  const power = Math.pow(10, Math.floor(Math.log10(least)));
  const lead = least / power;
  return (lead <= 1 ? 1 : lead <= 2 ? 2 : lead <= 5 ? 5 : 10) * power;
}

/** `a`–`b` made `least` wide about its middle, where it is narrower. */
function widened(a: number, b: number, least: number): [number, number] {
  const short = Math.max(0, least - (b - a)) / 2;
  return [a - short, b + short];
}

/**
 * One contig's ruler in a view `width` pixels wide. `rows` are the lane's
 * rows, in their order; only those on this contig are on it, and of those
 * only the ones with a stretch on screen have a mark and a pin.
 */
export function copyRulerOf(contig: string, rows: ReadonlyArray<RulerRow>, view: RulerView, width: number, top = 0): CopyRuler {
  const x0: number = RULER.left;
  const x1 = Math.max(x0 + 1, width - RULER.right);
  const mid = (x0 + x1) / 2;
  const mine = rows.map((row, n) => ({ row, n })).filter(({ row }) => row.contig === contig);
  const seen = mine.flatMap(({ row, n }) => (row.seen ? [{ own: row.seen, reverse: row.reverse, n }] : []));

  /* The haplotype's own line: the lowest to the highest coordinate on
     screen, and the scale that makes of both lines. */
  const from = seen.length ? Math.min(...seen.map((one) => one.own[0])) : null;
  const to = seen.length ? Math.max(...seen.map((one) => one.own[1])) : null;
  const scale = from !== null && to !== null ? (x1 - x0) / Math.max(1, to - from) : 0;
  const x = (own: number) => x0 + (own - (from ?? 0)) * scale;

  /* Each row's mark at its true place and width, never narrower than the
     least: a mark made wider keeps its middle, so one at the line's end
     passes it by a little. */
  const marks: RulerMark[] = seen.map(({ own, reverse, n }) => {
    const [m0, m1] = widened(x(own[0]), x(own[1]), RULER.markMin);
    return {
      row: n,
      x0: m0,
      x1: m1,
      at: (x(own[0]) + x(own[1])) / 2,
      own,
      title: `Row ${n + 1} · on screen: ${contig}:${own[0].toLocaleString()}–${own[1].toLocaleString()} · ${(own[1] - own[0]).toLocaleString()} bp${reverse ? " · read on the reference's other strand" : ""}`,
    };
  });

  /* A pin a mark. Pins closer than the gap are moved apart: to the right
     first, then back from the line's end. Where there is no room for all,
     none is moved and they are drawn small. */
  const pins: RulerPin[] = marks.map((mark) => ({ row: mark.row, n: mark.row + 1, at: mark.at, x: mark.at }));
  const inOrder = [...pins].sort((p, q) => p.at - q.at || p.row - q.row);
  const crowded = inOrder.length > 1 && (inOrder.length - 1) * RULER.pinGap > x1 - x0 - 2 * RULER.pinR;
  if (!crowded) {
    for (let k = 1; k < inOrder.length; k++) inOrder[k].x = Math.max(inOrder[k].x, inOrder[k - 1].x + RULER.pinGap);
    const last = inOrder.length - 1;
    if (last >= 0) inOrder[last].x = Math.min(inOrder[last].x, x1 - RULER.pinR);
    for (let k = last - 1; k >= 0; k--) inOrder[k].x = Math.min(inOrder[k].x, inOrder[k + 1].x - RULER.pinGap);
  }

  /* The ticks, on the haplotype's own line. */
  const ticks: RulerTick[] = [];
  if (scale > 0 && from !== null && to !== null) {
    const step = tickStep(RULER.tickMinPx / scale);
    for (let at = Math.ceil(from / step) * step; at <= to; at += step) ticks.push({ x: x(at), label: at.toLocaleString() });
  }

  /* The reference's line: the same scale, the view's middle at the line's
     middle. The view's mark at its true width, the least at least and the
     line at most. Nothing left of the chromosome's first base. */
  const centre = (view.from + view.to) / 2;
  const half = scale > 0 ? (x1 - x0) / 2 / scale : 0;
  const wide = Math.min(x1 - x0, Math.max(RULER.markMin, (view.to - view.from) * scale));
  const ref: RulerRef = {
    name: view.name,
    label: scale > 0 ? `${view.contig} · ${mb(Math.max(0, centre - half))}–${mb(centre + half)} Mb` : view.contig,
    x0: scale > 0 ? Math.min(x1, Math.max(x0, mid - centre * scale)) : x0,
    x1,
    view: {
      x0: mid - wide / 2,
      x1: mid + wide / 2,
      at: mid,
      title: `In view: ${view.name} ${view.contig}:${view.from.toLocaleString()}–${view.to.toLocaleString()}`,
    },
  };

  return {
    top,
    contig,
    count: `${mine.length} ${mine.length === 1 ? "row" : "rows"}`,
    x0,
    x1,
    scale,
    ref,
    own: { label: from !== null && to !== null ? `linear path ${contig} · ${mb(from)}–${mb(to)} Mb` : `linear path ${contig}`, from, to },
    marks,
    pins,
    crowded,
    ticks,
  };
}

/**
 * A lane's rulers, placed by its slots (laneLayout.ts laneSlots); null for
 * a lane without any. `seen` is each row's stretch on screen, `view` the
 * stretch of the reference on screen.
 */
export function laneRulersOf(lane: { rows: ReadonlyArray<{ contig: string; flipped?: boolean }> }, slots: LaneSlots, seen: ReadonlyArray<OwnRange | null>, width: number, view: RulerView): LaneRulers | null {
  if (!slots.rulers.length) return null;
  const rows: RulerRow[] = lane.rows.map((row, n) => ({ contig: row.contig, seen: seen[n] ?? null, reverse: !!row.flipped }));
  const rulers = slots.rulers.map((slot) => copyRulerOf(slot.contig, rows, view, width, slot.top));
  return { width, height: slots.height, nameContigs: new Set(lane.rows.map((row) => row.contig)).size > 1, rulers };
}
