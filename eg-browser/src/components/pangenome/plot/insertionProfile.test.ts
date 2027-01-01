import { expect, it, vi } from "vitest";
import type { IntervalQuery, JsonPath, SubgraphJson } from "../gbz/subgraph";
import { InsufficientFlankError } from "./insertionCuts";
import { readInsertionCuts } from "./insertionProfile";
import { countWalks } from "./walkData";

const nodes: Record<string, string> = { a: "T", x: "ACG", b: "A", c: "T", y: "ACG" };
const locus = { contig: "chr1", start: 2001, end: 2001 };
const label = "HG001#1";
const signal = new AbortController().signal;

function path(walk: string, start = 4000, haplotype = 1): JsonPath {
  const steps = walk.split(" ").map(s => ({ id: s[0], is_reverse: s.endsWith("-") }));
  const length = steps.reduce((n, step) => n + nodes[step.id].length, 0);
  const sample = haplotype ? "HG001" : "GRCh38";
  return {
    name: sample + "#" + haplotype, sample, haplotype, is_reference: !haplotype, contig: haplotype ? "ctg" : "chr1",
    path: steps, length, interval: { start, end: start + length },
  };
}

function graph(...paths: JsonPath[]): SubgraphJson {
  return { nodes, edges: {}, paths: [path("a b c", 2000, 0), ...paths] };
}

it("reports shifts and CpG offsets in native order on either strand without another query", async () => {
  const data = graph(path("a x b c"), path("c- b- x- a-", 8000, 2));
  const result = countWalks(data, locus);
  const reader = { query: vi.fn(async () => data) };
  expect(await readInsertionCuts(reader, data, result, label, signal)).toEqual({ lo: 0, hi: 1, sites: [1] });
  expect(await readInsertionCuts(reader, data, result, "HG001#2", signal)).toEqual({ lo: -1, hi: 0, sites: [0] });
  expect(reader.query).not.toHaveBeenCalled();
});

const clipped = graph(path("a x b"));
const original = countWalks(clipped, locus);

it("widens the reference window for just the selected donor when a boundary reaches the fragment edge", async () => {
  const query = vi.fn<(request: IntervalQuery) => Promise<SubgraphJson>>().mockResolvedValue(graph(path("a x b c")));
  expect(await readInsertionCuts({ query }, clipped, original, label, signal)).toEqual({ lo: 0, hi: 1, sites: [1] });
  expect(query).toHaveBeenCalledTimes(1);
  const [request] = query.mock.calls[0];
  expect(request).toMatchObject({ sample: "GRCh38", haplotype: 0, contig: "chr1", haplotypes: [label], walkOn: true });
  expect(request.start).toBeLessThan(locus.start - 1);
  expect(request.end).toBeGreaterThan(locus.end + 1);
});

it("stops retrying when the wider windows still lack a stopping mismatch", async () => {
  const query = vi.fn(async () => clipped);
  await expect(readInsertionCuts({ query }, clipped, original, label, signal)).rejects.toThrow(InsufficientFlankError);
  expect(query).toHaveBeenCalledTimes(2);
});

it("rejects changed positions, another node with identical DNA and duplicate donor fragments", async () => {
  for (const wider of [
    graph(path("a x b c", 4001)), graph(path("a y b c")), graph(path("a x b c"), path("a x b c", 9000)),
  ]) {
    const query = vi.fn(async () => wider);
    await expect(readInsertionCuts({ query }, clipped, original, label, signal)).rejects.toThrow(/verify/);
    expect(query).toHaveBeenCalledTimes(1);
  }
});

it("discards an in-flight flank read after cancellation", async () => {
  const controller = new AbortController();
  const query = vi.fn(async () => {
    controller.abort();
    return graph(path("a x b c"));
  });
  await expect(readInsertionCuts({ query }, clipped, original, label, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(query).toHaveBeenCalledTimes(1);
});
