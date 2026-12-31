import type { SiteCatalog } from "@/lib/genomeCatalog";
import { walkCandidate, type NativeCandidate } from "./nativeLocusLink";
import { sharedOrder, type WalkInterval, type WalkResult } from "./walkData";

export interface MatrixRow {
  label: string;
  range?: WalkInterval;
  candidate?: NativeCandidate;
}

export interface MatrixGroup {
  id: string;
  reference: boolean;
  length: number;
  offsets: Map<string, number>;
  rows: MatrixRow[];
}

export interface Measurement {
  status: "ok" | "error" | "unavailable";
  values: Map<number, number>;
  url: string;
}

export type Measurements = Map<string, Measurement>;

// Match *both* bases by oriented node and offset. The C alone is
// insufficient when a walk branches immediately before the G.
// Node offsets in keys are 1-based in traversal order.
export function walkMatrix(result: WalkResult, catalog?: SiteCatalog) {
  const groups: MatrixGroup[] = [];
  const keys = new Set<string>();
  for (const [index, walk] of result.groups.entries()) {
    const offsets = new Map<string, number>();
    let pos = 0, prevC = "";
    for (const step of walk.steps) {
      const dna = result.sequenceByNode.get(step)!;
      for (let i = 0; i < dna.length; i++, pos++) {
        if (prevC && dna[i] === "G") {
          const key = prevC + "/" + step + ":" + (i + 1);
          if (offsets.has(key)) return { error: "A CpG occurs more than once on a walk." };
          offsets.set(key, pos - 1);
          keys.add(key);
          if (keys.size > 256) return { error: "More than 256 distinct graph CpGs." };
        }
        prevC = dna[i] === "C" ? step + ":" + (i + 1) : "";
      }
    }
    const rows = walk.labels.map(label => {
      const range = result.intervals.get(label);
      const candidate = offsets.size && range && range.end - range.start === pos && pos <= 150000
        ? walkCandidate({ label, contig: range.contig, start: range.start, end: range.end }, catalog) : undefined;
      return { label, range, candidate };
    });
    groups.push({ id: "W" + (index + 1), length: pos, reference: walk.reference, offsets, rows });
  }
  const columns = sharedOrder(groups.map(g => [...g.offsets.keys()]), [...keys]);
  if (!columns) return { error: "CpGs occur in conflicting orders across walks." };
  const reference = groups.find(g => g.reference)!.offsets;
  return { columns, groups: groups.filter(g => g.rows.length), reference };
}

export function nativeC(row: MatrixRow, offset: number | undefined) {
  const { range } = row;
  if (offset === undefined || !range) return;
  return range.reverse ? range.end - 2 - offset : range.start + offset;
}

export function cell(row: MatrixRow, offset: number | undefined, data?: Measurement) {
  const c = nativeC(row, offset);
  const value = c === undefined ? undefined : data?.values.get(c);
  const status = offset === undefined ? "absent" : !row.candidate ? "unavailable"
    : !data ? "unloaded" : data.status !== "ok" ? data.status : value === undefined ? "missing" : "measured";
  return { c, status, value } as const;
}

// Preview choices are deterministic, not a population sample. Start with
// selected paths, then take four per walk before revisiting large groups.
export function pendingRows(groups: MatrixGroup[], selected: string[], data: Measurements) {
  const lists = groups.map(g => g.rows.filter(r => r.candidate));
  const first = lists.flat().filter(r => selected.includes(r.label));
  const rest = lists.map(list => list.filter(r => !selected.includes(r.label)));
  const longest = Math.max(0, ...rest.map(list => list.length));
  for (let i = 0; i < longest; i += 4) {
    for (const list of rest) first.push(...list.slice(i, i + 4));
  }
  return first.filter(r => !data.has(r.label));
}

// Never queue hundreds of simultaneous BigWig readers. A failed path
// leaves the rest of the batch usable, and cancellation retires stale work.
export async function readRows(rows: MatrixRow[], catalog: SiteCatalog, signal: AbortSignal,
  save: (label: string, measurement: Measurement) => void) {
  let next = 0;
  async function worker() {
    while (!signal.aborted && next < rows.length) {
      const { label, candidate } = rows[next++];
      if (!candidate) continue;
      try {
        const limit = AbortSignal.any([signal, AbortSignal.timeout(60000)]);
        const { loadNativeOnt } = await import("./nativeProfile");
        limit.throwIfAborted();
        const { url, records, status } = await loadNativeOnt(candidate, catalog, limit);
        limit.throwIfAborted();
        if (!signal.aborted) save(label, { status, url, values: new Map(records.map(r => [r.c, r.value])) });
      } catch {
        if (!signal.aborted) save(label, { status: "error", url: "", values: new Map() });
      }
    }
  }
  await Promise.all([worker(), worker(), worker()]);
}

// Keep empty cells and unrequested rows explicit. Join W numbers to
// the corresponding one-based data row in Export walks for the full DNA.
export function matrixTable(result: WalkResult, hash: string | undefined, groups: MatrixGroup[], columns: string[],
  data: Measurements) {
  const { locus, left, right } = result;
  const gap = locus.start === locus.end;
  const header = ["graph_sha256", "contig", "start_1based", "end_inclusive", "insertion_after_1based",
    "left_flank", "right_flank", "walk", "walk_bp", "matches_reference", "sample_haplotype", "assembly",
    "native_contig", "orientation", "column", "oriented_C_G_1based", "walk_C_1based", "native_C_1based",
    "status", "ONT_5mC_percent", "source"];
  const lines = [header.join("\t")];
  for (const group of groups) {
    for (const row of group.rows) {
      const measurement = data.get(row.label);
      const prefix = [hash, locus.contig, gap ? "" : locus.start + 1, gap ? "" : locus.end,
        gap ? locus.start : "", left, right, group.id, group.length, group.reference, row.label, row.candidate?.id,
        row.range?.contig, row.range && (row.range.reverse ? "-" : "+")].join("\t");
      columns.forEach((key, i) => {
        const offset = group.offsets.get(key);
        const { c, status, value } = cell(row, offset, measurement);
        lines.push([prefix, i + 1, key, offset === undefined ? "" : offset + 1, c === undefined ? "" : c + 1,
          status, value, measurement?.url].join("\t"));
      });
    }
  }
  return lines.join("\n") + "\n";
}
