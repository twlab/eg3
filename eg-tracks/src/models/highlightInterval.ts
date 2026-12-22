import type NavigationContext from "./NavigationContext";
import type { IOpenInterval } from "./OpenInterval";
import { navigationInput } from "./navigationInput";

// Stored offsets are relative to the active view, including any reversed or
// repeated features. Clip at the ends without moving the selection inward.
export function clipHighlight(context: NavigationContext, interval: IOpenInterval) {
  if (!Number.isFinite(interval.start) || !Number.isFinite(interval.end)) return null;
  const start = Math.max(0, Math.round(interval.start));
  const end = Math.min(context.getTotalBases(), Math.round(interval.end));
  return start < end ? { start, end } : null;
}

export function makeHighlight(context: NavigationContext, interval: IOpenInterval) {
  const clipped = clipHighlight(context, interval);
  return clipped && { ...clipped, display: true, color: "rgba(0, 123, 255, 0.25)", tag: "" };
}

export function highlightCoordinates(context: NavigationContext, interval: IOpenInterval) {
  // getLociInInterval merges repeated loci. Each occurrence here is a
  // different part of the selection, so keep segments in display order.
  return context.getFeaturesInInterval(interval.start, interval.end, false)
    .map(segment => navigationInput(segment.getLocus().toString()))
    .join(", ");
}
