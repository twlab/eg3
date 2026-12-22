import type { IGenome, ITrackModel } from "wuepgg3-track";
import { projectTrack } from "../genomeProject/model";

// Match the local tracks that can be saved with this assembly. Never offer
// a remote track, disconnected placeholder or ambiguous row as a target.
export function replaceableGenes(tracks: ITrackModel[], genome: IGenome) {
  const counts = new Map<string, number>();
  for (const { id } of tracks) {
    const key = String(id);
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return tracks.flatMap((track, index) => {
    const key = String(track.id);
    if (track.id == null || !key || counts.get(key) !== 1 || track.url || track.indexUrl ||
        track.tracks?.length || track.querygenome) return [];
    const local = projectTrack(track, genome);
    return local ? [{ key, index, label: local.label }] : [];
  });
}

// Keep the freshly built row's ID and all three File objects together.
// Reusing the old ID would reuse its drawing cache and could reconnect an
// obsolete saved copy after a refresh, even for a same-name rebuild.
export function replaceGeneTrack(tracks: ITrackModel[], index: number, built: ITrackModel) {
  const current = tracks[index];
  const options: ITrackModel["options"] = { ...current.options, ...built.options, label: built.label };
  delete options.searchIndex;
  return tracks.map((row, i) => i === index ? {
    ...built,
    isSelected: current.isSelected,
    flip: current.flip,
    options,
    metadata: { ...current.metadata, ...built.metadata },
  } : row);
}
