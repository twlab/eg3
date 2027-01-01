import type { SiteCatalog } from "@/lib/genomeCatalog";
import type { GraphReader } from "../gbz/client";
import type { SubgraphJson } from "../gbz/subgraph";
import { InsufficientFlankError, insertionCuts, summarizeCut, type InsertionCuts } from "./insertionCuts";
import { nativeWalkSequence, type WalkInterval, type WalkResult } from "./walkData";
import { walkCandidate } from "./nativeLocusLink";
import { loadNativeOnt } from "./nativeProfile";

export async function readInsertionCuts(reader: Pick<GraphReader, "query">, graph: SubgraphJson,
  result: WalkResult, label: string, signal: AbortSignal): Promise<InsertionCuts> {
  const { contig, start, end } = result.locus;
  const range = result.intervals.get(label);
  if (start !== end || !range || range.start >= range.end) {
    throw new Error("Choose a placed donor path with an insertion.");
  }
  function analyze(fragment: SubgraphJson) {
    signal.throwIfAborted();
    const seq = nativeWalkSequence(fragment, result, label);
    return insertionCuts(seq.dna, seq.start, seq.end);
  }
  // Usually the counted graph already contains both stopping mismatches.
  // For longer repeats ask the worker for just one donor alongside GRCh38.
  // Never turn a window edge into a biological boundary.
  for (const radius of [600, 4500]) {
    try { return analyze(graph); }
    catch (e) { if (!(e instanceof InsufficientFlankError)) throw e; }
    graph = await reader.query({ sample: "GRCh38", haplotype: 0, contig, start: Math.max(0, start - radius),
      end: start + radius, context: 32, walkOn: true, haplotypes: [label] });
  }
  return analyze(graph);
}

export interface InsertionProfile {
  cuts: InsertionCuts;
  label: string;
  range: WalkInterval;
  assembly?: string;
  url?: string;
  status: "ok" | "unavailable" | "error" | "empty";
  values: Map<number, number>;
}

// One verified native interval covers every placement, including flank CpGs
// outside the original walk. Do not reuse a clipped heatmap measurement.
export async function measureInsertion(cuts: InsertionCuts, range: WalkInterval, label: string,
  catalog: SiteCatalog | undefined, signal: AbortSignal): Promise<InsertionProfile> {
  const { start, end, contig } = range;
  const candidate = walkCandidate({ label, contig, start: start + cuts.lo, end: end + cuts.hi }, catalog);
  const profile = { cuts, label, range, assembly: candidate?.id, values: new Map<number, number>() };
  if (!cuts.sites.length) return { ...profile, status: "empty" };
  if (!candidate || !catalog || candidate.end - candidate.start > 150000) {
    return { ...profile, status: "unavailable" };
  }
  try {
    const { records, status, url } = await loadNativeOnt(candidate, catalog,
      AbortSignal.any([signal, AbortSignal.timeout(60000)]));
    signal.throwIfAborted();
    const sites = new Set(cuts.sites);
    for (const { c, value } of records) {
      if (sites.has(c - start)) profile.values.set(c - start, value);
    }
    return { ...profile, status, url };
  } catch {
    signal.throwIfAborted();
    return { ...profile, status: "error" };
  }
}

export function insertionTable(result: WalkResult, hash: string | undefined, profile: InsertionProfile, shift: number) {
  const { label, cuts, values, range, status, assembly, url } = profile;
  const { start, end, contig, reverse } = range;
  const graph = summarizeCut(cuts, end - start, 0, values);
  const selection = summarizeCut(cuts, end - start, shift, values);
  const original = new Set(graph.included);
  const selected = new Set(selection.included);
  const stable = new Set(selection.stable);
  const rows = [["graph_sha256", "reference", "insertion_after_1based", "left_flank", "right_flank",
    "sample_haplotype", "assembly", "native_contig", "orientation", "graph_start_1based", "graph_end_inclusive",
    "min_shift_bp", "max_shift_bp", "shift_bp", "selected_start_1based", "selected_end_inclusive",
    "native_C_1based", "native_G_1based", "membership", "in_graph_interval", "in_selected_interval",
    "status", "ONT_5mC_percent", "graph_mean_percent", "selected_mean_percent", "source"].join("\t")];
  for (const c of cuts.sites) {
    const state = status !== "ok" ? status : values.has(c) ? "measured" : "missing";
    rows.push([hash, result.locus.contig, result.locus.start, result.left, result.right, label, assembly, contig,
      reverse ? "-" : "+", start + 1, end, cuts.lo, cuts.hi, shift, start + shift + 1, end + shift,
      start + c + 1, start + c + 2, stable.has(c) ? "stable" : "boundary-dependent", original.has(c), selected.has(c),
      state, values.get(c), graph.mean, selection.mean, url].join("\t"));
  }
  return rows.join("\n") + "\n";
}
