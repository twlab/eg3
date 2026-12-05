import type { BandAxis, DrawFrame } from "./pangenomeModel";
import type { LinearModel } from "./linearModel";
import { gapRoom } from "./gapAxis";
import type { AxisGap } from "./gapAxis";

/* ══════════════════════════════════════════════════════════════════════════
   How the linear view converts between reference bases and pixels.

   The reference walk's coordinates are the axis and nothing stretches it,
   so this is one scale and one origin: the band's first base at x = 0 and
   every other base so many pixels on. With a band to fill (a DrawFrame) the
   scale is the band's; without one the drawing lays itself out at the
   pixels a base it was given.

   With the gaps shown (gapAxis.ts) room is let into the reference before
   some of its bases, and a base is drawn that many bases further on. A
   place then has two sides: `px` is where the base at it starts, after
   the gap at it; `pxEnd` is where the base before it ends, before that
   gap. With no gaps the two are one.
   ══════════════════════════════════════════════════════════════════════════ */

export interface LinearAxis {
  /** The base at x = 0, and the base past x = width. */
  startBp: number;
  endBp: number;
  width: number;
  /** Pixels a base. */
  scale: number;
  /** The slice of the band on screen. */
  viewFromPx: number;
  viewToPx: number;
  /** Where the base at `bp` starts: after the gap at `bp`, if there is one. */
  px: (bp: number) => number;
  /** Where the base before `bp` ends: before the gap at `bp`. A stretch of
      reference from `a` to `b` is drawn from `px(a)` to `pxEnd(b)`. */
  pxEnd: (bp: number) => number;
  /** The reference position at a pixel; inside a gap, the gap's place. */
  bpAt: (px: number) => number;
  /** The gaps let in, in reference order; none when they are not shown. */
  gaps: ReadonlyArray<AxisGap>;
  /** The gap a pixel is in, if it is in one. */
  gapAt: (px: number) => AxisGap | null;
  /** Whether the gaps are shown, though the band may have none: each row
      is then drawn as a pair (pairRow.ts). */
  gapsShown: boolean;
  /** With the gaps shown: the most bases an insertion has and still gets a
      gap, the view's width in bases (gapAxis.ts gapsOf). Infinity where
      there is no such limit. */
  gapMost: number;
}

export function linearAxis(
  model: LinearModel,
  frame: DrawFrame | undefined,
  pxPerBase: number,
): LinearAxis {
  if (frame && frame.endBp > frame.startBp && frame.width > 0) {
    const { startBp, endBp, width } = frame;
    const room = gapRoom(frame.gaps?.filter((gap) => gap.ref > startBp && gap.ref < endBp));
    if (room.total > 0) {
      /* The band holds its bases and its gaps: both share its width. */
      const scale = width / (endBp - startBp + room.total);
      /* In bases from the band's start, gaps counted: where each gap starts. */
      const starts = room.gaps.map((gap) => gap.ref - startBp + room.before(gap.ref, false));
      /* The last gap starting at or before a place counted that way. */
      const gapBy = (u: number) => {
        let lo = 0;
        let hi = starts.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (starts[mid] <= u) lo = mid + 1;
          else hi = mid;
        }
        return lo - 1;
      };
      return {
        startBp,
        endBp,
        width,
        scale,
        viewFromPx: frame.viewFromPx,
        viewToPx: frame.viewToPx,
        px: (bp) => (bp - startBp + room.before(bp, true)) * scale,
        pxEnd: (bp) => (bp - startBp + room.before(bp, false)) * scale,
        bpAt: (x) => {
          const u = x / scale;
          const k = gapBy(u);
          if (k < 0) return startBp + u;
          const gap = room.gaps[k];
          if (u < starts[k] + gap.len) return gap.ref;
          return startBp + u - room.before(gap.ref, true);
        },
        gaps: room.gaps,
        gapAt: (x) => {
          const u = x / scale;
          const k = gapBy(u);
          return k >= 0 && u < starts[k] + room.gaps[k].len ? room.gaps[k] : null;
        },
        gapsShown: true,
        gapMost: frame.gapMost ?? Infinity,
      };
    }
    const scale = width / (endBp - startBp);
    return {
      startBp,
      endBp,
      width,
      scale,
      viewFromPx: frame.viewFromPx,
      viewToPx: frame.viewToPx,
      px: (bp) => (bp - startBp) * scale,
      pxEnd: (bp) => (bp - startBp) * scale,
      bpAt: (x) => startBp + x / scale,
      gaps: [],
      gapAt: () => null,
      gapsShown: !!frame.gapsShown,
      gapMost: frame.gapMost ?? Infinity,
    };
  }
  const scale = pxPerBase > 0 ? pxPerBase : 1;
  const width = (model.end - model.origin) * scale;
  return {
    startBp: model.origin,
    endBp: model.end,
    width,
    scale,
    viewFromPx: 0,
    viewToPx: width,
    px: (bp) => (bp - model.origin) * scale,
    pxEnd: (bp) => (bp - model.origin) * scale,
    bpAt: (x) => model.origin + x / scale,
    gaps: [],
    gapAt: () => null,
    gapsShown: false,
    gapMost: Infinity,
  };
}

/** The same axis in the shape the pan hands between bands. Layout units
    are reference bases now, so the two conversions are one. */
export function toBandAxis(axis: LinearAxis): BandAxis {
  return {
    scale: axis.scale,
    originX: axis.startBp,
    px: axis.px,
    pxAtBp: axis.px,
    bpAtPx: axis.bpAt,
  };
}
