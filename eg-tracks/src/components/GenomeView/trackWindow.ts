import type DisplayedRegionModel from "../../models/DisplayedRegionModel";
import OpenInterval from "../../models/OpenInterval";

// Preserve display order and repeated loci in a Region Set. getGenomeIntervals()
// would merge overlaps, and the search field can contain feature names.
export function figureIntervals(region?: DisplayedRegionModel) {
  if (!region) return [];
  return region.getFeatureSegments(false).map(segment => {
    // The segment already accounts for clipping on either strand.
    const { chr, start, end } = segment.getLocus();
    const strand: "+" | "-" = segment.feature.getIsReverseStrand() ? "-" : "+";
    return { chromosome: chr, start, end, strand };
  });
}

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
