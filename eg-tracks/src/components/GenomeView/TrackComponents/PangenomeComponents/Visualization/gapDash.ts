/* The thin line through a gap, dashed (the user, 2026-12-07: "make the lines
   that represent the gaps in show gap dotted like how it is in genomealign
   tracks"). With the gaps shown (gapAxis.ts) a thin line stands wherever a
   row, or the reference, has no bases: across a gap another haplotype's
   insertion opened, and across a deletion. Solid, it read as a thin piece
   of the bar.

   The genomealign track draws its own so (GenomeAlignComponents.tsx, the
   fine mode's line under a sequence's blocks: `strokeDasharray={baseWidth /
   2}`): a dash half a base long, then as much left clear. The same here,
   kept between two limits, since this view shows gaps at every zoom and
   the genomealign track only where a base is some pixels wide: under 2 px
   a dash is a grey smear, and over 6 px a short gap holds one dash and
   reads as a solid line again. */

const DASH_MIN = 2;
const DASH_MAX = 6;

/** A dash's length in CSS pixels where a base is `perBase` pixels wide. */
export const gapDash = (perBase: number): number =>
  Math.min(DASH_MAX, Math.max(DASH_MIN, (Number.isFinite(perBase) ? perBase : 0) / 2));

/** The line from `from` to `to` (canvas pixels), `thick` tall at `y`, as
    dashes `dash` canvas pixels long with as much between them. Counted
    from `origin` (the line's own start, where it is not cut by the
    canvas's edge), so a line cut by the edge keeps its dashes in place. */
export function fillDashed(
  ctx: CanvasRenderingContext2D,
  from: number,
  to: number,
  y: number,
  thick: number,
  dash: number,
  origin = from,
): void {
  const d = Math.max(1, Math.round(dash));
  const period = 2 * d;
  const first = origin + Math.floor((from - origin) / period) * period;
  for (let x = first; x < to; x += period) {
    const a = Math.max(from, x);
    const b = Math.min(to, x + d);
    if (b > a) ctx.fillRect(a, y, b - a, thick);
  }
}
