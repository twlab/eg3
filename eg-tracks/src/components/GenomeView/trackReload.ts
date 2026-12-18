interface TrackCache {
  trackType: string;
  usePrimaryNav: boolean;
  error: string | null;
  firstLoad: boolean;
  fileInfos?: unknown;
  generation?: number;
  [region: number]: { dataCache?: unknown };
}

export interface DrawProgress {
  done: Record<string, boolean>;
  groups: Record<string, Record<string, boolean>>;
}

/** Invalidate transient data only. A reload never edits the session's track models. */
export function prepareTrackReload(
  id: string,
  caches: Record<string, TrackCache>,
  progress: DrawProgress,
  generation: number,
  region: number,
  fineMode: boolean,
) {
  const targets = new Set<string>();
  const selected = caches[id];
  if (!selected || selected.trackType === "ruler") return targets;
  targets.add(id);

  // An alignment produces shared query coordinates and, in Fine mode, gaps in
  // the primary reference. Also restart rows waiting on a superseded alignment.
  const needsCoordinates = (fineMode || !selected.usePrimaryNav) &&
    Object.values(caches).some((cache) =>
      cache.trackType === "genomealign" && !cache[region]?.dataCache
    );
  if (selected.trackType === "genomealign" || needsCoordinates) {
    for (const [key, cache] of Object.entries(caches)) {
      if (
        cache.trackType === "genomealign" ||
        !cache.usePrimaryNav ||
        fineMode ||
        cache[region]?.dataCache === null
      ) {
        targets.add(key);
      }
    }
  }

  for (const key of targets) {
    const cache = caches[key];
    for (const slot of Object.keys(cache)) {
      // Discard derived placements and pixel values along with the records.
      if (Number.isInteger(Number(slot))) delete cache[Number(slot)];
    }
    delete cache.fileInfos;
    cache.error = null;
    cache.firstLoad = true;
    cache.generation = generation;
    delete progress.done[key];
    for (const group of Object.values(progress.groups)) delete group[key];
  }
  return targets;
}

/** A later reload of some other row must not invalidate this row's request. */
export function acceptsTrackResult(cache: TrackCache | undefined, generation: number) {
  return cache !== undefined && generation >= (cache.generation ?? 0);
}
