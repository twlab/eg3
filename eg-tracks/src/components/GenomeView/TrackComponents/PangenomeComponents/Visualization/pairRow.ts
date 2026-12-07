/* ══════════════════════════════════════════════════════════════════════════
   The pair a row is drawn as with the gaps shown (PLAN-tracks-gaps.md
   stage 3, in eg3/claude-memory; the mock diagrams/tracks-mock).

   With the gaps shown there is no reference bar at the top for all rows.
   Each row is drawn the way a genome-align track draws two genomes: the
   stretch of the reference the row reads above, the row below, and between
   them a tick wherever the row's base is the reference's.

   - The reference's stretch runs from the row's first place to its last.
     Where the reference has bases it is a block; across a gap, where it
     has none, a thin line. A deletion is under a block: the reference has
     those bases, the row does not.
   - The line goes on over an insertion at either end of the row, whose
     bases are in a gap past the reference's last block there.
   - A tick is drawn for each base of a part that matches the reference.
     None under a base that differs, a replacement, a deletion or an
     insertion.

   Everything is in pixels, from what the bar's raster already holds, so the
   pair cannot be drawn anywhere but over the bar.
   ══════════════════════════════════════════════════════════════════════════ */

/** Whether the rows are pairs with the gaps shown. Off since 2026-12-06
    night: the user, "is the ref walk in show gap all the same for the hap?
    if they are then just have one ref walk like in no gap and the visual
    shouldnt change, just now we expand the insertion and delins". They
    are: each row's stretch was the same reference on the same axis, cut to
    the row's ends, with its ticks. So with the gaps shown the view is the
    plain one, its one reference bar at the top (RefBar.tsx draws the gaps
    as a thin line), and the rows as without gaps but for the room an
    insertion's or delins's own bases are drawn in. The pair's code stays:
    true brings it back. */
export const PAIR_ROWS = false;
/** How much taller a row is with its pair: the reference's stretch, then
    the ticks. */
export const PAIR_H = 24;
/** The reference's stretch, of that. */
export const PAIR_REF_H = 15;

export interface PairPiece {
  left: number;
  right: number;
}
export interface PairRow {
  /** The thin line from end to end of the stretch; null for a row with
      nothing drawn. */
  line: PairPiece | null;
  /** Where the reference has bases along the stretch. */
  blocks: PairPiece[];
  /** Where the row's bases are the reference's, and how many bases. */
  agree: Array<PairPiece & { len: number }>;
}

/** What the pair reads of a part of the bar's raster (barRaster.ts). */
export interface PairPart {
  kind: string;
  left: number;
  right: number;
  len: number;
  /** A mark whose inserted bases are drawn in a gap. */
  roomed?: number;
}

/**
 * A row's pair. `parts` are the row's parts as drawn; `whites` its
 * deletions that run out of the band, which are not parts; `gaps` each
 * gap's pixels, from where the base before it ends to where the base at it
 * starts.
 */
export function pairRow(parts: ReadonlyArray<PairPart>, whites: ReadonlyArray<PairPiece>, gaps: ReadonlyArray<PairPiece>): PairRow {
  /* The stretch of the reference the row reads. */
  let from = Infinity;
  let to = -Infinity;
  for (const part of parts) {
    if (part.kind === "mark" || !(part.right > part.left)) continue;
    from = Math.min(from, part.left);
    to = Math.max(to, part.right);
  }
  for (const white of whites) {
    if (!(white.right > white.left)) continue;
    from = Math.min(from, white.left);
    to = Math.max(to, white.right);
  }
  /* The line: the stretch, and on over an insertion's bases at an end. */
  let lineFrom = from;
  let lineTo = to;
  for (const part of parts) {
    if (!part.roomed || !(part.right > part.left)) continue;
    lineFrom = Math.min(lineFrom, part.left);
    lineTo = Math.max(lineTo, part.right);
  }
  const blocks: PairPiece[] = [];
  if (to > from) {
    let at = from;
    for (const gap of [...gaps].sort((p, q) => p.left - q.left)) {
      if (!(gap.right > gap.left) || gap.right <= from || gap.left >= to) continue;
      if (gap.left > at) blocks.push({ left: at, right: gap.left });
      at = Math.max(at, gap.right);
    }
    if (to > at) blocks.push({ left: at, right: to });
  }
  const agree = parts.filter((part) => part.kind === "match" && part.right > part.left && part.len > 0).map((part) => ({ left: part.left, right: part.right, len: part.len }));
  return { line: lineTo > lineFrom ? { left: lineFrom, right: lineTo } : null, blocks, agree };
}
