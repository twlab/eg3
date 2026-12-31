import type { CustomSignal, IntervalFormat } from "./customSignal";
import { projectIntervals, type DonorInterval, type IntervalFeature } from "./intervalProjection";
import type { Span } from "./projection";
import type { Eligible } from "./useNativeProfiles";

export interface IntervalSource {
  item: Eligible;
  kind: IntervalFormat;
  key: string;
  layer: CustomSignal["id"];
  name: string;
  input: File | string;
}

export type IntervalCache = Record<string, {
  status: "ok" | "error" | "unavailable";
  records: DonorInterval[];
  message?: string;
}>;

export function intervalSources(entries: (Eligible | undefined)[], custom: CustomSignal[]) {
  const sources: IntervalSource[] = [];
  for (const item of entries) {
    if (!item) continue;
    const label = item.donor.label;
    for (const { inputs, id, name } of custom) {
      const entry = inputs.get(label);
      if (entry && entry.format !== "bigwig") {
        sources.push({ item, kind: entry.format, key: label + "/" + id, layer: id, name, input: entry.input });
      }
    }
  }
  return sources;
}

export function prepareIntervals(sources: IntervalSource[], cache: IntervalCache, view: Span, native: boolean) {
  return sources.map(source => {
    const { map } = source.item;
    const file = cache[source.key];
    const records = file?.records ?? [];
    const axis = native ? { start: 0, end: map.range.end - map.range.start } : view;
    let mapped: IntervalFeature[] = [];
    let problem: string | undefined;
    try {
      mapped = projectIntervals(records, map, view, false);
    } catch (error) {
      problem = (error as Error).message;
    }
    const features = native ? projectIntervals(records, map, view, true) : mapped;
    return { ...source, axis, file, mapped, features, problem };
  });
}

export type IntervalRow = ReturnType<typeof prepareIntervals>[number];

function textCell(text: string) {
  const clean = text.replace(/[\r\n\t]/g, " ");
  return /^\s*[=+@-]/.test(clean) ? "'" + clean : clean;
}

// Each BED record is exported once, even when it projects to several pieces
// or only exists in native sequence. The reference pieces describe this window.
export function intervalTSV(rows: IntervalRow[], reference: string, view: Span, hash: string) {
  const chunks = [["graph_hash", "reference", "ref_window_start_1based", "ref_window_end_1based", "path",
    "assembly", "native_contig", "path_orientation", "track", "format", "name", "native_start_1based",
    "native_end_1based", "native_strand", "score", "ref_segments_1based", "status"].join("\t") + "\n"];
  for (const { file, item: { donor, map }, name, kind, mapped, problem } of rows) {
    if (!file) throw new Error("Intervals still loading");
    const parts = new Map(mapped.map(feature => [feature.record, feature.parts]));
    const prefix = [hash, reference, view.start + 1, view.end, donor.label, donor.id, donor.contig,
      map.reverse ? "-" : "+", textCell(name), kind === "bed" ? "BED" : "BigBed"].join("\t") + "\t";
    if (!file.records.length) {
      chunks.push(prefix + "\t".repeat(6) + (file.status === "ok" ? "no data" : file.status) + "\n");
    }
    let block = "";
    for (const record of file.records) {
      const segments = parts.get(record)?.map(part => (part.start + 1) + "-" + part.end).join(",");
      block += prefix + [textCell(record.name), record.start + 1, record.end, record.strand, record.score,
        segments, problem ? "projection limit" : segments ? "mapped" : "native only"].join("\t") + "\n";
      if (block.length > 65536) { chunks.push(block); block = ""; }
    }
    chunks.push(block);
  }
  return chunks;
}
