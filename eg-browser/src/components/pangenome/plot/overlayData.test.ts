import { expect, it } from "vitest";
import type { NativeProfile } from "./nativeProfile";
import { closestMark, overlayData, projectInterval, projectTranscript } from "./overlayData";
import type { ProfileMap } from "./profileProjection";

// 3 aligned bases, 4 inserted, 3 aligned, 2 deleted, 4 aligned.
const map: ProfileMap = {
  range: { start: 100, end: 114 }, reverse: false,
  ribbons: [
    { start: 0, end: 3, left: 0, right: 3 },
    { start: 3, end: 6, left: 7, right: 10 },
    { start: 8, end: 12, left: 10, right: 14 },
  ], sites: [],
};

it("clips projected exons on the native axis and leaves deletions empty", () => {
  expect(projectInterval(map, { start: 98, end: 111 })).toEqual([
    { start: 0, end: 3 }, { start: 3, end: 6 }, { start: 8, end: 9 },
  ]);
  expect(projectInterval(map, { start: 103, end: 107 })).toEqual([]);
  expect(projectInterval(map, { start: 114, end: 122 })).toEqual([]);
  const gene = { name: "G", id: "t1", start: 98, end: 104, strand: "+" as const, exons: [{ start: 100, end: 101 }] };
  expect(projectTranscript({ ...map, reverse: true }, [gene])).toMatchObject({
    reverse: true, body: [{ start: 8, end: 12 }], exons: [{ start: 11, end: 12 }],
  });
  expect(projectTranscript(map, [{ ...gene, start: 103, end: 107 }])).toBeUndefined();
});

it.each([false, true])("keeps native-only CpGs off the reference, including junctions (reverse %s)", reverse => {
  const native = (offset: number) => reverse ? 112 - offset : 100 + offset;
  const result = overlayData({ ...map, reverse, sites: [3, 5, 9].map(p => ({ c: native(p), kind: "native" })) });
  expect(result.nativeOnly).toBe(3);
  expect(result.pins).toEqual([{ boundary: 3, length: 4, count: 2 }]);
  expect(result.marks).toEqual([]);
  expect(overlayData({ ...map, reverse, sites: [{ c: native(6), kind: "native" }] }).pins).toEqual([]);
});

it("reports native-only sites without a pin for unaligned replacements", () => {
  const result = overlayData({ ...map, sites: [{ c: 104, kind: "native" }],
    ribbons: [map.ribbons[0], { ...map.ribbons[1], start: 4, end: 7 }] });
  expect(result.nativeOnly).toBe(1);
  expect(result.pins).toEqual([]);
});

it("distinguishes a measured zero, missing signal, loss and the nearest site", () => {
  const profile: NativeProfile = {
    ont: { records: [{ c: 101, value: 0 }], url: "", status: "ok" },
    genes: { records: [], url: "", status: "unavailable" },
  };
  const { marks, measured } = overlayData({ ...map, sites: [
    { ref: 111, kind: "loss" }, { ref: 101, c: 101, kind: "gain", site: 205 }, { ref: 104, c: 108, kind: "shared" },
  ] }, profile);
  expect(measured).toBe(1);
  expect(closestMark(marks, 102, 1)).toMatchObject({ site: 205, score: 0 });
  expect(closestMark(marks, 104, 0)).toMatchObject({ kind: "shared", score: undefined });
  expect(closestMark(marks, 112, 1)).toMatchObject({ kind: "loss", score: undefined });
  expect(closestMark(marks, 102, .2)).toBeUndefined();
  expect(closestMark([], 0, 10)).toBeUndefined();
});
