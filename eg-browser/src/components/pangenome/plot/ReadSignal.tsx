import { useEffect } from "react";
import { verifiedNativeAssembly } from "./nativeLocusLink";
import { siteCatalog } from "@/lib/genomeCatalog";
import type { SignalCache, SignalSource } from "./signalData";

// One request per selected file. Switching one assay off must not
// interrupt another. The graph remounts for a new window or path.
export function ReadSignal({ source, save }: { source: SignalSource; save: (key: string, value: SignalCache[string]) => void }) {
  const { key, kind, input, item: { donor } } = source;
  useEffect(() => {
    const catalog = siteCatalog;
    if (!catalog) return;
    const abort = new AbortController();
    const signal = AbortSignal.any([abort.signal, AbortSignal.timeout(45000)]);
    void (async () => {
      try {
        if (kind === "custom") {
          const assembly = await verifiedNativeAssembly(donor, catalog);
          signal.throwIfAborted();
          if (!assembly || donor.end - donor.start > 150000) {
            save(key, { status: "unavailable", records: [], url: "" });
            return;
          }
          const { readCustomBigWig } = await import("./customBigWig");
          signal.throwIfAborted();
          try {
            const records = await readCustomBigWig(input, donor, assembly.size, signal);
            signal.throwIfAborted();
            save(key, { status: "ok", records, url: "" });
          } catch (error) {
            signal.throwIfAborted();
            save(key, { status: "error", records: [], url: "", message: (error as Error).message });
          }
          return;
        }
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
  }, [key, kind, input, donor, save]);
  return null;
}
