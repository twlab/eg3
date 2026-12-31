import type { SiteCatalog } from "@/lib/genomeCatalog";
import { hprcSignalUrl, loadHprcManifest, type SignalKind } from "@/lib/hprcTracks";
import { verifiedNativeAssembly, walkCandidate, type NativeCandidate } from "./nativeLocusLink";
import { readNativeBigWig } from "./nativeMethylationData";
import type { ProfileTrack } from "./nativeProfile";
import type { SignalInterval } from "./signalProjection";

export type { SignalKind };

// The manifest nominates a single phase-specific signal. Fiber-seq files can
// contain both phases, so require an exact PanSN name and assembly length even
// if a file has already worked for the other haplotype.
export async function loadPortalSignal(
  candidate: NativeCandidate, catalog: SiteCatalog, kind: SignalKind, signal: AbortSignal,
): Promise<ProfileTrack<SignalInterval>> {
  signal.throwIfAborted();
  const { id, label, start, end } = candidate;
  const unavailable: ProfileTrack<SignalInterval> = { status: "unavailable", url: "", records: [] };
  if (!id || end - start > 150000 || walkCandidate(candidate, catalog)?.id !== id) return unavailable;
  let url = "";
  try {
    const text = await loadHprcManifest();
    signal.throwIfAborted();
    const file = hprcSignalUrl(text, label, kind);
    if (!file) return unavailable;
    url = file;
    const assembly = await verifiedNativeAssembly(candidate, catalog);
    signal.throwIfAborted();
    if (!assembly) return unavailable;
    const features = await readNativeBigWig(candidate, url, assembly.size, start, end, signal);
    signal.throwIfAborted();
    if (!features) return { ...unavailable, url };
    if (features.length > end - start) throw new Error("Too many signal intervals");

    // Keep signed Kinnex values in native strand coordinates. BigWig blocks
    // can extend past the query. Never fill gaps or double-count overlaps.
    const percent = kind === "ont" || kind === "pacbio";
    const records = features.map(feature => {
      const value = feature.score;
      if (feature.summary || value === undefined || !Number.isFinite(value) ||
          (percent && (value < 0 || value > 100))) throw new Error("Invalid signal value");
      return { start: Math.max(start, feature.start), end: Math.min(end, feature.end), value };
    }).sort((a, b) => a.start - b.start);
    for (let i = 1; i < records.length; i++) {
      if (records[i].start < records[i - 1].end) throw new Error("Overlapping signal intervals");
    }
    return { status: "ok", url, records };
  } catch {
    signal.throwIfAborted();
    return { status: "error", url, records: [] };
  }
}
