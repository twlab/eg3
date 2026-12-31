import { useEffect } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import type { SignalCache, SignalSource } from "./signalData";

// One request per selected file. Switching one assay off must not
// interrupt another. The graph remounts for a new window or path.
export function ReadSignal({ source, save }: { source: SignalSource; save: (key: string, value: SignalCache[string]) => void }) {
  const { key, kind, item: { donor } } = source;
  useEffect(() => {
    const catalog = siteCatalog;
    if (!catalog) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(45000)]);
    void (async () => {
      try {
        const { loadPortalSignal } = await import("./portalSignals");
        signal.throwIfAborted();
        const track = await loadPortalSignal(donor, catalog, kind, signal);
        signal.throwIfAborted();
        save(key, track);
      } catch {
        if (!abort.signal.aborted) save(key, { status: "error", records: [], url: "" });
      }
    })();
    return () => abort.abort();
  }, [key, kind, donor, save]);
  return null;
}
