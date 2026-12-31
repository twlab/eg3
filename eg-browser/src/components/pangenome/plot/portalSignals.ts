import type { SiteCatalog } from "@/lib/genomeCatalog";
import { hprcSignalUrl, loadHprcManifest, type SignalKind } from "@/lib/hprcTracks";
import { verifiedNativeAssembly, walkCandidate, type NativeCandidate } from "./nativeLocusLink";
import { readNativeBigWig, signalIntervals } from "./nativeMethylationData";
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
    const records = signalIntervals(features, start, end, kind === "ont" || kind === "pacbio");
    return { status: "ok", url, records };
  } catch {
    signal.throwIfAborted();
    return { status: "error", url, records: [] };
  }
}
