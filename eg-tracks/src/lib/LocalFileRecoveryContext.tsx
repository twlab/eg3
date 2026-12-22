import type { ITrackModel } from "../types";
import { createContext, type ReactNode } from "react";

// The hosting browser owns file permissions and session updates. Standalone
// track viewers keep the ordinary local-file message with no provider.
export const LocalFileRecoveryContext = createContext<((trackId: string) => ReactNode) | null>(null);

// JSON persistence replaces File objects with plain empty objects. A track
// may have just a files array, so check every member before offering recovery.
function isFilePlaceholder(value: unknown) {
  return !!value && typeof value === "object" &&
    Object.getPrototypeOf(value) === Object.prototype && !Object.keys(value).length;
}

export function isDisconnectedTrack(track: ITrackModel) {
  if (track.url || track.indexUrl || track.tracks?.length ||
      (track.files != null && !Array.isArray(track.files))) return false;
  const files = track.files ?? [];
  return (!!track.fileObj || files.length > 0) && (!track.fileObj || isFilePlaceholder(track.fileObj)) &&
    files.every(isFilePlaceholder);
}
