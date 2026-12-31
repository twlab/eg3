import { useEffect, useMemo, useRef, useState } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import type { SubgraphJson } from "../gbz/subgraph";
import { nativeCandidate, type NativeCandidate } from "./nativeLocusLink";
import type { NativeProfile } from "./nativeProfile";
import { projectProfile, referenceDNA, type ProfileMap } from "./profileProjection";
import type { Span } from "./projection";
import { traceSequence } from "./sequence";

export type Eligible = { map: ProfileMap; donor: NativeCandidate };
export type ProfileCache = Record<string, NativeProfile>;

export function useProfileProjection({ graph, reference, haplotypes, start, end }: Span & {
  graph: SubgraphJson; reference: string; haplotypes: string[];
}, enabled = true) {
  const catalog = siteCatalog;
  return useMemo(() => {
    if (!enabled) return { entries: [], cpg: [] };
    const view = { start, end };
    const { rows, cpg } = traceSequence(graph, view, reference, haplotypes);
    const ref = rows.length ? referenceDNA(rows[0], view) : "";
    const entries = haplotypes.map((label): Eligible | undefined => {
      const matches = rows.filter(row => row.lane.label === label);
      if (matches.length !== 1) return;
      const donor = nativeCandidate(matches[0].lane, catalog);
      const map = donor && projectProfile(ref, matches[0], view);
      if (donor && map) return { donor, map };
    });
    return { entries, cpg };
  }, [graph, start, end, reference, haplotypes, catalog, enabled]);
}

export function useNativeProfile(item: Eligible, profile: NativeProfile | undefined,
    save: (key: string, value: NativeProfile) => void) {
  const catalog = siteCatalog;
  const { id, label, contig, start, end, position } = item.donor;
  const key = id + "/" + label + "/" + position;
  const [attempt, setAttempt] = useState<{ key: string; status: "failed" | "retry" }>();
  const status = attempt?.key === key ? attempt.status : undefined;
  const loading = !!catalog && (status === "retry" || (!profile && !status));
  const error = status === "failed" || profile?.ont.status === "error" || profile?.genes.status === "error";
  // A new callback or an equivalent projection must not restart a range read.
  const onSave = useRef(save);
  useEffect(() => { onSave.current = save; }, [save]);
  useEffect(() => {
    if (!catalog || !loading) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(45000)]);
    const donor = { id, label, contig, start, end, position };
    void (async () => {
      try {
        const { loadNativeProfile } = await import("./nativeProfile");
        signal.throwIfAborted();
        const data = await loadNativeProfile(donor, catalog, signal);
        signal.throwIfAborted();
        onSave.current(label, data);
        setAttempt(undefined);
      } catch {
        if (!abort.signal.aborted) setAttempt({ key, status: "failed" });
      }
    })();
    return () => abort.abort();
  }, [catalog, loading, key, id, label, contig, start, end, position]);
  return { loading, error, retry: () => setAttempt({ key, status: "retry" }) };
}
