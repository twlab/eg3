import type { NativeGene, NativeProfile } from "./nativeProfile";
import type { CpG, ProfileMap } from "./profileProjection";
import { scoresFor } from "./profileProjection";
import type { Span } from "./projection";

export type Mark = CpG & { ref: number; score?: number };

// Clip both transcript and exon spans to the same one-to-one pieces used
// for CpG calls. A deletion leaves a gap. No base inside an insertion or an
// unequal replacement receives an inferred reference coordinate.
export function projectInterval(map: ProfileMap, span: Span): Span[] {
  const { range, reverse, ribbons } = map;
  const from = reverse ? range.end - span.end : span.start - range.start;
  const to = reverse ? range.end - span.start : span.end - range.start;
  const result: Span[] = [];
  let lo = 0, hi = ribbons.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (ribbons[mid].right <= from) lo = mid + 1;
    else hi = mid;
  }
  for (let i = lo; i < ribbons.length && ribbons[i].left < to; i++) {
    const { left, right, start } = ribbons[i];
    result.push({ start: start + Math.max(from, left) - left, end: start + Math.min(to, right) - left });
  }
  return result;
}

export function projectTranscript(map: ProfileMap, genes: NativeGene[]) {
  const { range, reverse } = map;
  const overlap = (g: Span) => Math.min(g.end, range.end) - Math.max(g.start, range.start);
  for (const gene of [...genes].sort((a, b) => overlap(b) - overlap(a))) {
    const body = projectInterval(map, gene);
    if (body.length) return { gene, body, reverse: (gene.strand === "-") !== reverse,
      exons: gene.exons.flatMap(exon => projectInterval(map, exon)) };
  }
}

// Internal insertion CpGs may be counted at a boundary but their measurements
// must stay on the donor axis. Do not include junction-spanning pairs.
function insertionCounts({ ribbons, sites, range, reverse }: ProfileMap) {
  const offsets = sites.flatMap(s => s.ref === undefined && s.c !== undefined
    ? [reverse ? range.end - 2 - s.c : s.c - range.start] : []).sort((a, b) => a - b);
  const pins: { boundary: number; length: number; count: number }[] = [];
  let next = 0;
  for (let i = 1; i < ribbons.length && next < offsets.length; i++) {
    const prev = ribbons[i - 1], curr = ribbons[i];
    if (prev.end !== curr.start || prev.right >= curr.left) continue;
    while (next < offsets.length && offsets[next] < prev.right) next++;
    const first = next;
    while (next < offsets.length && offsets[next] + 1 < curr.left) next++;
    if (next > first) pins.push({ boundary: curr.start, length: curr.left - prev.right, count: next - first });
  }
  return { pins, nativeOnly: offsets.length };
}

export function overlayData(map: ProfileMap, profile?: NativeProfile) {
  const scores = scoresFor(profile);
  const marks: Mark[] = [];
  let measured = 0;
  for (const site of map.sites) {
    if (site.ref === undefined) continue;
    const score = site.c === undefined ? undefined : scores.get(site.c);
    if (score !== undefined) measured++;
    marks.push({ ...site, ref: site.ref, score });
  }
  marks.sort((a, b) => a.ref - b.ref);
  return { ...insertionCounts(map), marks, measured, transcript: projectTranscript(map, profile?.genes.records ?? []) };
}

export function closestMark(marks: Mark[], position: number, tolerance: number) {
  let lo = 0, hi = marks.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (marks[mid].ref < position) lo = mid + 1;
    else hi = mid;
  }
  if (lo && (!marks[lo] || marks[lo].ref - position > position - marks[lo - 1].ref)) lo--;
  if (marks[lo] && Math.abs(marks[lo].ref - position) <= tolerance) return marks[lo];
}
