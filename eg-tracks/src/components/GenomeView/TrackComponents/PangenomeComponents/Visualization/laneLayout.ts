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
}
/** What the layout reads of a model: its lanes, each with its rows
    (linearModel.ts). */
export interface LayoutModel {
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
   same thing on both sides. Since 2026-11-14 the pangenome view has no
   legend column: the names are glass labels over the drawing's left edge
   (TrackHeader.tsx), and the drawing is the view's full width.
   ══════════════════════════════════════════════════════════════════════════ */

/** The tube map sizes its tubes from this: what a haplotype's bar was. */
export const LANE_H = 17;
/** One row of a haplotype: the band above the bar for the insertion marks
    (BarCanvas.tsx's MARK_BAND), the bar, and the rule under it. */
export const ROW_H = 44;
/** The room above each row, empty in the drawing: the row's region, the
    walk's own coordinates, sits here in a glass pill of the track's legend
    (legendRows.ts, TrackHeader.tsx); a lane's first strip also holds the
    haplotype's name. */
export const ROW_LABEL_H = 14;
/** Under a lane's last row. */
export const LANE_FOOT = 4;
/** A lane's height: its rows, one at least (a haplotype with no row still
    holds a row's worth, where its words go). For a lane without rulers. */
export function laneHeightOf(rows: number): number {
  return Math.max(1, rows) * (ROW_LABEL_H + ROW_H) + LANE_FOOT;
}
/** The top of a lane's n-th row's bar, from the lane's top, in a lane
    without rulers. A lane with rulers has more in it: `laneSlots`. */
export const rowTop = (n: number) => n * (ROW_LABEL_H + ROW_H) + ROW_LABEL_H;

/* ── A lane with every row shown (PLAN-copies-simple.md section 3) ───────
   A haplotype that reads a stretch of the reference more than once has a
   row per pass, and the view hides the rows that show nothing new until
   its legend's control shows them all (rowsShown.ts). Then, before the
   first row of each contig with such a row and more than one row, the lane
   has a band for the ruler (PLAN-ruler-view.md). The drawing leaves the room; the ruler and
   its words are the header's (TrackHeader.tsx, CopyRulerView.tsx), which
   does not pan. Both read this. */

/** The ruler's band: the title's strip (ROW_LABEL_H), the reference's
    line with the view's mark, the haplotype's own line with the rows'
    marks and pins, the ticks' numbers (copyRuler.ts RULER). */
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
export function laneSlots(lane: LayoutLane): LaneSlots {
  const rows = lane.rows;
  const ruled = new Set(lane.ruled ?? []);
  if (!rows.length || !rows.some((row) => ruled.has(row.contig ?? ""))) {
    return { height: laneHeightOf(rows.length), rowTops: rows.map((_, n) => rowTop(n)), rulers: [] };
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
    y += ROW_LABEL_H;
    rowTops.push(y);
    y += ROW_H;
  });
  return { height: y + LANE_FOOT, rowTops, rulers };
}
/** The graph's own track row in linear view: the ref bar (RefBar.tsx),
    the reference walk every row is drawn against, as tall as eg3's chrome
    needed the row to be in the legend column: its name (one line, 11 px)
    and the loading button that sat at the foot of a track's legend while
    a band loads (16 px). The user's choice of 2026-11-03, so no track
    moves. */
export const GRAPH_ROW_H = 16;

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
    const slots = laneSlots(lane);
    rows.push({ key: lane.key, label: lane.label, color: lane.color, top: running, height: slots.height, rows: lane.rows.length, slots });
    running += slots.height;
  });
  return { rows, height: running };
}
