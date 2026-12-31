import { useCallback, useMemo, useState } from "react";
import type { CustomSignal } from "./customSignal";
import { ReadSignal } from "./ReadSignal";
import { downloadBlob } from "@/lib/figureDownload";
import { prepareSignals, signalSources, signalTSV, type SignalCache, type SignalLayer } from "./signalData";
import { prepareIntervals, intervalSources, intervalTSV, type IntervalCache } from "./intervalData";
import type { Eligible } from "./useNativeProfiles";

function useFileCache<T>() {
  const [files, setFiles] = useState<Record<string, T>>({});
  const save = useCallback((key: string, file: T) => {
    setFiles(current => ({ ...current, [key]: file }));
  }, []);
  const retry = useCallback((key: string) => {
    setFiles(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);
  return { files, save, retry };
}

export function useSignalTracks(entries: (Eligible | undefined)[], layers: SignalLayer[], custom: CustomSignal[], native: boolean,
    start: number, end: number, reference: string, hash?: string) {
  const { files, save, retry } = useFileCache<SignalCache[string]>();
  const { files: annotations, save: saveIntervals, retry: retryIntervals } = useFileCache<IntervalCache[string]>();
  const data = useMemo(() => prepareSignals(signalSources(entries, layers, custom), files, { start, end }, native),
    [entries, layers, custom, files, start, end, native]);
  const intervals = useMemo(() => prepareIntervals(intervalSources(entries, custom), annotations, { start, end }, native),
    [entries, custom, annotations, start, end, native]);
  const pending = data.rows.filter(row => !row.file);
  const pendingIntervals = intervals.filter(row => !row.file);
  const [failed, setFailed] = useState(false);
  function download(kind: "signals" | "intervals") {
    try {
      const chunks = kind === "signals" ? signalTSV(data, reference, { start, end }, hash ?? "")
        : intervalTSV(intervals, reference, { start, end }, hash ?? "");
      downloadBlob(new Blob(chunks, { type: "text/tab-separated-values" }), "haplotype-" + kind + "-" + (start + 1) + ".tsv");
      setFailed(false);
    } catch { setFailed(true); }
  }
  const actions = <>
    {[...pending, ...pendingIntervals].map(source =>
      <ReadSignal key={source.key} source={source} save={save} saveIntervals={saveIntervals} />)}
    {!!data.rows.length && <button className="eg-graph-button eg-sig-export" type="button" disabled={!!pending.length}
      onClick={() => download("signals")} title="Save native signal intervals, including unaligned bases">Export signals</button>}
    {!!intervals.length && <button className="eg-graph-button eg-sig-export" type="button" disabled={!!pendingIntervals.length}
      onClick={() => download("intervals")} title="Save original donor intervals and mapped reference segments">Export intervals</button>}
    {failed && <span role="alert">Could not save tracks.</span>}
  </>;
  return { data, intervals, actions, retry, retryIntervals };
}

export type SignalTracks = ReturnType<typeof useSignalTracks>;
