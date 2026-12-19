import { DisplayedRegionModel, RegionSet } from "wuepgg3-track";
import type { GenomeCoordinate } from "wuepgg3-track";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import type { IRegionSet } from "wuepgg3-track/src/models/RegionSet";

type StoredPosition = string | { _startBase: number; _endBase: number } | null;
type SavedView = {
  userViewRegion?: StoredPosition;
  viewRegion?: StoredPosition;
  viewInterval?: { start: number; end: number } | null;
  selectedRegionSet?: IRegionSet | null;
  regionSetView?: IRegionSet | null;
};

// JSON imports and older Firebase bundles may store zero-based context offsets.
// Saved strings already use the search field's coordinate convention.
export function restorePosition(view: SavedView, genome: GenomeConfig) {
  const region = view.userViewRegion || view.viewRegion;
  if (typeof region === "string" && region) return region as GenomeCoordinate;

  const set = view.regionSetView ?? view.selectedRegionSet;
  const interval = region && typeof region === "object"
    ? { start: region._startBase, end: region._endBase }
    : view.viewInterval;
  if (!interval && !set) return genome.defaultRegion;
  const context = set ? RegionSet.deserialize(set).makeNavContext() : genome.navContext;
  return new DisplayedRegionModel(context, interval?.start, interval?.end).currentRegionAsInput();
}
