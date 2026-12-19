import type { GenomeCoordinate } from "../types/track-container";

// FeatureSegment.toString reports a zero-based start, whereas
// NavigationContext.parse subtracts one on single-chromosome input only.
export function navigationInput(region: string): GenomeCoordinate {
  return region.replace(/:(\d+)-(\d+)$/, (_, start, end) =>
    ":" + (Number(start) + 1) + "-" + end) as GenomeCoordinate;
}
