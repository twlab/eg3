import type { JsonPath, SubgraphJson } from "../gbz/subgraph";
import type { Locus } from "../comparison";
import { walkLimit } from "../../../../../backend/api/pangenome.mjs";
import { bases } from "./projection";

type Step = JsonPath["path"][number];
export interface WalkInterval {
  contig: string;
  start: number;
  end: number;
  reverse: boolean;
}

export interface Walk {
  steps: string[];
  sequence: string;
  labels: string[];
  reference: boolean;
}

const handle = (step: Step) => step.id + (step.is_reverse ? "−" : "+");
const site = { contig: "chr6", start: 31504248, end: 31504264 };
const insertion = { contig: "chr6", start: 31498631, end: 31498631 };
export { walkLimit };

export type WalkFields = { gap: boolean; from: string; to: string };

export function walkFields(interval: Pick<Locus, "start" | "end">): WalkFields {
  const gap = interval.start === interval.end;
  return { gap, from: String(interval.start + (gap ? 0 : 1)), to: String(interval.end) };
}

export function walkSelection({ gap, from, to }: WalkFields, locus: Locus) {
  if (![from, gap ? from : to].every(value => /^\d+$/.test(value))) return;
  const start = Number(from) - 1, end = gap ? start + 2 : Number(to);
  if (start < locus.start || end > locus.end || start >= end || end - start > walkLimit) return;
  return gap ? { start: start + 1, end: start + 1 } : { start, end };
}

export function initialWalkInterval(locus: Locus) {
  // Count the interior between the endpoint nodes of the shared-path
  // example. Including either node selects a different, more distant flank.
  if (locus.contig === "chr17" && locus.start === 249488 && locus.end === 250512) {
    return { contig: "chr17", start: 249676, end: 250493 };
  }
  if (locus.contig === site.contig && locus.start <= site.start && locus.end >= site.end) return site;
  if (locus.contig === insertion.contig && locus.start < insertion.start && locus.end > insertion.end) return insertion;
  const start = Math.max(locus.start, Math.floor((locus.start + locus.end) / 2) - 50);
  return { contig: locus.contig, start, end: Math.min(start + 100, locus.end) };
}

// Both flanks must occur once across a sample/phase's returned fragments,
// in one contiguous path and in compatible orientations.
function between(paths: JsonPath[], left: Step, right: Step) {
  let found;
  for (const fragment of paths) {
    const { path } = fragment;
    const a = path.findIndex(s => s.id === left.id);
    const b = path.findIndex(s => s.id === right.id);
    if (a < 0 && b < 0) continue;
    if (a < 0 || b < 0 || found || path.some((s, i) =>
      (s.id === left.id && i !== a) || (s.id === right.id && i !== b))) return;
    const reverse = b < a;
    if ((path[a].is_reverse !== left.is_reverse) !== reverse ||
        (path[b].is_reverse !== right.is_reverse) !== reverse) return;
    const steps = reverse ? path.slice(b + 1, a).reverse().map(s => ({ ...s, is_reverse: !s.is_reverse }))
      : path.slice(a + 1, b);
    found = { steps, fragment, first: Math.min(a, b) + 1, reverse };
  }
  return found;
}

// The reader writes the fragment in native order, even if the two
// flanks run backwards. Keep the entire interior, excluding both flanks.
// Unplaced paths still contribute to the graph counts.
function locate({ fragment, first, steps, reverse }: NonNullable<ReturnType<typeof between>>,
  nodes: SubgraphJson["nodes"]): WalkInterval | undefined {
  const { interval, path, contig } = fragment;
  if (!interval || !contig || !Number.isSafeInteger(interval.start) || interval.start < 0 ||
      !Number.isSafeInteger(interval.end)) return;
  let pos = interval.start;
  let start = pos, end = pos;
  for (const [i, step] of path.entries()) {
    if (i === first) start = pos;
    if (i === first + steps.length) end = pos;
    const text = nodes[step.id];
    if (!text) return;
    pos += text.length;
  }
  if (pos === interval.end) return { contig, start, end, reverse };
}

// A shared axis exists only for acyclic walks. Never infer alignment from
// numeric node order or line up bases in different nodes just by sequence.
export function sharedOrder(walks: string[][], handles: string[]) {
  const next = new Map(handles.map(h => [h, new Set<string>()]));
  const pending = new Set(handles);
  const incoming = new Map(handles.map(h => [h, 0]));
  for (const steps of walks) {
    for (let i = 1; i < steps.length; i++) next.get(steps[i - 1])!.add(steps[i]);
  }
  for (const targets of next.values()) {
    for (const t of targets) incoming.set(t, incoming.get(t)! + 1);
  }
  const columns: string[] = [];
  while (pending.size) {
    const head = handles.find(h => pending.has(h) && !incoming.get(h));
    if (!head) return;
    columns.push(head);
    pending.delete(head);
    for (const t of next.get(head)!) incoming.set(t, incoming.get(t)! - 1);
  }
  return columns;
}

