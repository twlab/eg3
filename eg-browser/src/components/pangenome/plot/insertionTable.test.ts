import { afterEach, expect, it, vi } from "vitest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import { insertionCuts } from "./insertionCuts";
import { insertionTable, measureInsertion, type InsertionProfile } from "./insertionProfile";
import * as native from "./nativeProfile";
import { countWalks, nativeWalkSequence } from "./walkData";

const label = "HG001#2";
const catalog = {
  hprc: [{ name: "HG001", assemblies: ["first", "second"] }], isDirectoryId: () => true,
} as unknown as SiteCatalog;
// The reverse walk spells ACG[CCGCG]CT on the forward donor. Shifting
// by -2 exchanges the two outer CpGs while retaining the middle one.
const graph = {
  nodes: { a: "AG", x: "CGCGG", b: "CGT" }, edges: {},
  paths: [
    { sample: "GRCh38", haplotype: 0, name: "ref", contig: "chr1", is_reference: true,
      path: ["a", "b"].map(id => ({ id, is_reverse: false })), length: 5, interval: { start: 2000, end: 2005 } },
    { sample: "HG001", haplotype: 2, name: label, contig: "CM12345.1", is_reference: false,
      path: ["b", "x", "a"].map(id => ({ id, is_reverse: true })), length: 10, interval: { start: 100, end: 110 } },
  ],
};
const result = countWalks(graph, { contig: "chr1", start: 2002, end: 2002 });
const range = result.intervals.get(label)!;
const { dna, start, end } = nativeWalkSequence(graph, result, label);
const cuts = insertionCuts(dna, start, end);
const signal = new AbortController().signal;
const url = "https://example.org/ont.bw";

function rows(profile: InsertionProfile) {
  const [header, ...lines] = insertionTable(result, "abc", profile, -2).split("\n").filter(Boolean).map(s => s.split("\t"));
  return lines.map(line => Object.fromEntries(header.map((k, i) => [k, line[i]])));
}

afterEach(() => vi.restoreAllMocks());

it("reads both extended flanks once and exports native pairs, membership and means in forward donor order", async () => {
  const read = vi.spyOn(native, "loadNativeOnt").mockResolvedValue({ status: "ok", url,
    records: [{ c: 101, value: 0 }, { c: 102, value: 77 }, { c: 104, value: 10 }, { c: 106, value: 100 }] });
  const profile = await measureInsertion(cuts, range, label, catalog, signal);
  expect(read).toHaveBeenCalledTimes(1);
  expect(read.mock.calls[0][0]).toMatchObject({ id: "second", label, start: 101, end: 109, position: "CM12345.1:102-109" });
  expect(profile.values).toEqual(new Map([[-2, 0], [1, 10], [3, 100]]));
  const table = rows(profile);
  expect(table[0]).toMatchObject({
    insertion_after_1based: "2002", orientation: "-", assembly: "second", source: url,
    graph_start_1based: "104", graph_end_inclusive: "108", min_shift_bp: "-2", max_shift_bp: "1", shift_bp: "-2",
    selected_start_1based: "102", selected_end_inclusive: "106", graph_mean_percent: "55", selected_mean_percent: "5",
  });
  expect(table.map(r => [r.native_C_1based, r.native_G_1based, r.membership, r.in_graph_interval, r.in_selected_interval,
    r.status, r.ONT_5mC_percent])).toEqual([
    ["102", "103", "boundary-dependent", "false", "true", "measured", "0"],
    ["105", "106", "stable", "true", "true", "measured", "10"],
    ["107", "108", "boundary-dependent", "true", "false", "measured", "100"],
  ]);
});

it("leaves missing calls blank and withholds both means even if only the added flank is missing", async () => {
  vi.spyOn(native, "loadNativeOnt").mockResolvedValueOnce({ status: "ok", url, records: [] })
    .mockResolvedValueOnce({ status: "ok", url, records: [{ c: 104, value: 0 }, { c: 106, value: 10 }] });
  for (const expected of [["", "", ""], ["", "0", "10"]]) {
    const table = rows(await measureInsertion(cuts, range, label, catalog, signal));
    expect(table.map(r => r.ONT_5mC_percent)).toEqual(expected);
    expect(table[0].status).toBe("missing");
    for (const row of table) expect(row).toMatchObject({ graph_mean_percent: "", selected_mean_percent: "" });
  }
});

it("propagates cancellation even when the ONT reader returns late", async () => {
  const controller = new AbortController();
  const read = vi.spyOn(native, "loadNativeOnt").mockImplementation(async () => {
    controller.abort();
    return { status: "ok", url, records: [] };
  });
  await expect(measureInsertion(cuts, range, label, catalog, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(read.mock.calls[0][2].aborted).toBe(true);
});
