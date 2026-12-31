import { useEffect } from "react";
import { verifiedNativeAssembly } from "./nativeLocusLink";
import { siteCatalog } from "@/lib/genomeCatalog";
import type { SignalCache, SignalSource } from "./signalData";
import type { IntervalCache, IntervalSource } from "./intervalData";

interface Props {
  source: SignalSource | IntervalSource;
  save: (key: string, value: SignalCache[string]) => void;
  saveIntervals: (key: string, value: IntervalCache[string]) => void;
}

// A single request per selected file. Switching one track off must not
// interrupt another. The graph remounts for a new window or path.
export function ReadSignal({ source, save, saveIntervals }: Props) {
  const { key, kind, input, item: { donor } } = source;
  useEffect(() => {
    const catalog = siteCatalog;
    if (!catalog) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(45000)]);
    const intervals = kind === "bed" || kind === "bigbed";
    function fail(status: "unavailable" | "error", message?: string) {
      if (abort.signal.aborted) return;
      if (intervals) saveIntervals(key, { status, records: [], message });
      else save(key, { status, records: [], url: "", message });
    }
    void (async () => {
      if (kind !== "custom" && !intervals) {
        const { loadPortalSignal } = await import("./portalSignals");
        signal.throwIfAborted();
        const track = await loadPortalSignal(donor, catalog, kind, signal);
        signal.throwIfAborted();
        save(key, track);
        return;
      }
      const assembly = await verifiedNativeAssembly(donor, catalog);
      signal.throwIfAborted();
      if (!assembly || donor.end - donor.start > 150000) return fail("unavailable");
      // Only the readers' validated, source-free errors can reach the UI.
      if (intervals) {
        const { readCustomIntervals } = await import("./customIntervals");
        signal.throwIfAborted();
        const records = await readCustomIntervals(kind, input, donor, assembly.size, signal)
          .catch(error => fail("error", error.message));
        if (records && !signal.aborted) saveIntervals(key, { status: "ok", records });
      } else {
        const { readCustomBigWig } = await import("./customBigWig");
        signal.throwIfAborted();
        const records = await readCustomBigWig(input, donor, assembly.size, signal)
          .catch(error => fail("error", error.message));
        if (records && !signal.aborted) save(key, { status: "ok", records, url: "" });
      }
    })().catch(() => fail("error"));
    return () => abort.abort();
  }, [key, kind, input, donor, save, saveIntervals]);
  return null;
}
