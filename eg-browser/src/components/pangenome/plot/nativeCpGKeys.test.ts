import { expect, it } from "vitest";
import type { JsonPath, SubgraphJson } from "../gbz/subgraph";
import { nativeCpGKeys } from "./nativeCpGKeys";
import { projectProfile, type ProfileMap } from "./profileProjection";
import { traceSequence } from "./sequence";

const nodes: Record<string, string> = {
  a: "AA", b: "TT", x: "TAC", y: "GT", z: "GT", extra: "AAA", pair: "CG", multi: "ACGCGTT", c: "C", g: "G",
};

function path(steps: string, start = 0, sample = "A"): JsonPath {
  const path = steps.split(" ").map(s => ({ id: s.replace(/-$/, ""), is_reverse: s.endsWith("-") }));
  const length = path.reduce((n, s) => n + nodes[s.id].length, 0);
  return {
    name: sample + "#1#ctg", sample, haplotype: 1, contig: "ctg", path, length,
    is_reference: sample === "ref", interval: { start, end: start + length },
  };
}

const graph = (...paths: JsonPath[]): SubgraphJson => ({ nodes, edges: {}, paths });
const profile = (start: number, end: number, ...cs: number[]): ProfileMap => ({
  range: { start, end }, reverse: false, ribbons: [], sites: cs.map(c => ({ kind: "native", c })),
});

it("links both sides of a junction across shifted insertions, but distinguishes a different G node", () => {
  const data = graph(path("a b", 0, "ref"), path("a x y b", 10), path("a extra x y b", 20, "B"),
    path("a x z b", 10, "C"), path("b- y- x- a-", 40, "D"));
  const view = { start: 0, end: 4 };
  const labels = ["A#1", "B#1", "C#1", "D#1"];
  const { rows } = traceSequence(data, view, "ref#1#ctg", labels);
  const keys = rows.slice(1).map(row => {
    const map = projectProfile("AATT", row, view)!;
    return [...nativeCpGKeys(data, row.lane.label, row.lane.contig!, map)];
  });
  expect(keys).toEqual([
    [[14, "x+:3/y+:1"]], [[27, "x+:3/y+:1"]], [[14, "x+:3/z+:1"]], [[43, "x+:3/y+:1"]],
  ]);
});

it("uses oriented node offsets on clipped reverse profiles and preserves distinct CpGs in one node", () => {
  const map = { ...profile(101, 105, 103, 101), reverse: true };
  expect([...nativeCpGKeys(graph(path("multi", 100)), "A#1", "ctg", map)]).toEqual([
    [101, "multi−:5/multi−:6"], [103, "multi−:3/multi−:4"],
  ]);
  expect([...nativeCpGKeys(graph(path("multi-", 100)), "A#1", "ctg", profile(102, 106, 102, 104))]).toEqual([
    [102, "multi−:3/multi−:4"], [104, "multi−:5/multi−:6"],
  ]);
});

it("keeps coordinate zero and rejects non-native, out-of-range or non-CG positions", () => {
  const map = profile(0, 5, 0, 1, 4, -1, 0.5);
  map.sites.push({ kind: "shared", c: 2 }, { kind: "gain", c: 2 }, { kind: "loss" }, { kind: "native" });
  const data = graph(path("c g pair a"));
  expect([...nativeCpGKeys(data, "A#1", "ctg", map)]).toEqual([[0, "c+:1/g+:1"]]);
  expect(nativeCpGKeys(data, "A#2", "ctg", map).size).toBe(0);
  expect(nativeCpGKeys(data, "A#1", "other", map).size).toBe(0);
});

it("suppresses either repeated node across fragments without suppressing unrelated pairs", () => {
  const map = profile(0, 4, 0, 2);
  for (const data of [
    graph(path("c g pair c-")),
    graph(path("c g pair"), path("g", 50)),
    graph(path("c g pair"), { ...path("c"), contig: "other", interval: undefined }),
  ]) {
    expect([...nativeCpGKeys(data, "A#1", "ctg", map)]).toEqual([[2, "pair+:1/pair+:2"]]);
  }
});

it("fails closed on ambiguous fragments, incomplete bounds and unknown step lengths", () => {
  const map = profile(0, 3, 0);
  const valid = path("pair a");
  for (const data of [
    graph(valid, path("b", 2)), graph(path("pair")), graph({ ...valid, length: 3 }),
    graph({ ...valid, interval: { start: -1, end: 3 } }),
    graph({ ...valid, interval: { start: 0, end: 5 }, length: 5 }),
    { ...graph(valid), nodes: { pair: "CG" } },
  ]) {
    expect(nativeCpGKeys(data, "A#1", "ctg", map).size).toBe(0);
  }
  const extended = { ...graph(valid), nodes: { pair: "CG" }, beyond: { nodes: { a: "AA" } } };
  expect(nativeCpGKeys(extended, "A#1", "ctg", map).get(0)).toBe("pair+:1/pair+:2");
});
