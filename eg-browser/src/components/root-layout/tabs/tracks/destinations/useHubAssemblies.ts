import { useMemo } from "react";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import { useQueryGenomes } from "@/lib/hooks/useQueryGenomes";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";

export type PublicHub = {
  url: string;
  name: string;
  collection: string;
  genome: string;
  description?: unknown;
  numTracks?: number;
  oldHubFormat?: boolean;
};

// Both directories follow the active assembly and visible genome comparisons.
export function useHubAssemblies() {
  const genomeConfig = useCurrentGenome();
  const currentSession = useAppSelector(selectCurrentSession);
  const queryGenomes = useQueryGenomes(currentSession?.tracks, genomeConfig?.id);
  return useMemo(() => {
    if (!genomeConfig || !currentSession ||
        ![genomeConfig.id, genomeConfig.name].includes(currentSession.genomeId)) return [];
    const result: { id: string; publicHubList?: PublicHub[] }[] = [
      { id: genomeConfig.id, publicHubList: genomeConfig.publicHubList },
    ];
    for (const track of currentSession.tracks) {
      const query = track.querygenome && queryGenomes.get(track.querygenome);
      if (!query) continue;
      const id = query.genome.getName();
      if (!result.some(item => item.id === id)) result.push({ id, publicHubList: query.publicHubList });
    }
    return result;
  }, [genomeConfig, currentSession, queryGenomes]);
}
