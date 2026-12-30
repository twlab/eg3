import type { SubgraphJson } from "../gbz/subgraph";
import { bases, project, type Change, type Lane, type Span, type WalkPiece } from "./projection";

// A reference base and an insertion immediately before it have separate
// addresses. They must remain selectable even at the same screen pixel.
export const baseSite = (bp: number) => 2 * bp + 1;
export const positionOf = (site: number) => Math.floor(site / 2);
export const isInsertion = (site: number) => site % 2 === 0;
export const changeSite = (event: Change, start: number) =>
  2 * Math.max(start, event.start) + (event.kind === "insertion" ? 0 : 1);

interface Run extends Span {
  first?: number;
  reverse: boolean;
  sequence: string;
  kind?: Change["kind"];
}

export interface SequenceRow {
  lane: Lane;
  runs: Run[];
  extra: Map<number, Run>;
}

export interface Allele {
  kind: "match" | Change["kind"] | "unmapped" | "gap";
  text: string;
  // The native interval is always in ascending order. text faces the reference.
  native?: Span;
  reverse?: boolean;
}

function addPiece(row: SequenceRow, piece: WalkPiece) {
  const { start, end, sequence, first, reverse, change } = piece;
  function add(lo: number, hi: number, offset: number, letters: string, kind?: Change["kind"]) {
    if (hi === lo && !letters) return;
    const run: Run = { start: lo, end: hi, sequence: letters, kind, reverse,
      first: first === undefined ? undefined : first + (reverse ? -offset : offset) };
    if (hi > lo) row.runs.push(run);
    else row.extra.set(lo, run);
  }
  if (!change) return add(start, end, 0, sequence);
  // Trim common ends in both coordinate systems. An unequal replacement
  // is one indivisible event, never a guessed per-base alignment.
  const prefix = change.start - start;
  const suffix = prefix + change.alt.length;
  add(start, change.start, 0, sequence.slice(0, prefix));
  add(change.start, change.end, prefix, change.alt, change.kind);
  add(change.end, end, suffix, sequence.slice(suffix));
}

function findRun(runs: Run[], bp: number) {
  let lo = 0, hi = runs.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (runs[mid].end <= bp) lo = mid + 1;
    else hi = mid;
  }
  const hit = runs[lo];
  return hit && hit.start <= bp ? hit : undefined;
}

export function allele(row: SequenceRow, site: number): Allele {
  const bp = positionOf(site);
  const insertion = isInsertion(site);
  const run = insertion ? row.extra.get(bp) : findRun(row.runs, bp);
  if (!run) {
    if (insertion && findRun(row.runs, bp)) return { kind: "gap", text: "" };
    return { kind: "unmapped", text: "" };
  }
  if (run.kind === "deletion") return { kind: "deletion", text: "" };
  if (run.first === undefined || !run.sequence.length) return { kind: "unmapped", text: "" };
  const whole = insertion || run.kind === "replacement";
  const text = whole ? run.sequence : run.sequence[bp - run.start];
  if (!text) return { kind: "unmapped", text: "" };
  const offset = whole ? 0 : bp - run.start;
  const start = run.reverse ? run.first - offset - text.length + 1 : run.first + offset;
  return { kind: run.kind ?? "match", text, reverse: run.reverse, native: { start, end: start + text.length } };
}

export function nativeBases(call: Allele) {
  return bases(call.text, !!call.reverse);
}

export function nativePosition(row: SequenceRow, call: Allele) {
  if (!row.lane.contig || !call.native) return "";
  const { start, end } = call.native;
  return row.lane.contig + ":" + (start + 1) + (end === start + 1 ? "" : "–" + end);
}

// Both letters must be directly adjacent on the selected contig as well as
// on the reference. Do not infer a CpG across an indel, inversion or gap.
function pair(row: SequenceRow, left: number) {
  const a = allele(row, baseSite(left)), b = allele(row, baseSite(left + 1));
  if (!a.native || !b.native || a.reverse !== b.reverse ||
      a.kind === "replacement" || b.kind === "replacement" ||
      (a.reverse ? b.native.end !== a.native.start : a.native.end !== b.native.start)) return;
  const seq = a.text + b.text;
  return /^[ACGT]{2}$/.test(seq) ? seq : undefined;
}

