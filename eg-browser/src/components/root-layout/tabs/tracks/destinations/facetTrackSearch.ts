import Fuse from "fuse.js";
import { indexTrackRows, type LoadedTrack } from "./publicHubSearch";

export function indexFacetTracks<T extends LoadedTrack>(tracks: T[]) {
  const search = indexTrackRows(tracks);
  let fuzzy: Fuse<T> | undefined;

  return (input: string) => {
    const query = input.trim();
    const matches = search(query);
    // Prefer all the requested words across columns. Retain typo tolerance
    // for single terms without silently mixing near matches into bulk adds.
    if (matches.length || query.length < 3 || /\s/.test(query)) {
      return { matches, similar: false };
    }
    if (!fuzzy) {
      const metadata = new Set(tracks.flatMap(track => Object.keys(track.metadata)));
      metadata.delete("Track type");
      fuzzy = new Fuse(tracks, {
        threshold: 0.4, location: 3, distance: 100, minMatchCharLength: 2,
        keys: ["label", "name", ...Array.from(metadata, key => ["metadata", key])],
      });
    }
    const suggestions = fuzzy.search(query).map(result => result.item);
    return { matches: suggestions, similar: suggestions.length > 0 };
  };
}
