import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import type { BrowserSession } from "./redux/slices/browserSlice";

// A view is a copy, never a pointer to a bundle or the owner's local state.
// Use the same allowlist for full URLs, TinyURL and server snapshots.
export function shareableView(session: BrowserSession) {
  const {
    genomeId,
    title,
    tracks,
    viewRegion,
    userViewRegion,
    highlights,
    selectedRegionSet,
    regionSets,
    metadataTerms,
    customGenome,
    chromosomes,
    overrideViewRegion,
    width,
    height,
    createdAt,
    updatedAt,
  } = session;
  return {
    genomeId,
    title,
    viewRegion,
    userViewRegion,
    highlights,
    selectedRegionSet,
    regionSets,
    metadataTerms,
    customGenome,
    chromosomes,
    overrideViewRegion,
    width,
    height,
    createdAt,
    updatedAt,
    tracks: tracks.filter(isPortableTrack),
    bundleId: null,
  };
}
