import { useCallback, useMemo, useState } from "react";
import type { CustomSignal } from "./customSignal";
import { ReadSignal } from "./ReadSignal";
import { downloadBlob } from "@/lib/figureDownload";
import { prepareSignals, signalSources, signalTSV, type SignalCache, type SignalLayer } from "./signalData";
import type { Eligible } from "./useNativeProfiles";

export function useSignalTracks(entries: (Eligible | undefined)[], layers: SignalLayer[], custom: CustomSignal[], native: boolean,
    start: number, end: number, reference: string, hash?: string) {
  const [cache, setCache] = useState<SignalCache>({});
  const save = useCallback((key: string, file: SignalCache[string]) => {
    setCache(current => ({ ...current, [key]: file }));
  }, []);
  const retry = useCallback((key: string) => {
    setCache(current => {
      const next = { ...current };
      delete next[key];
      return next;
    });
  }, []);
  const data = useMemo(() => prepareSignals(signalSources(entries, layers, custom), cache, { start, end }, native),
    [entries, layers, custom, cache, start, end, native]);
  const pending = data.rows.filter(row => !row.file);
  const [failed, setFailed] = useState(false);
  function download() {
    try {
      const chunks = signalTSV(data, reference, { start, end }, hash ?? "");
      downloadBlob(new Blob(chunks, { type: "text/tab-separated-values" }), "haplotype-signals-" + (start + 1) + ".tsv");
      setFailed(false);
    } catch { setFailed(true); }
  }
  const actions = data.rows.length > 0 && <>
    {pending.map(source => <ReadSignal key={source.key} source={source} save={save} />)}
    <button className="eg-graph-button eg-sig-export" type="button" disabled={!!pending.length}
      onClick={download} title="Save native signal intervals, including unaligned bases">Export signals</button>
    {failed && <span role="alert">Could not save signals.</span>}
  </>;
  return { data, actions, retry };
}

export type SignalTracks = ReturnType<typeof useSignalTracks>;
