import type { ITrackModel } from "../../types";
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

/** Only the order and transient selection flags can change on this fast path.
 * Compare nested objects by identity so a different File, options object or
 * composite member list takes the normal redraw path, even with the same ID.
 */
export function isTrackReorder(before?: ITrackModel[], after?: ITrackModel[]) {
  if (!before || !after || before.length !== after.length ||
      !after.some((track, i) => track.id !== before[i].id)) return false;
  const previous = new Map(before.map(track => [track.id, track]));
  if (previous.size !== before.length) return false;
  for (const track of after) {
    const old = previous.get(track.id);
    if (!old) return false;
    previous.delete(track.id);
    if (old === track) continue;
    const keys = new Set([...Object.keys(old), ...Object.keys(track)] as (keyof ITrackModel)[]);
    keys.delete("isSelected");
    keys.delete("changeConfigInitial");
    for (const key of keys) {
      if (old[key] !== track[key]) return false;
    }
  }
  return true;
}
