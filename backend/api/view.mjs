import { isComparison } from "./pangenome.mjs";

// Check every level of a view, including nested track settings.
export function isPrivateField(key, value) {
  return (
    (value != null &&
      /^(bundleId|sessionId|ownerSub|viewerToken|presenterToken|shareToken|access_?token|id_?token|refresh_?token|editToken|ownerToken|readToken|authorization|proxy-authorization|cookie)$/i.test(key)) ||
    (typeof value === "string" && /#(?:session|shared|live)=[0-9a-f]{32}\.[A-Za-z0-9_-]{43}/i.test(value))
  );
}

// Both public write paths accept the same portable browser view. Check the
// shapes used by TrackModel and the renderer before persisting or forwarding.
function validTrack(track) {
  if (!track || typeof track !== "object" || Array.isArray(track)) return false;
  for (const key of ["type", "filetype", "url", "indexUrl", "name", "label", "genome", "querygenome"]) {
    if (track[key] != null && typeof track[key] !== "string") return false;
  }
  return (
    typeof (track.type ?? track.filetype ?? track.name) === "string" &&
    (track.options?.label == null || typeof track.options.label === "string") &&
    !track.fileObj &&
    (!track.files || (Array.isArray(track.files) && !track.files.length)) &&
    (track.tracks == null || (Array.isArray(track.tracks) && track.tracks.every(validTrack)))
  );
}

export function isBrowserView(view) {
  if (typeof view?.genomeId !== "string" || !view.genomeId.trim()) return false;
  if (view.pangenome !== undefined && (view.customGenome || !isComparison(view.pangenome, view.genomeId))) return false;
  for (const key of ["title", "viewRegion", "userViewRegion"]) {
    if (view[key] != null && typeof view[key] !== "string") return false;
  }
  for (const key of ["highlights", "regionSets", "metadataTerms", "chromosomes"]) {
    if (view[key] != null && !Array.isArray(view[key])) return false;
  }
  return Array.isArray(view.tracks) && view.tracks.every(validTrack);
}
