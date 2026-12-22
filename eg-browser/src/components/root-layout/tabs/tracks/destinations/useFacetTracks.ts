import { useMemo } from "react";
import { useAppSelector } from "@/lib/redux/hooks";
import {
  selectUcscHubs,
  selectCustomTracksPool,
  selectPublicTracksPool,
} from "@/lib/redux/slices/hubSlice";
import { hubModels, type ConnectedHub } from "@/lib/ucscConnection";

// Search and facets use the same available tracks. Avoid materializing UCSC
// models just to browse the WashU directory, which only needs hub names.
export function useFacetTracks(source: ConnectedHub["source"], includeUcsc = true, excludeGenome?: string) {
  const pool = useAppSelector(source === "public" ? selectPublicTracksPool : selectCustomTracksPool);
  const hubs = useAppSelector(selectUcscHubs);
  return useMemo(() => {
    if (!includeUcsc || !hubs.length) return pool;
    return [...pool, ...hubs.filter(hub => hub.source === source && hub.genome !== excludeGenome).flatMap(hub => hubModels(hub))];
  }, [hubs, pool, source, includeUcsc, excludeGenome]);
}
