import type { ITrackModel } from "wuepgg3-track";
import type { BrowserSession } from "./redux/slices/browserSlice";

function usesLocalFile(track: ITrackModel): boolean {
  const files = track.files;
  if (track.fileObj || (Array.isArray(files) ? files.length > 0 : files))
    return true;
  return Array.isArray(track.tracks) && track.tracks.some(usesLocalFile);
}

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
    tracks: tracks.filter((track) => !usesLocalFile(track)),
    bundleId: null,
  };
}
