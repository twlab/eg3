import type { JsonPath, SubgraphJson } from "../gbz/subgraph";
import type { Locus } from "../comparison";
import { bases } from "./projection";

type Step = JsonPath["path"][number];
export interface Walk {
  steps: string[];
  sequence: string;
  labels: string[];
  reference: boolean;
}

const handle = (step: Step) => step.id + (step.is_reverse ? "−" : "+");
const site = { contig: "chr6", start: 31504248, end: 31504264 };
const insertion = { contig: "chr6", start: 31498631, end: 31498631 };
export const walkLimit = 3200;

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
  let found: Step[] | undefined;
  for (const { path } of paths) {
    const a = path.findIndex(s => s.id === left.id);
    const b = path.findIndex(s => s.id === right.id);
    if (a < 0 && b < 0) continue;
    if (a < 0 || b < 0 || found || path.some((s, i) =>
      (s.id === left.id && i !== a) || (s.id === right.id && i !== b))) return;
    const reverse = b < a;
    if ((path[a].is_reverse !== left.is_reverse) !== reverse ||
        (path[b].is_reverse !== right.is_reverse) !== reverse) return;
    found = reverse ? path.slice(b + 1, a).reverse().map(s => ({ ...s, is_reverse: !s.is_reverse }))
      : path.slice(a + 1, b);
  }
  return found;
}

// A shared axis exists only for acyclic walks. Never infer alignment from
// numeric node order or line up bases in different nodes just by sequence.
function order(walks: Walk[], handles: string[]) {
  if (handles.length > 48) return;
  const next = new Map(handles.map(h => [h, new Set<string>()]));
  const pending = new Set(handles);
  for (const { steps } of walks) {
    for (let i = 1; i < steps.length; i++) next.get(steps[i - 1])!.add(steps[i]);
  }
  const columns: string[] = [];
  while (pending.size) {
    const head = handles.find(h => pending.has(h) && !handles.some(p => pending.has(p) && next.get(p)!.has(h)));
    if (!head) return;
    columns.push(head);
    pending.delete(head);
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
  add(internal);
  for (const [label, fragments] of paths) {
    const walk = between(fragments, left, right);
    if (walk) add(walk, label);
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
    columns: order(groupsByCount, handles),
  };
}

export type WalkResult = ReturnType<typeof countWalks>;

export function walkTable(result: WalkResult) {
  const { locus, total, left, right, groups } = result;
  const gap = locus.start === locus.end;
  return [["contig", "start_1based", "end_inclusive", "insertion_after_1based", "left_flank", "right_flank", "oriented_nodes",
    "sequence", "matches_reference", "support", "spanning_haplotypes", "sample_haplotypes"],
  ...groups.map(g => [locus.contig, gap ? "" : locus.start + 1, gap ? "" : locus.end,
    gap ? locus.start : "", left, right, g.steps.join(","), g.sequence,
    g.reference, g.labels.length, total, g.labels.join(",")])].map(line => line.join("\t")).join("\n") + "\n";
}
