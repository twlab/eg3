import { afterEach, expect, it, vi } from "vitest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import type { JsonPath } from "../gbz/subgraph";
import { countWalks } from "./walkData";
import { cell, matrixTable, pendingRows, readRows, walkMatrix, type MatrixRow } from "./walkMatrix";
import * as reader from "./nativeProfile";

const catalog = {
  hprc: [{ name: "HG001", assemblies: ["first", "second"] }, { name: "NA002", assemblies: ["third", "fourth"] }],
  isDirectoryId: () => true,
} as unknown as SiteCatalog;
const nodes: Record<string, string> = {
  "1": "AC", "2": "C", "3": "GT", "4": "GT", "5": "G", "6": "GTC",
  "7": "CG", "8": "CG", "9": "CG".repeat(257),
};
function fragment(name: string, phase: number, steps: string): JsonPath {
  const path = steps.split(" ").map(s => ({ id: s[0], is_reverse: s.endsWith("-") }));
  const length = path.reduce((sum, s) => sum + nodes[s.id].length, 0);
  const start = name === "GRCh38" ? 0 : 100;
  return {
    name, sample: name, haplotype: phase, is_reference: !start, path, length,
    interval: { start, end: start + length }, contig: start ? "CM12345.1" : "chr6",
  };
}
const ref = fragment("GRCh38", 0, "1 2 3 5");
const graph = (...paths: JsonPath[]) => countWalks({ nodes, edges: {}, paths: [ref, ...paths] },
  { contig: "chr6", start: 2, end: 5 });
const result = graph(fragment("HG001", 1, "6 1 2 3 5"), fragment("HG001", 2, "5- 3- 2- 1- 6"),
  fragment("NA002", 1, "1 2 4 5"), fragment("NA002", 2, "1 5"));
const matrix = walkMatrix(result, catalog);
const same = matrix.groups!.find(g => g.reference)!;
const different = matrix.groups!.find(g => !g.reference && g.length)!;
const empty = matrix.groups!.find(g => !g.length)!;
const [plus, minus] = same.rows;
const data = { url: "track", status: "ok" as const, values: new Map([[105, 0]]) };

afterEach(() => vi.restoreAllMocks());

it("aligns only both oriented bases across a node boundary, ignoring CGs on the flanks", () => {
  expect(matrix.columns).toEqual(["2+:1/3+:1", "2+:1/4+:1"]);
  expect(same.offsets.get(matrix.columns![0])).toBe(0);
  expect(different.offsets.has(matrix.columns![0])).toBe(false);
  expect(empty.offsets.size).toBe(0);
  expect(plus.candidate).toMatchObject({ id: "first", start: 105, end: 108 });
  expect(minus.candidate).toMatchObject({ id: "second", start: 101, end: 104 });
  expect(cell(minus, 0).c).toBe(102);
  expect(cell(plus, 0, data)).toEqual({ c: 105, status: "measured", value: 0 });
  expect(cell(minus, 0, data).status).toBe("missing");
  expect(cell(plus, undefined, data).status).toBe("absent");
  expect(cell(minus, 0).status).toBe("unloaded");
  expect(cell(minus, 0, { ...data, status: "error" }).status).toBe("error");
});

it("retains support but never reads directly connected, unplaced or unverified paths", () => {
  const bad = fragment("HG001", 1, "1 2 3 5");
  bad.interval!.end++;
  const unplaced = walkMatrix(graph(bad), catalog).groups![0].rows[0];
  expect(cell(unplaced, 0).status).toBe("unavailable");
  expect(walkMatrix(result).groups![0].rows[0].candidate).toBeUndefined();
  expect(pendingRows(matrix.groups!, ["NA002#1"], new Map([[plus.label, data]]))).toEqual([different.rows[0], minus]);
});

it("declines repeated, cyclic and excessive site axes", () => {
  expect(walkMatrix(graph(fragment("HG001", 1, "1 7 7 5"))).error).toMatch(/more than once/);
  expect(walkMatrix(graph(fragment("HG001", 1, "1 7 8 5"), fragment("HG001", 2, "1 8 7 5"))).error)
    .toMatch(/conflicting/);
  expect(walkMatrix(graph(fragment("HG001", 1, "1 9 5"))).error).toMatch(/256/);
});

it("exports all statuses with explicit graph pairs and one-based native coordinates", () => {
  const tsv = matrixTable(result, "abc", matrix.groups!, matrix.columns!, new Map([[plus.label, data]]));
  expect(tsv.trim().split("\n")).toHaveLength(9);
  expect(tsv).toContain("abc\tchr6\t3\t5\t\t1+\t5+\tW1");
  expect(tsv).toContain("2+:1/3+:1\t1\t106\tmeasured\t0\ttrack");
  expect(tsv).toContain("CM12345.1\t-\t1\t2+:1/3+:1\t1\t103\tunloaded");
  expect(tsv).toContain("2+:1/4+:1\t\t\tabsent\t\ttrack");
});

it("limits concurrent lookups, isolates failures and skips paths with no candidate", async () => {
  const controller = new AbortController();
  const save = vi.fn();
  const rows: MatrixRow[] = Array.from({ length: 9 }, (_, i) => ({ ...plus, label: String(i) }));
  let active = 0, peak = 0;
  const read = vi.spyOn(reader, "loadNativeOnt").mockImplementation(async () => {
    peak = Math.max(peak, ++active);
    await Promise.resolve();
    active--;
    return { status: "ok", url: "track", records: [{ c: 105, value: 0 }] };
  }).mockRejectedValueOnce(new Error("failed read"));
  await readRows([...rows, ...empty.rows], catalog, controller.signal, save);
  expect(peak).toBe(3);
  expect(read).toHaveBeenCalledTimes(9);
  expect(save).toHaveBeenCalledWith("0", expect.objectContaining({ status: "error" }));
  expect(save).toHaveBeenCalledWith("8", data);
});

it("stops scheduling new reads and ignores late results on cancellation", async () => {
  const controller = new AbortController();
  const save = vi.fn();
  const read = vi.spyOn(reader, "loadNativeOnt").mockImplementation((_candidate, _catalog, signal) =>
    new Promise(resolve => signal.addEventListener("abort", () => resolve({ status: "ok", url: "", records: [] }))));
  const job = readRows([plus, minus, plus, minus], catalog, controller.signal, save);
  await vi.waitFor(() => expect(read).toHaveBeenCalledTimes(3));
  controller.abort();
  await job;
  expect(read).toHaveBeenCalledTimes(3);
  expect(read.mock.calls.every(call => call[2].aborted)).toBe(true);
  expect(save).not.toHaveBeenCalled();
});

it("continues the same interleaved order across repeated previews", () => {
  const groups = [0, 1, 2, 3].map(n => ({
    ...same, rows: Array.from({ length: 12 }, (_, i) => ({ ...plus, label: n + "/" + i })),
  }));
  const all = pendingRows(groups, [], new Map());
  const attempted = new Map(all.slice(0, 12).map(r => [r.label, data]));
  expect(pendingRows(groups, [], attempted)).toEqual(all.slice(12));
  expect(all[12].label).toBe("3/0");
});
