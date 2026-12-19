import { useEffect, useState } from "react";
import { getGenomeConfig, type ITrackModel } from "wuepgg3-track";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import { isBundledGenome } from "../bundledGenomes";
import { loadSiteGenome } from "../genomeCatalog";

// Resolve a second assembly only while its tracks or hubs menu is open.
// Arbitrary metadata must never trigger a directory lookup or select a URL.
export function useQueryGenomes(tracks: ITrackModel[] | undefined, primary?: string) {
  const [genomes, setGenomes] = useState(new Map<string, GenomeConfig>());
  useEffect(() => {
    if (!primary || !tracks) return;
    let cancelled = false;
    const ids = new Set<string>();
    for (const track of tracks) {
      const id = track.querygenome || track.metadata?.genome;
      if (typeof id === "string" && id && id !== primary) ids.add(id);
    }
    const resolved = new Map<string, GenomeConfig>();
    void Promise.all(Array.from(ids, async id => {
      const config = isBundledGenome(id) ? await loadSiteGenome(id) : getGenomeConfig(id);
      if (config) resolved.set(id, config);
    })).then(() => {
      if (!cancelled) setGenomes(resolved);
    });
    return () => { cancelled = true; };
  }, [primary, tracks]);
  return genomes;
}
