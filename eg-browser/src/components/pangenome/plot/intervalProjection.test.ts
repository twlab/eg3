import { expect, it } from "vitest";
import { layoutIntervals, projectIntervals, type DonorInterval } from "./intervalProjection";
import type { ProfileMap } from "./profileProjection";

const view = { start: 100, end: 113 };
// Two donor-only bases at reference 103, a deletion at [106,108)
// and two donor bases replacing reference [110,111).
const map: ProfileMap = {
  range: { start: 500, end: 514 }, reverse: false, sites: [],
  ribbons: [
    { start: 0, end: 3, left: 0, right: 3 },
    { start: 3, end: 6, left: 5, right: 8 },
    { start: 8, end: 10, left: 8, right: 10 },
    { start: 11, end: 13, left: 12, right: 14 },
  ],
};
const bed = (start: number, end: number, name = "."): DonorInterval => ({ start, end, name });
const span = (start: number, end: number) => ({ start, end });

it("keeps overlapping annotations independent, including their original extents and scores", () => {
  const a = { ...bed(480, 520, "long"), score: 0, strand: "+" as const };
  const b = bed(501, 507, "nested");
  const c = bed(506, 508, "overlap");
  const features = projectIntervals([a, b, c, c], map, view, false);
  expect(features.map(f => f.parts)).toEqual([
    [span(100, 103), span(103, 106), span(108, 110), span(111, 113)],
    [span(101, 103), span(103, 105)], [span(104, 106)], [span(104, 106)],
  ]);
  expect(features[0].record).toBe(a);
  expect(features[0].record).toMatchObject({ start: 480, end: 520, score: 0 });
  expect(features[0].strand).toBe("+");
  expect(features[1].strand).toBeUndefined();
});

it("keeps inserted and replaced features on the native axis and excludes touching intervals", () => {
  const records = [bed(495, 500), bed(503, 505), bed(510, 512), bed(514, 520)];
  expect(projectIntervals(records, map, view, false)).toEqual([]);
  expect(projectIntervals(records, map, view, true).map(f => f.parts)).toEqual([[span(3, 5)], [span(10, 12)]]);
  const missing = { ...map, ribbons: [] };
  expect(projectIntervals([bed(499, 515)], missing, view, false)).toEqual([]);
  expect(projectIntervals([bed(499, 515)], missing, view, true)[0].parts).toEqual([span(0, 14)]);
});

it("orients both axes and strand arrows without changing the donor strand or the original data", () => {
  const records: DonorInterval[] = [
    { ...bed(499, 505), strand: "+" }, { ...bed(506, 510), strand: "-" }, bed(512, 516),
  ];
  const reverse = { ...map, reverse: true };
  const projected = projectIntervals(records, reverse, view, false);
  const native = projectIntervals(records, reverse, view, true);
  expect(projected.map(f => f.parts)).toEqual([
    [span(109, 110), span(111, 113)], [span(103, 106)], [span(100, 102)],
  ]);
  expect(native.map(f => f.parts)).toEqual([[span(9, 14)], [span(4, 8)], [span(0, 2)]]);
  for (const features of [projected, native]) expect(features.map(f => f.strand)).toEqual(["-", "+", undefined]);
  expect(records.map(r => r.strand)).toEqual(["+", "-", undefined]);
});

it("packs whole features left to right with pixel gaps and counts hidden features once", () => {
  const features = projectIntervals([bed(513, 514), bed(501, 504), bed(500, 513), bed(505, 506)], map, view, false);
  const [right, nested, long, next] = features;
  expect(layoutIntervals(features, view, 39, 2)).toEqual({ rows: [[long], [nested, right]], hidden: 1 });
  expect(layoutIntervals(features, view, 39, 1)).toEqual({ rows: [[long]], hidden: 3 });
  expect(layoutIntervals(features, view, 39, 0)).toEqual({ rows: [], hidden: 4 });
  expect(layoutIntervals(features, view, 0, 2)).toEqual({ rows: [], hidden: 4 });
  expect(layoutIntervals([next, right], view, 4, 2).rows).toEqual([[next], [right]]);
  expect(layoutIntervals([next, right], view, 39, 2).rows).toEqual([[next, right]]);
  expect(features[0]).toBe(right);
});

it("caps fragments across all features even when each individual record is small", () => {
  const ribbons = Array.from({ length: 50 }, (_, i) => ({ left: 2 * i, right: 2 * i + 1, start: i, end: i + 1 }));
  const repeated = { ...map, ribbons, range: span(0, 100) };
  const records = Array.from({ length: 1000 }, () => bed(0, 100));
  expect(projectIntervals(records, repeated, span(0, 50), false)).toHaveLength(1000);
  records.push(bed(0, 1));
  expect(() => projectIntervals(records, repeated, span(0, 50), false)).toThrow(/Zoom in/);
  expect(projectIntervals(records, repeated, span(0, 50), true)).toHaveLength(1001);
});