export function countWalks(graph: SubgraphJson, query: Locus) {
  const ref = graph.paths.find(p => p.is_reference);
  if (!ref?.interval || ref.contig !== query.contig || ref.sample !== "GRCh38" || ref.haplotype !== 0) {
    throw new Error("Could not identify the GRCh38 reference path.");
  }
  const sequence = (id: string) => {
    const text = graph.nodes[id];
    if (!text) throw new Error("Missing graph sequence. Try a smaller interval.");
    return text;
  };
  // Expand the two ends to whole nodes. Report the actual interior interval.
  let pos = ref.interval.start;
  let left: Step | undefined, right: Step | undefined;
  let start = pos, end = pos;
  for (const step of ref.path) {
    if (pos >= query.end) { right = step; end = pos; break; }
    pos += sequence(step.id).length;
    if (pos <= query.start) { left = step; start = pos; }
  }
  if (query.start === query.end && (start !== query.start || end !== query.end)) {
    throw new Error("This is not a reference node boundary. Select an interval instead.");
  }
  const internal = left && right && left.id !== right.id && between([ref], left, right);
  if (!left || !right || !internal || end - start > walkLimit) {
    throw new Error("No unique reference nodes flank this interval. Try another position or a shorter span.");
  }
  const paths = new Map<string, JsonPath[]>();
  for (const p of graph.paths) {
    if (!p.sample || !/^(HG|NA)\d+$/.test(p.sample) || (p.haplotype !== 1 && p.haplotype !== 2)) continue;
    const key = p.sample + "#" + p.haplotype;
    if (!paths.has(key)) paths.set(key, []);
    paths.get(key)!.push(p);
  }
  const groups = new Map<string, Walk>();
  const support = new Map<string, number>();
  const sequenceByNode = new Map<string, string>();
  const people = new Set<string>();
  function add(steps: Step[], label?: string) {
    const ids = steps.map(handle);
    const key = ids.join(",");
    if (!groups.has(key)) {
      const text = steps.map((step, i) => {
        const dna = bases(sequence(step.id), step.is_reverse);
        sequenceByNode.set(ids[i], dna);
        return dna;
      }).join("");
      groups.set(key, { steps: ids, sequence: text, labels: [], reference: !label });
    }
    if (label) {
      groups.get(key)!.labels.push(label);
      people.add(label.split("#")[0]);
    }
    for (const id of new Set(ids)) support.set(id, (support.get(id) ?? 0) + (label ? 1 : 0));
  }
  const intervals = new Map<string, WalkInterval>();
  add(internal.steps);
  for (const [label, fragments] of paths) {
    const walk = between(fragments, left, right);
    if (!walk) continue;
    add(walk.steps, label);
    const interval = locate(walk, graph.nodes);
    if (interval) intervals.set(label, interval);
  }
  if (!people.size) throw new Error("No haplotype spans both reference flanks unambiguously.");
  if (!support.size) throw new Error("All spanning haplotypes use the direct edge. No insertion here.");
  const groupsByCount = [...groups.values()].sort((a, b) =>
    b.labels.length - a.labels.length || a.sequence.localeCompare(b.sequence));
  const total = groupsByCount.reduce((n, group) => n + group.labels.length, 0);
  const handles = [...support.keys()].sort((a, b) => Number(a.slice(0, -1)) - Number(b.slice(0, -1)));
  return {
    locus: { contig: query.contig, start, end }, left: handle(left), right: handle(right),
    groups: groupsByCount, total, excluded: paths.size - total, samples: people.size,
    count: groupsByCount.filter(g => g.labels.length).length, handles, support, sequenceByNode,
    intervals, columns: handles.length <= 48 ? sharedOrder(groupsByCount.map(g => g.steps), handles) : undefined,
  };
}

export type WalkResult = ReturnType<typeof countWalks>;

// Re-identify a counted insertion on a wider graph before using its flanks.
// A different path fragment can carry the same inserted sequence. Match the
// oriented steps and the original native coordinates, not just the DNA.
export function nativeWalkSequence(graph: SubgraphJson, result: WalkResult, label: string) {
  const ref = graph.paths.find(p => p.is_reference && p.contig === result.locus.contig);
  const left = ref?.path.find(s => handle(s) === result.left);
  const right = ref?.path.find(s => handle(s) === result.right);
  const fragments = graph.paths.filter(p => p.sample + "#" + p.haplotype === label);
  const match = left && right && between(fragments, left, right);
  const range = match && locate(match, graph.nodes);
  const original = result.intervals.get(label);
  const walk = result.groups.find(g => g.labels.includes(label));
  if (!match || !range || !original || !walk || range.start !== original.start || range.end !== original.end ||
      range.contig !== original.contig || range.reverse !== original.reverse ||
      match.steps.length !== walk.steps.length || match.steps.some((s, i) => handle(s) !== walk.steps[i])) {
    throw new Error("Could not verify the insertion on a single donor fragment.");
  }
  // JSON steps are in native order, including on reverse traversals.
  const { fragment } = match;
  const dna = fragment.path.map(s => bases(graph.nodes[s.id], s.is_reverse)).join("");
  const start = range.start - fragment.interval!.start;
  const end = range.end - fragment.interval!.start;
  if (dna.slice(start, end) !== bases(walk.sequence, range.reverse)) {
    throw new Error("The donor sequence differs from the counted walk.");
  }
  return { dna, start, end };
}

export function walkTable(result: WalkResult) {
  const { locus, total, left, right, groups } = result;
  const gap = locus.start === locus.end;
  return [["contig", "start_1based", "end_inclusive", "insertion_after_1based", "left_flank", "right_flank", "oriented_nodes",
    "sequence", "matches_reference", "support", "spanning_haplotypes", "sample_haplotypes"],
  ...groups.map(g => [locus.contig, gap ? "" : locus.start + 1, gap ? "" : locus.end,
    gap ? locus.start : "", left, right, g.steps.join(","), g.sequence,
    g.reference, g.labels.length, total, g.labels.join(",")])].map(line => line.join("\t")).join("\n") + "\n";
}
