import { expect, it } from "vitest";
import { customSignal } from "./customSignal";
import { intervalSources, intervalTSV, prepareIntervals, type IntervalCache } from "./intervalData";
import { signalSources } from "./signalData";
import type { Eligible } from "./useNativeProfiles";

const view = { start: 100, end: 107 };
const entry = (phase: number): Eligible => {
  const range = { start: 500, end: 507 };
  return {
    donor: { id: "id" + phase, label: "HG00438#" + phase, position: "CM01.1:501-507", contig: "CM01.1", ...range },
    map: { range, reverse: false, sites: [], ribbons: [
      { start: 0, end: 2, left: 0, right: 2 }, { start: 3, end: 7, left: 3, right: 7 },
    ] },
  };
};
const paths = ["HG00438#1", "HG00438#2"];
const form = new FormData();
form.set("name", "=private-test");
form.set(paths[0], new File(["demo"], "private-path.BED"));
form.set(paths[1], "https://data.example.org/test.bigBed?token=secret");
const track = customSignal(form, paths, [], 1, "auto");

it("binds mixed formats to their own path and separates numerical and annotation tracks", () => {
  const scores = customSignal(form, paths, [], 2);
  const sources = intervalSources([entry(2), undefined, entry(1)], [track, scores]);
  expect(sources.map(s => [s.key, s.kind])).toEqual([
    ["HG00438#2/custom-1", "bigbed"], ["HG00438#1/custom-1", "bed"],
  ]);
  expect(signalSources([entry(1)], [], [track, scores]).map(s => s.key)).toEqual(["HG00438#1/custom-2"]);
  expect(intervalSources([entry(3)], [track])).toHaveLength(0);
});

it("supports explicit types for extensionless links and rejects compressed BED", () => {
  const data = new FormData();
  data.set(paths[1], "https://example.org/track?id=2");
  expect(() => customSignal(data, paths, [], 1, "auto")).toThrow(/format menu/);
  const manual = customSignal(data, paths, [], 1, "bigbed");
  expect(intervalSources([entry(1), entry(2)], [manual]).map(s => s.kind)).toEqual(["bigbed"]);
  data.set(paths[0], "https://example.org/file.bed.gz");
  expect(() => customSignal(data, paths, [], 2, "bed")).toThrow(/plain BED/);
});

it("keeps original bounds, splits reference mappings, and includes native-only features once on both axes", () => {
  const sources = intervalSources([entry(1), entry(2)], [track]);
  const files: IntervalCache = {
    [sources[0].key]: { status: "ok", records: [
      { start: 498, end: 505, name: "+name\twith\nlines", score: 0, strand: "-" },
      { start: 502, end: 503, name: "Insertion" },
    ] },
    [sources[1].key]: { status: "ok", records: [] },
  };
  const render = (native: boolean) => prepareIntervals(sources, files, view, native);
  const output = (native: boolean) => intervalTSV(render(native), "GRCh38#0#chr6", view, "hash").join("");
  expect(render(false)[0].features).toHaveLength(1);
  expect(render(true)[0].features).toHaveLength(2);
  const text = output(false);
  expect(text).toEqual(output(true));
  expect(text).not.toMatch(/secret|https|private-path/);
  const lines = text.trimEnd().split("\n").map(line => line.split("\t"));
  expect(lines.map(row => row.length)).toEqual([17, 17, 17, 17]);
  expect(lines[1].slice(8)).toEqual(["'=private-test", "BED", "'+name with lines", "499", "505", "-", "0", "101-102,104-105", "mapped"]);
  expect(lines[2].slice(10)).toEqual(["Insertion", "503", "503", "", "", "", "native only"]);
  expect(lines[3][16]).toBe("no data");
  expect(() => intervalTSV(prepareIntervals(sources, {}, view, false), "ref", view, "hash")).toThrow(/loading/);
});