export function contextAt(rows: SequenceRow[], site: number, view: Span) {
  if (isInsertion(site)) return;
  const bp = positionOf(site);
  for (const left of [bp - 1, bp]) {
    if (left < view.start || left + 1 >= view.end) continue;
    const pairs = rows.map(row => pair(row, left));
    const ref = pairs[0];
    if (ref && pairs.some(s => s === "CG")) {
      return { left, pairs, changed: pairs.some(s => s && (s === "CG") !== (ref === "CG")) };
    }
  }
}

export function traceSequence(graph: SubgraphJson, view: Span, reference: string, haplotypes: string[]) {
  const traces = new Map<Lane, SequenceRow>();
  function trace(lane: Lane) {
    let row = traces.get(lane);
    if (!row) {
      row = { lane, runs: [], extra: new Map() };
      traces.set(lane, row);
    }
    return row;
  }
  const rows = project(graph, view, reference, haplotypes, (lane, piece) => addPiece(trace(lane), piece)).map(trace);
  const sites = new Set<number>();
  const substitutions = new Set<number>();
  for (const { lane } of rows) {
    for (const change of lane.changes) {
      const site = changeSite(change, view.start);
      sites.add(site);
      if (change.kind === "substitution" && change.ref.length === 1) substitutions.add(site);
    }
  }
  const changes = [...sites].sort((a, b) => a - b);
  const cpg = changes.filter(site => substitutions.has(site) && contextAt(rows, site, view)?.changed);
  return { rows, changes, cpg };
}

// Keep insertion slots separate, including an insertion before base 1.
export function windowSites(view: Span, focus: number, changes: number[]) {
  const width = 21;
  const start = Math.max(view.start, Math.min(positionOf(focus) - Math.floor(width / 2), view.end - width));
  const insertions = new Set(changes.filter(isInsertion));
  const sites: number[] = [];
  for (let p = start; p < Math.min(view.end, start + width); p++) {
    if (insertions.has(p * 2)) sites.push(p * 2);
    sites.push(baseSite(p));
  }
  // A dense run of insertions must not squeeze the base labels together.
  const from = Math.max(0, Math.min(sites.indexOf(focus) - Math.floor(width / 2), sites.length - width));
  return sites.slice(from, from + width);
}

export interface OntResult {
  c: number;
  value: number | null;
  url: string;
}

export function exportSite(rows: SequenceRow[], view: Span, focus: number, sourceHash?: string,
    measured: Record<number, OntResult> = {}) {
  const columns = ["graph_hash", "reference", "reference_contig", "position_1based", "site", "path", "pass",
    "kind", "reference_facing_dna", "native_contig", "native_start_1based", "native_end_inclusive",
    "strand", "native_dna", "context_start_1based", "dinucleotide", "ont_native_c_1based", "ont_5mc_percent", "ont_source"];
  const ref = rows[0].lane;
  const context = contextAt(rows, focus, view);
  const lines = rows.map(({ lane }, i) => {
    const call = allele(rows[i], focus);
    const pair = context?.pairs[i];
    const obs = pair === "CG" ? measured[i] : undefined;
    const pass = rows.slice(0, i + 1).filter(other => other.lane.label === lane.label).length;
    return [sourceHash, ref.label, ref.contig, positionOf(focus) + 1, isInsertion(focus) ? "before" : "base",
      lane.label, pass, call.kind, call.text, lane.contig, call.native && call.native.start + 1, call.native?.end,
      call.native && (call.reverse ? "-" : "+"), nativeBases(call), context && context.left + 1, pair,
      obs && obs.c + 1, obs && (obs.value ?? "no data"), obs?.url];
  });
  // Graph labels are user input. Do not let a spreadsheet evaluate them.
  return [columns, ...lines].map(line => line.map(value => {
    const text = String(value ?? "").replace(/[\t\r\n]/g, " ");
    return text.length > 1 && /^\s*[=+@-]/.test(text) ? "'" + text : text;
  }).join("\t")).join("\n") + "\n";
}
