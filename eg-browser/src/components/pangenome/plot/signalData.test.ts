import { expect, it } from "vitest";
import type { Eligible } from "./useNativeProfiles";
import { donorPosition, prepareSignals, signalAt, signalSources, signalTSV, type SignalCache } from "./signalData";

const view = { start: 100, end: 107 };
function donor(phase: number): Eligible {
  const range = { start: 500, end: 507 };
  return {
    donor: { id: "id" + phase, label: "HG00438#" + phase, position: "CM01.1:501-507", contig: "CM01.1", ...range },
    map: { range, reverse: phase === 2, sites: [], ribbons: [
      { start: 0, end: 2, left: 0, right: 2 }, { start: 3, end: 7, left: 3, right: 7 },
    ] },
  };
}

it("reads only requested layers and eligible paths, one file per RNA strand", () => {
  expect(signalSources([donor(1)], [])).toEqual([]);
  expect(signalSources([undefined, donor(2)], ["rna", "pacbio"]).map(s => s.key)).toEqual([
    "HG00438#2/plus", "HG00438#2/minus", "HG00438#2/pacbio",
  ]);
});

const sources = signalSources([donor(1), donor(2)], ["ont", "rna"]);
const file = (value: number) => ({ status: "ok" as const, url: "data.bw", records: [{ start: 501, end: 505, value }] });
const cache: SignalCache = {
  "HG00438#1/ont": file(0), "HG00438#2/ont": file(14.2),
  "HG00438#1/plus": { status: "ok", records: [], url: "plus.bw" },
  "HG00438#1/minus": file(-2.39), "HG00438#2/plus": { status: "error", url: "", records: [] },
  "HG00438#2/minus": { status: "unavailable", url: "", records: [] },
};

it("shares vertical scales across donors, and distinguishes a gap from zero at the cursor", () => {
  const { maxima, rows } = prepareSignals(sources, cache, view, false);
  expect(maxima).toMatchObject({ ont: 15, rna: 2.4 });
  expect(signalAt(rows[0].intervals, 101)).toBe(0);
  expect(signalAt(rows[0].intervals, 102)).toBeUndefined();
  expect(signalAt(rows[0].intervals, 103)).toBe(0);
  expect(signalAt(rows[0].intervals, 105)).toBeUndefined();
  for (const [i, expected] of [[1, [500, 501, undefined, 503, 504, 505, 506]],
    [2, [506, 505, undefined, 503, 502, 501, 500]]] as const) {
    expect(expected.map((_, j) => donorPosition(donor(i).map, j))).toEqual(expected);
  }
});

it("exports the same unbinned native intervals and missing states on both axes", () => {
  const exportText = (native: boolean) => signalTSV(prepareSignals(sources, cache, view, native), "GRCh38#0#chr6", view, "hash").join("");
  const text = exportText(false);
  expect(exportText(true)).toBe(text);
  const rows = text.trimEnd().split("\n").map(row => row.split("\t"));
  expect(rows).toHaveLength(7);
  expect(rows[1].slice(0, 8)).toEqual(["hash", "GRCh38#0#chr6", "101", "107", "HG00438#1", "id1", "CM01.1", "+"]);
  expect(rows[3].slice(9)).toEqual(["-", "502", "505", "-2.39", "measured", "data.bw"]);
  expect(rows.slice(1).map(row => row[13])).toEqual(["measured", "no data", "measured", "measured", "error", "unavailable"]);
  expect(() => signalTSV(prepareSignals(sources, {}, view, false), "ref", view, "hash")).toThrow(/loading/);
});
