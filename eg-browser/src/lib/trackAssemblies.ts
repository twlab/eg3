import type { ITrackModel } from "wuepgg3-track";

type Track = Partial<ITrackModel>;

// Catalog annotations can still use filetype when added to a session.
// Match TrackModel's precedence before the renderer normalizes the row.
export function isGenomeAlignment(track: Track) {
  const type = track?.type || track?.filetype;
  return typeof type === "string" && type.toLowerCase() === "genomealign";
}

export function trackAssemblies(session?: { genomeId: string; tracks: Track[] } | null) {
  if (!session) return [];
  const choices = new Set([session.genomeId]);
  for (const track of session.tracks) {
    if (!isGenomeAlignment(track)) continue;
    const query = track.querygenome || track.metadata?.genome;
    if (typeof query === "string" && query) choices.add(query);
  }
  return [...choices];
}
