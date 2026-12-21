import { PAIR_H } from "./pairRow";

/** What the layout reads of a row: its contig (linearModel.ts). */
export interface LayoutRow {
  contig?: string;
}
/** What the layout reads of a lane. */
export interface LayoutLane {
  rows: ReadonlyArray<LayoutRow>;
  /** The contigs with a ruler of the haplotype's own coordinates above
      their first row: a lane with every row shown, where the view hides
      some by default (rowsShown.ts laneInView). None, or absent, for any
      other lane. */
  ruled?: ReadonlyArray<string>;
  /** Its rows are pieces of one line, all at the line's top (rowsShown.ts). */
  oneLine?: boolean;
}
/** What the layout reads of a model: its lanes, each with its rows
    (linearModel.ts). */
export interface LayoutModel {
  /** With the gaps shown each row is a pair, taller by PAIR_H (pairRow.ts). */
  paired?: boolean;
  lanes: ReadonlyArray<
    LayoutLane & {
      key: string;
      label: string;
      color: string;
      isReference: boolean;
    }
  >;
}

/* ══════════════════════════════════════════════════════════════════════════
   Where the rows of the linear view sit.

   The drawing pans and the names over it do not, so they are two elements
   rather than one - and two elements that have to agree to the pixel, since
   a name level with the wrong row is worse than no name at all. Neither of
   them owns the arithmetic: this does, and both read it.

   Everything here is in the drawing's own coordinates, measured down from
   the top of it. The legend sits at the same top, so the numbers mean the
   same thing on both sides. Since 2026-12-02 the names are in the legend
   column again, a glass panel a row (LaneLegend.tsx, PLAN-tracks-gaps.md
   stage 2), so a row has nothing above it: no strip for a label.
   ══════════════════════════════════════════════════════════════════════════ */

/** The tube map sizes its tubes from this: what a haplotype's bar was. */
export const LANE_H = 17;
/** One row of a haplotype: the band above the bar for the insertion marks
    (BarCanvas.tsx's MARK_BAND, 14) and the bar, down to the row's foot:
    nothing under it since 2026-12-06. The bar as tall as the ref bar
    (GRAPH_BAR_H, 16) since 2026-12-21 (the user: "make the hap bar the same
    height as the ref bar"); 32 px until then. A number, since GRAPH_BAR_H
    is declared further down. */
export const ROW_H = 30;
/** A lane's height: its rows, one at least (a haplotype with no row still
    holds a row's worth, where its words go). For a lane without rulers.
    Nothing above a row and nothing under the last. With the legend inside
    the drawing the track is exactly this tall (TrackFactory.tsx: no 2 px
    under the pangenome's own tracks since 2026-12-06); with the legend
    column its cell still leaves the 2 px every track has
    (TrackLegend.tsx). */
export function laneHeightOf(rows: number, paired = false): number {
  return Math.max(1, rows) * rowHeightOf(paired);
}
/** A row's height: with the gaps shown it is a pair, the reference's
    stretch and the ticks above the bar (pairRow.ts). */
export function rowHeightOf(paired = false): number {
  return ROW_H + (paired ? PAIR_H : 0);
}
/** The top of a lane's n-th row, from the lane's top, in a lane without
    rulers. A lane with rulers has more in it: `laneSlots`. */
export const rowTop = (n: number, paired = false) => n * rowHeightOf(paired);

/* ── A lane with every row shown (PLAN-copies-simple.md section 3) ───────
   A haplotype that reads a stretch of the reference more than once has a
   row per pass, and the view hides the rows that show nothing new until
   its legend's control shows them all (rowsShown.ts). Then, before the
   first row of each contig with such a row and more than one row, the lane
   has a band for the ruler (PLAN-ruler-view.md). The drawing leaves the room; the ruler and
   its words are the legend's (LaneLegend.tsx, CopyRulerView.tsx), which
   does not pan. Both read this. */

