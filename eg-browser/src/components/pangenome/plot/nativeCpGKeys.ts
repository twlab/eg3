import type { SubgraphJson } from "../gbz/subgraph";
import type { ProfileMap } from "./profileProjection";

// Match the two oriented, 1-based graph addresses used by walkMatrix.
// An insertion offset or a single shared base cannot identify a CpG.
export function nativeCpGKeys(graph: SubgraphJson, label: string, contig: string, map: ProfileMap): Map<number, string> {
  const keys = new Map<number, string>();
  const { range, reverse } = map;
  if (!contig || !Number.isSafeInteger(range.start) || range.start < 0 ||
      !Number.isSafeInteger(range.end) || range.end <= range.start) return keys;
  const coordinates: number[] = [];
  for (const { kind, c } of map.sites) {
    if (kind === "native" && c !== undefined && Number.isSafeInteger(c) &&
        c >= range.start && c + 1 < range.end) coordinates.push(c);
  }
  if (!coordinates.length) return keys;

  const fragments = graph.paths.filter(p => !p.is_reference && p.sample != null && p.haplotype != null &&
    p.sample + "#" + p.haplotype === label);
  const hits = fragments.filter(p => p.contig === contig && p.interval &&
    p.interval.start < range.end && p.interval.end > range.start);
  if (hits.length !== 1) return keys;
  const { path, interval, length } = hits[0];
  if (!interval || !Number.isSafeInteger(interval.start) || interval.start < 0 ||
      !Number.isSafeInteger(interval.end) || interval.start > range.start || interval.end < range.end ||
      interval.end - interval.start !== length) return keys;

  // Even a second occurrence outside the clipped profile makes that
  // node ambiguous. Count across the sample/phase, including unplaced walks.
  const counts = new Map<string, number>();
  for (const fragment of fragments) {
    for (const { id } of fragment.path) counts.set(id, (counts.get(id) ?? 0) + 1);
  }
  const sequence = (id: string) => graph.nodes[id] ?? graph.beyond?.nodes[id];
  let end = interval.start;
  for (const { id } of path) {
    const dna = sequence(id);
    if (!dna) return keys;
    end += dna.length;
  }
  if (end !== interval.end) return keys;

  // Steps are stored in native order. Visit only the requested bases,
  // advancing the cursor even when the G falls in a different node.
  let i = 0, start = interval.start;
  function address(pos: number, isC: boolean) {
    while (i < path.length) {
      const { id, is_reverse } = path[i];
      const dna = sequence(id);
      const offset = pos - start;
      if (offset < dna.length) {
        if (counts.get(id) !== 1) return;
        const base = dna[is_reverse ? dna.length - 1 - offset : offset];
        if (base !== (isC !== is_reverse ? "C" : "G")) return;
        return id + (is_reverse !== reverse ? "−" : "+") + ":" + (reverse ? dna.length - offset : offset + 1);
      }
      start += dna.length;
      i++;
    }
  }
  for (const c of coordinates.sort((a, b) => a - b)) {
    const first = address(c, true);
    const second = address(c + 1, false);
    if (first && second) keys.set(c, reverse ? second + "/" + first : first + "/" + second);
  }
  return keys;
}
