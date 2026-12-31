import type { Span } from "./projection";

const clamp = (x: number, low: number, high: number) => Math.max(low, Math.min(x, high));

// All spans are half-open reference intervals. Keep a gesture inside
// the indexed fragment that contains the original view, including at gaps.
function fit(start: number, width: number, fragment: Span): Span {
  const left = clamp(start, fragment.start, fragment.end - width);
  return { start: left, end: left + width };
}

export function panGraph(view: Span, fragment: Span, fraction: number) {
  const width = view.end - view.start;
  return fit(view.start - Math.round(width * fraction), width, fragment);
}

// Match the main navigator's whole-base rounding. Quantize the focal
// offset in each window separately so zooming out can retrace a zoom in.
export function zoomGraph(view: Span, fragment: Span, fraction: number, factor: number) {
  const width = view.end - view.start;
  const min = Math.min(5, width);
  const next = clamp(Math.round(width * factor), min, Math.min(150000, fragment.end - fragment.start));
  const anchor = view.start + Math.round(width * fraction);
  return fit(anchor - Math.round(next * fraction), next, fragment);
}

// Trackpads generate many small pixel deltas. Accumulate the burst
// before rounding to bases, with a bounded zoom per gesture.
export function wheelFactor(pixels: number) {
  return Math.pow(2, clamp(pixels / 300, -3, 3));
}
