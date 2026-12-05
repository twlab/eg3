/* Where a pan is inside its window (TrackManager).

   The pan is `dragX` pixels: negative when the view has moved right along
   the genome, positive when it has moved left. Every window's width `w` of
   it is one band on, so the band the view is in is `Math.ceil(dragX / w)`:
   band k holds dragX from just above (k - 1) * w up to and including k * w.
   Inside that band the view is `k * w - dragX` pixels to the right of the
   band's own window, from 0 up to but not w.

   TrackManager reads that offset off `dragX % w`. For a pan to the left
   that is `w - dragX % w`, which is right everywhere but on a window's
   edge: at dragX = k * w the remainder is 0, the offset came out as w, and
   the view was named, and handed to the tracks, a whole window to the
   right of where it is drawn - in band k still, so nothing put it right.
   A mouse pan stops on an edge one time in a window's width. A release
   held back at a band's end (syncScrollState's clamp, 2026-12-04) and a
   band placed by the base it landed on (checkDrawData) leave dragX exactly
   on an edge every time, so with "Show gaps" a pan back to such a place
   jumped the region shown one view to the right (2026-12-05,
   chr17:38,978,554 read as 38,981,056). */

/** The band a pan is in. */
export const panBand = (dragX: number, w: number): number => Math.ceil(dragX / w);

/**
 * `dragX % w` as the band the pan is in needs it: a pan to the left resting
 * exactly on a window's edge is at the end of its window, `w`, not at the
 * start of the next, 0. Everywhere else the plain remainder.
 */
export function panRemainder(dragX: number, w: number): number {
  const remainder = dragX % w;
  return dragX > 0 && remainder === 0 ? w : remainder;
}

/**
 * The view's window in the pixels of a band of three windows, its own
 * window the middle one: [start, end]. `remainder` is `panRemainder`'s for
 * the band the pan is in; the plain `dragX % w` gives, on an edge, the
 * window as the next band to the left holds it, which is what that band is
 * made with (createRegionTrackState).
 */
export function panViewWindow(dragX: number, w: number, remainder: number = panRemainder(dragX, w)): [number, number] {
  return dragX > 0 ? [w * 3 - (remainder + w), w * 3 - remainder] : [-(remainder - w), -(remainder - w) + w];
}
