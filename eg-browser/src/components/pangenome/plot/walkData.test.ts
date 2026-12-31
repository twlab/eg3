import { expect, it } from "vitest";
import type { JsonPath, SubgraphJson } from "../gbz/subgraph";
import { countWalks, initialWalkInterval, walkTable } from "./walkData";

const nodes: Record<string, string> = { "1": "AC", "2": "TT", "3": "G", "4": "TT", "5": "C" };
const region = { contig: "chr6", start: 2, end: 4 };

function path(sample: string, haplotype: number, walk: string): JsonPath {
  const path = walk.split(" ").map(step => ({ id: step[0], is_reverse: step.endsWith("-") }));
  const length = path.reduce((n, s) => n + nodes[s.id].length, 0);
  return {
    name: sample, sample, haplotype, contig: "chr6", is_reference: sample === "GRCh38",
    path, length, interval: { start: 0, end: length },
  };
}

function graph(others: JsonPath[], ref = "1 2 3"): SubgraphJson {
  return { nodes, paths: [path("GRCh38", 0, ref), path("CHM13", 0, ref), ...others], edges: {} };
}

it("targets the two MICB examples and keeps custom intervals inside the selected window", () => {
  expect(initialWalkInterval({ contig: "chr17", start: 249488, end: 250512 }))
    .toEqual({ contig: "chr17", start: 249676, end: 250493 });
  expect(initialWalkInterval({ ...region, start: 31502000, end: 31505200 }))
    .toEqual({ ...region, start: 31504248, end: 31504264 });
  expect(initialWalkInterval({ ...region, start: 31498000, end: 31499000 }))
    .toEqual({ ...region, start: 31498631, end: 31498631 });
  expect(initialWalkInterval(region)).toEqual(region);
});

it("groups oriented walks, distinguishing alternative nodes even if they spell the same sequence", () => {
  const result = countWalks(graph([
    path("HG001", 1, "1 2 3"), path("HG001", 2, "3- 2- 1-"), path("NA002", 2, "1 4 3"),
    path("HG003", 1, "1 2- 3"), path("HG003", 2, "1 3"),
  ]), { ...region, start: 3 });
  expect(result.locus).toEqual(region);
  expect(result).toMatchObject({ total: 5, count: 4, samples: 3, excluded: 0, left: "1+", right: "3+" });
  expect(result.groups[0]).toEqual({
    steps: ["2+"], sequence: "TT", labels: ["HG001#1", "HG001#2"], reference: true,
  });
  expect(result.groups.filter(g => g.sequence === "TT")).toHaveLength(2);
  expect(result.groups.find(g => g.steps.includes("2−"))?.sequence).toBe("AA");
  expect(result.groups.find(g => !g.steps.length)?.labels).toEqual(["HG003#2"]);
  expect(result.support.get("2+")).toBe(2);
  expect(result.columns?.length).toBe(3);
});

it("omits multiple, split, missing and strand-inconsistent flanks from the denominator", () => {
  const result = countWalks(graph([
    path("HG001", 1, "1 2 3"), path("HG001", 1, "1 4 3"),
    path("HG002", 1, "1 2"), path("HG002", 1, "2 3"),
    path("HG003", 2, "1 1 2 3"), path("NA004", 1, "1 2 3-"), path("HG005", 1, "2"),
    path("HG006", 2, "1 4 3"),
  ]), region);
  expect(result).toMatchObject({ total: 1, count: 1, samples: 1, excluded: 5 });
  expect(result.groups.find(g => g.reference)?.labels).toEqual([]);
});

it("reports a boundary insertion without manufacturing a reference span", () => {
  const result = countWalks(graph([path("HG001", 1, "1 2 3"), path("HG001", 2, "1 3")], "1 3"),
    { ...region, end: 2 });
  expect(result.locus).toEqual({ ...region, end: 2 });
  expect(result.groups.find(g => g.reference)?.sequence).toBe("");
  expect(walkTable(result)).toContain("chr6\t\t\t2\t1+\t3+\t2+\tTT\tfalse\t1\t2\tHG001#1");
  expect(() => countWalks(graph([]), { ...region, start: 3, end: 3 })).toThrow(/node boundary/);
});

it("counts repeated nodes once per haplotype and declines a misleading cyclic matrix", () => {
  const result = countWalks(graph([path("HG001", 1, "1 4 5 4 3")]), region);
  expect(result.support.get("4+")).toBe(1);
  expect(result.columns).toBeUndefined();
  expect(result.groups[0].sequence).toBe("TTCTT");
});

it("requires a complete, unambiguous reference and at least one spanning sample", () => {
  expect(() => countWalks(graph([]), region)).toThrow(/No haplotype/);
  expect(() => countWalks(graph([], "1 2 3 1"), region)).toThrow(/unique reference/);
  expect(() => countWalks(graph([]), { ...region, end: 5 })).toThrow(/unique reference/);
});
