import { expect, it } from "vitest";
import type { JsonPath, SubgraphJson } from "../gbz/subgraph";
import { project } from "./projection";

const nodes: Record<string, string> = { a: "AC", b: "GG", c: "TT", x: "T", y: "GC", z: "CTC" };
function path(name: string, start: number, steps: string): JsonPath {
  const [sample, haplotype, contig] = name.split("#");
  const path = steps.split(" ").map(token => ({ id: token[0], is_reverse: token.endsWith("-") }));
  const length = path.reduce((n, step) => n + nodes[step.id].length, 0);
  return {
    sample, haplotype: Number(haplotype), contig, name, path, length, is_reference: sample === "ref",
    interval: { start, end: start + length },
  };
}

const reference = "ref#1#chr1";
const graph = (...paths: JsonPath[]): SubgraphJson => ({
  nodes, edges: {}, paths: [path(reference, 10, "a b c"), ...paths],
});
const span = { start: 10, end: 16 };

it("checks the indexed reference haplotype and separates absent and deleted bases", () => {
  const data = graph(path("S#1#ctg", 30, "a c"));
  expect(project(data, span, "ref#0#chr1", ["S#1"])).toEqual([]);
  const [, present, absent] = project(data, span, reference, ["S#1", "S#2"]);
  expect(present.changes).toEqual([{ kind: "deletion", start: 12, end: 14, ref: "GG", alt: "" }]);
  expect(present.range).toEqual({ start: 30, end: 34 });
  expect(absent.blocks).toEqual([]);
  expect(absent.range).toBeUndefined();
});

it("clips a reversed walk in path coordinates and preserves its strand", () => {
  const data = graph(path("S#1#contig32", 150, "c- b- a-"));
  const [, lane] = project(data, { start: 11, end: 14 }, reference, ["S#1"]);
  expect(lane.range).toEqual({ start: 152, end: 155 });
  expect(lane.blocks).toEqual([{ start: 11, end: 14, reverse: true }]);
  expect(lane.changes).toEqual([]);
});

it("keeps separated fragments and repeat passes instead of filling an unmapped gap", () => {
  const data = graph(path("S#1#left", 100, "a"), path("S#1#right", 200, "c"), path("S#2#dup", 300, "a b a b"));
  const [, first, second, third, fourth] = project(data, span, reference, ["S#1", "S#2"]);
  expect(first.blocks).toEqual([{ start: 10, end: 12, reverse: false }]);
  expect(second.blocks).toEqual([{ start: 14, end: 16, reverse: false }]);
  expect(second.contig).toBe("right");
  expect(third.range).toEqual({ start: 300, end: 304 });
  expect(fourth.range).toEqual({ start: 304, end: 308 });
});

it("trims shared bases, complements reversed alleles and excludes insertions on the right boundary", () => {
  const data = graph(path("S#1#ctg", 20, "a y c"), path("S#2#ctg", 35, "c- b- x a-"));
  const [, sub, insert] = project(data, span, reference, ["S#1", "S#2"]);
  expect(sub.changes).toEqual([{ kind: "substitution", start: 13, end: 14, ref: "G", alt: "C" }]);
  expect(insert.changes).toEqual([{ kind: "insertion", start: 12, end: 12, ref: "", alt: "A" }]);
  expect(project(data, { start: 10, end: 12 }, reference, ["S#2"])[1].changes).toEqual([]);
});

it("marks a clipped replacement as partial without inventing a base coordinate", () => {
  const [, lane] = project(graph(path("S#1#ctg", 20, "a z c")), { start: 13, end: 14 }, reference, ["S#1"]);
  expect(lane.partial).toBe(true);
  expect(lane.range).toBeUndefined();
  expect(lane.changes[0]).toEqual({ kind: "replacement", start: 12, end: 14, ref: "GG", alt: "CTC" });
});

it("keeps internal inversions separate from the flanking strand", () => {
  const [, lane] = project(graph(path("S#1#ctg", 20, "a b- c")), span, reference, ["S#1"]);
  expect(lane.blocks).toEqual([
    { start: 10, end: 12, reverse: false },
    { start: 12, end: 14, reverse: true },
    { start: 14, end: 16, reverse: false },
  ]);
});
