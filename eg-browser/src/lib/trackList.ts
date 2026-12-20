import type { ITrackModel } from "wuepgg3-track";

// Track IDs also key the renderer cache, which uses string keys. Labels and
// URLs can legitimately be shared by several rows with different settings.
export function trackIds(tracks: ITrackModel[]) {
  return new Set(tracks.map(track => String(track.id)));
}

export type Move = "top" | "up" | "down" | "bottom";

/** Move each selected run by one row, or collect the selection at one end. */
export function moveTracks(tracks: ITrackModel[], ids: Set<string>, direction: Move) {
  const selected = (track: ITrackModel) => ids.has(String(track.id));
  if (direction === "top" || direction === "bottom") {
    const moving = tracks.filter(selected);
    const rest = tracks.filter(track => !selected(track));
    return direction === "top" ? [...moving, ...rest] : [...rest, ...moving];
  }
  const reordered = tracks.slice();
  const step = direction === "up" ? 1 : -1;
  for (let i = step === 1 ? 1 : tracks.length - 2; i >= 0 && i < tracks.length; i += step) {
    if (selected(reordered[i]) && !selected(reordered[i - step])) {
      [reordered[i], reordered[i - step]] = [reordered[i - step], reordered[i]];
    }
  }
  return reordered;
}

export function selectTracks(tracks: ITrackModel[], ids: Set<string>, isSelected: boolean) {
  return tracks.map(track => ids.has(String(track.id)) && !!track.isSelected !== isSelected
    ? { ...track, isSelected } : track);
}

// The in-memory list belongs to the open session and is outside Redux undo.
// Remember the latest version after a second removal. Keep it on restore
// so Undo and Redo of either operation can derive the right list from IDs.
export function rememberRemoved(saved: ITrackModel[], removed: ITrackModel[]) {
  const latest = new Map(saved.map(track => [String(track.id), track]));
  for (const track of removed) {
    const key = String(track.id);
    latest.delete(key);
    latest.set(key, track);
  }
  return Array.from(latest.values());
}

export function removedTracks(saved: ITrackModel[], displayed: ITrackModel[]) {
  const current = trackIds(displayed);
  return saved.filter(track => !current.has(String(track.id)));
}

export function restoreTracks(displayed: ITrackModel[], restoring: ITrackModel[]) {
  const fresh = removedTracks(restoring, displayed);
  return [...displayed, ...fresh.map(track => ({ ...track, isSelected: false }))];
}