/** The ruler's band: the reference's line with the view's mark, the
    haplotype's own line with the rows' marks and pins, the ticks' numbers
    (copyRuler.ts RULER). Its title is a panel as tall in the legend
    column. */
export const RULER_H = 150;

export interface RulerSlot {
  top: number;
  /** The contig's first row. */
  row: number;
  contig: string;
}
/** Where everything in a lane sits, from the lane's top. */
export interface LaneSlots {
  height: number;
  /** The top of each row's bar. */
  rowTops: number[];
  rulers: RulerSlot[];
}

/**
 * The slots of a lane. Without rulers: its rows, as `rowTop` and
 * `laneHeightOf` say. With them: a ruler band before the first row of each
 * contig named in `lane.ruled`.
 */
export function laneSlots(lane: LayoutLane, paired = false): LaneSlots {
  const rows = lane.rows;
  /* Pieces of one line share its top (rowsShown.ts); with the gaps shown
     the line is one pair. */
  if (lane.oneLine) return { height: laneHeightOf(1, paired), rowTops: rows.map(() => rowTop(0, paired)), rulers: [] };
  const ruled = new Set(lane.ruled ?? []);
  if (!rows.length || !rows.some((row) => ruled.has(row.contig ?? ""))) {
    return { height: laneHeightOf(rows.length, paired), rowTops: rows.map((_, n) => rowTop(n, paired)), rulers: [] };
  }
  const rowTops: number[] = [];
  const rulers: RulerSlot[] = [];
  const done = new Set<string>();
  let y = 0;
  rows.forEach((row, n) => {
    const contig = row.contig ?? "";
    if (ruled.has(contig) && !done.has(contig)) {
      done.add(contig);
      rulers.push({ top: y, row: n, contig });
      y += RULER_H;
    }
    rowTops.push(y);
    y += rowHeightOf(paired);
  });
  return { height: y, rowTops, rulers };
}
/** The graph's own track row in linear view: the ref bar (RefBar.tsx),
    the reference walk every row is drawn against, as tall as eg3's chrome
    needed the row to be in the legend column: its name (one line, 11 px)
    and the loading button that sat at the foot of a track's legend while
    a band loads (16 px). The user's choice of 2026-11-03, so no track
    moves. */
export const GRAPH_BAR_H = 16;
/** The white strip above the ref bar, between it and the ruler: where a
    site's two lines slant up to one point, "/\\" (siteLines.ts; the user,
    2026-12-06: "make some space between the ruler and ref walk for it").
    20 px while a count of alleles stood over each point; 14 again since
    the user had the numbers removed the same day. The reference's name is
    in it too, so the bar under it is all in view. */
export const REF_STRIP_H = 14;
export const GRAPH_ROW_H = REF_STRIP_H + GRAPH_BAR_H;

/** One lane of the drawing, and the haplotype it belongs to. */
export interface LaneRow {
  key: string;
  label: string;
  color: string;
  top: number;
  height: number;
  rows: number;
  /** Where its rows and rulers sit, from `top`. */
  slots: LaneSlots;
}

export interface LaneLayout {
  /** One per haplotype, top to bottom. */
  rows: LaneRow[];
  /** What the whole drawing comes to. */
  height: number;
}

/**
 * The lanes of the linear view, in the order they are drawn: one per
 * haplotype, each as tall as its rows, and its own-coordinate rulers where
 * every row is shown. No ruler of the reference - eg3's ruler track draws
 * the coordinates - and no lane for the reference, which every row is
 * drawn against.
 */
export function laneLayout(model: LayoutModel): LaneLayout {
  const rows: LaneRow[] = [];
  let running = 0;
  model.lanes.forEach((lane) => {
    if (lane.isReference) return;
    const slots = laneSlots(lane, model.paired);
    rows.push({ key: lane.key, label: lane.label, color: lane.color, top: running, height: slots.height, rows: lane.rows.length, slots });
    running += slots.height;
  });
  return { rows, height: running };
}
