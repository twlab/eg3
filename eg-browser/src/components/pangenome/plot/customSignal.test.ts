import { expect, it } from "vitest";
import { activeSignals, customSignal, isCustomTrackUrl } from "./customSignal";
import { prepareSignals, signalSources, signalTSV } from "./signalData";
import type { Eligible } from "./useNativeProfiles";

const paths = ["HG00438#1", "HG00438#2"];
const url = "https://data.example.org/private.bw?token=secret";
const file = new File(["abc"], "private.bw");
const view = { start: 10, end: 13 };
const range = { start: 100, end: 103 };
function entry(label: string): Eligible {
  return {
    donor: { id: "assembly", label, contig: "CM01.1", position: "CM01.1:101-103", ...range },
    map: { range, reverse: false, sites: [], ribbons: [{ start: 0, end: 3, left: 0, right: 3 }] },
  };
}
const data = (name: string) => {
  const form = new FormData();
  form.set("name", name);
  form.set(paths[1], url);
  return form;
};

it("validates custom signal fields before adding a layer", () => {
  expect(isCustomTrackUrl(url)).toBe(true);
  for (const invalid of ["http://test.org/x", "https://a:b@test.org/x", "https://test.org/x#y", "blob:abc", "x.bw"]) {
    expect(isCustomTrackUrl(invalid)).toBe(false);
    const form = data("");
    form.set(paths[1], invalid);
    expect(() => customSignal(form, paths, [], 1)).toThrow(/HTTPS/);
  }
  expect(() => customSignal(new FormData(), paths, [], 2)).toThrow(/at least one/);
  const empty = new FormData();
  empty.set(paths[0], new File([], "test.bw"));
  expect(() => customSignal(empty, paths, [], 1)).toThrow(/empty/);
  const existing = customSignal(data("  A  B "), paths, [], 1);
  expect(existing.name).toEqual("A B");
  expect(() => customSignal(data("a b"), paths, [existing], 2)).toThrow(/different label/);
});

it("keeps assignments on the chosen path across reordering, hiding and same-name replacement", () => {
  const track = customSignal(data(""), paths, [], 1);
  expect(track.name).toBe("Signal 1");
  expect(activeSignals([track], [paths[0]])).toEqual([]);
  expect(activeSignals([{ ...track, visible: false }], paths)).toEqual([]);
  const entries = [entry(paths[1]), undefined, entry(paths[0])];
  const original = signalSources(entries, [], [track]);
  expect(original.map(s => [s.key, s.input])).toEqual([["HG00438#2/custom-1", url]]);
  const added = customSignal(data("Signal 1"), paths, [], 2);
  const next = signalSources(entries, [], [added]);
  expect(next[0].key).not.toBe(original[0].key);
  expect(prepareSignals(next, { [original[0].key]: { records: [], status: "ok", url } }, view, false)
    .rows[0].file).toBeUndefined();
});

it("shares a signed scale within a pair and omits filenames and URLs from both exports", () => {
  const form = data("=score\tA\n");
  form.set(paths[0], file);
  const track = customSignal(form, paths, [], 1);
  const second = customSignal(data("Coverage"), paths, [track], 2);
  const sources = signalSources(paths.map(entry), [], [track, second]);
  const fileData = (value: number) => ({
    status: "ok" as const, records: [{ ...range, value }], url,
  });
  for (const native of [false, true]) {
    const plot = prepareSignals(sources, {
      "HG00438#1/custom-1": fileData(8.5), "HG00438#2/custom-1": fileData(-5.25),
      "HG00438#2/custom-2": fileData(1200),
    }, view, native);
    expect(plot.maxima[track.id]).toBe(8.5);
    expect(plot.signed.has(track.id)).toBe(true);
    expect(plot.maxima[second.id]).toBe(1200);
    expect(plot.signed.has(second.id)).toBe(false);
    const text = signalTSV(plot, "GRCh38#0#chr6", view, "test").join("");
    expect(text).not.toMatch(/private|secret|https/);
    expect(text).toContain("BigWig · =score A\t\t101\t103\t-5.25\tmeasured\tCustom BigWig");
    expect(text.trim().split("\n").map(row => row.split("\t").length)).toEqual([15, 15, 15, 15]);
  }
});
