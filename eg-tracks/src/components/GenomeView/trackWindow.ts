import OpenInterval from "../../models/OpenInterval";

// Scroll positions assume a full extra screen on each side. The cached
// region shifts at either end of an assembly and can shrink to fit. Use
// the actual origin of the visible screen within that region, then pan.
export function trackWindow(
  width: number,
  primaryStart: number | undefined,
  scrollStart: number | undefined,
  wholeGenome: boolean,
) {
  const xOffset = wholeGenome || scrollStart === undefined || !Number.isFinite(scrollStart)
    ? 0 : scrollStart - width;
  const origin = primaryStart !== undefined && Number.isFinite(primaryStart) ? primaryStart : width;
  const start = wholeGenome ? 0 : origin + xOffset;
  return { viewWindow: new OpenInterval(start, start + width), xOffset };
}
