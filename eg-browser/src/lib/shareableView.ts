import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import { portableComparison } from "./pangenomeSession";
import type { BrowserSession } from "./redux/slices/browserSlice";

// Local copies and incoming blobs retain their own track handling, but
// must apply the same comparison rules as server snapshots.
export function copyWithValidatedComparison(session: BrowserSession) {
  const copy = { ...session };
  const pangenome = portableComparison(session);
  if (pangenome) copy.pangenome = pangenome;
  else delete copy.pangenome;
  return copy;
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
  const pangenome = portableComparison(session);
  return {
    genomeId,
    ...(pangenome && { pangenome }),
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
