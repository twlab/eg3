import type { ITrackModel } from "../types/track-container";

// A local file cannot be reopened from a link or a JSON download. Keep each
// composite intact or omit it entirely so frame order and labels stay aligned.
export function isPortableTrack(track: ITrackModel): boolean {
  const files = track.files;
  if (track.fileObj || (Array.isArray(files) ? files.length > 0 : files))
    return false;
  return !Array.isArray(track.tracks) || track.tracks.every(isPortableTrack);
}
