import type TrackModel from "../../models/TrackModel";

type Track = Pick<TrackModel, "id" | "type"> &
  Partial<Pick<TrackModel, "waitToUpdate" | "changeConfigInitial">>;

export function shouldSyncTracks(
  tracks: Track[],
  caches: Record<string, unknown>,
  loading: boolean,
) {
  if (loading && tracks.every((track) => track.changeConfigInitial)) return true;
  if (tracks.every((track) => track.waitToUpdate)) return false;
  if (!loading) return true;

  // Initialization creates a cache for each rendered row before fetching it.
  // New rows must join the queue immediately. Finishing the initial requests
  // changes a ref and won't rerun the effect listening for track edits.
  return tracks.some(
    (track) =>
      track.type !== "g3d" &&
      !Object.prototype.hasOwnProperty.call(caches, String(track.id)),
  );
}
