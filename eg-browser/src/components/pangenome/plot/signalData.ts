import type { CustomSignal } from "./customSignal";
import type { ProfileTrack } from "./nativeProfile";
import type { SignalKind } from "./portalSignals";
import type { Span } from "./projection";
import { nativeSignal, projectSignal, type SignalInterval } from "./signalProjection";
import type { Eligible } from "./useNativeProfiles";

export const signalLayers = {
  ont: "ONT Fiber-seq",
  pacbio: "PacBio Fiber-seq",
  rna: "Kinnex RNA",
};

export type SignalLayer = keyof typeof signalLayers;
export type PlotLayer = SignalLayer | CustomSignal["id"];
export type SignalCache = Record<string, ProfileTrack<SignalInterval> & { message?: string }>;
export type SignalSource = { item: Eligible; key: string; name: string } & (
  { kind: SignalKind; layer: SignalLayer; input?: undefined } |
  { kind: "custom"; layer: CustomSignal["id"]; input: File | string }
);

export function signalSources(entries: (Eligible | undefined)[], layers: SignalLayer[], tracks: CustomSignal[] = []) {
  const sources: SignalSource[] = [];
  for (const item of entries) {
    if (!item) continue;
    const label = item.donor.label;
    for (const layer of layers) {
      const kinds: SignalKind[] = layer === "rna" ? ["plus", "minus"] : [layer];
      for (const kind of kinds) sources.push({ item, kind, key: label + "/" + kind, layer, name: signalLayers[layer] });
    }
    for (const { id, inputs, name } of tracks) {
      const entry = inputs.get(label);
      if (entry?.format === "bigwig") sources.push({ item, kind: "custom", key: label + "/" + id, layer: id, name, input: entry.input });
    }
  }
  return sources;
}

// Both haplotypes use the same scale for a given assay, including the
// two native strands of Kinnex. Keep full resolution for the hover values.
export function prepareSignals(sources: SignalSource[], cache: SignalCache, view: Span, native: boolean) {
  const rows = sources.map(source => {
    const { item: { map }, key } = source;
    const file = cache[key];
    const axis = native ? { start: 0, end: map.range.end - map.range.start } : view;
    const records = file?.records ?? [];
    const intervals = native ? nativeSignal(records, map) : projectSignal(records, map, view);
    return { ...source, file, axis, intervals };
  });
  const peaks: Record<PlotLayer, number> = { rna: 0, ont: 0, pacbio: 0 };
  const signed = new Set<PlotLayer>(["rna"]);
  for (const { layer, intervals } of rows) {
    peaks[layer] ??= 0;
    for (const { value } of intervals) {
      peaks[layer] = Math.max(peaks[layer], Math.abs(value));
      if (value < 0) signed.add(layer);
    }
  }
  // Round up at two significant digits. A flat zero still has a baseline.
  function scale(peak: number) {
    if (!peak) return 1;
    const factor = 10 ** (1 - Math.floor(Math.log10(peak)));
    return Math.ceil(peak * factor) / factor;
  }
  for (const layer of Object.keys(peaks) as PlotLayer[]) peaks[layer] = scale(peaks[layer]);
  return { rows, maxima: peaks, signed };
}

export type SignalPlotData = ReturnType<typeof prepareSignals>;

export function signalAt(intervals: SignalInterval[], pos: number) {
  let lo = 0, hi = intervals.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (intervals[mid].end <= pos) lo = mid + 1;
    else hi = mid;
  }
  const interval = intervals[lo];
  if (interval && interval.start <= pos) return interval.value;
}

// Convert a displayed reference base to an absolute donor base only when
// its ribbon maps one-to-one. An uncovered reference base is a gap.
export function donorPosition({ range, reverse, ribbons }: Eligible["map"], offset: number) {
  let lo = 0, hi = ribbons.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ribbons[mid].end <= offset) lo = mid + 1;
    else hi = mid;
  }
  const ribbon = ribbons[lo];
  if (!ribbon || offset < ribbon.start) return;
  const pos = ribbon.left + offset - ribbon.start;
  return reverse ? range.end - pos - 1 : range.start + pos;
}

// Export native intervals once, including sequence that cannot be placed
// on the reference. Never export the pixel means as observations.
export function signalTSV(data: SignalPlotData, reference: string, view: Span, hash: string) {
  const chunks = [["graph_hash", "reference", "ref_window_start_1based", "ref_window_end_1based",
    "path", "assembly", "native_contig", "path_orientation", "assay", "native_strand",
    "native_start_1based", "native_end_1based", "value", "status", "source"].join("\t") + "\n"];
  for (const { item: { donor, map }, file, layer, kind, name } of data.rows) {
    if (!file) throw new Error("Signal still loading");
    const strand = kind === "plus" ? "+" : kind === "minus" ? "-" : "";
    // A fixed prefix also keeps user labels from becoming spreadsheet formulas.
    const assay = kind === "custom" ? "BigWig · " + name.replace(/\s+/g, " ")
      : layer === "rna" ? "Kinnex signal" : name + " accessible %";
    const prefix = [hash, reference, view.start + 1, view.end, donor.label, donor.id, donor.contig,
      map.reverse ? "-" : "+", assay, strand].join("\t") + "\t";
    const source = kind === "custom" ? "Custom BigWig" : file.url;
    const suffix = "\t" + source + "\n";
    let block = "";
    if (!file.records.length) block = prefix + "\t\t\t" + (file.status === "ok" ? "no data" : file.status) + suffix;
    for (const record of file.records) {
      block += prefix + [record.start + 1, record.end, record.value, "measured"].join("\t") + suffix;
      if (block.length > 65536) { chunks.push(block); block = ""; }
    }
    chunks.push(block);
  }
  return chunks;
}
