import { expect, it } from "vitest";
import type { ProfileMap } from "./profileProjection";
import { binSignal, nativeSignal, projectSignal } from "./signalProjection";

const view = { start: 100, end: 113 };
// An insertion at 103, deletion at [106,108), and unequal replacement at 110.
const map: ProfileMap = {
  range: { start: 500, end: 514 }, reverse: false, sites: [],
  ribbons: [
    { start: 0, end: 3, left: 0, right: 3 },
    { start: 3, end: 6, left: 5, right: 8 },
    { start: 8, end: 10, left: 8, right: 10 },
    { start: 11, end: 13, left: 12, right: 14 },
  ],
};
const interval = (start: number, end: number, value: number) => ({ start, end, value });

it("clips both ends and splits a single native interval across every ribbon", () => {
  const records = [interval(495, 519, 8)];
  expect(nativeSignal(records, map)).toEqual([interval(0, 14, 8)]);
  expect(projectSignal(records, map, view)).toEqual([
    interval(100, 103, 8), interval(103, 106, 8), interval(108, 110, 8), interval(111, 113, 8),
  ]);
});

it("keeps native-only scores off the reference and handles records touching boundaries", () => {
  const records = [
    interval(499, 500, 3), interval(503, 505, 5), interval(505, 506, 0),
    interval(506, 507, -1), interval(510, 512, 9), interval(514, 520, 6),
  ];
  expect(nativeSignal(records, map)).toEqual([
    interval(3, 5, 5), interval(5, 6, 0), interval(6, 7, -1), interval(10, 12, 9),
  ]);
  expect(projectSignal(records, map, view)).toEqual([interval(103, 104, 0), interval(104, 105, -1)]);
  expect(projectSignal(records, { ...map, ribbons: [] }, view)).toEqual([]);
});

it("reverses traversal order for both axes without changing signed values or source order", () => {
  const reverse = { ...map, reverse: true };
  const records = [interval(490, 505, -3), interval(506, 510, 2), interval(512, 520, 0)];
  expect(nativeSignal(records, reverse)).toEqual([
    interval(0, 2, 0), interval(4, 8, 2), interval(9, 14, -3),
  ]);
  expect(projectSignal(records, reverse, view)).toEqual([
    interval(100, 102, 0), interval(103, 106, 2), interval(109, 110, -3), interval(111, 113, -3),
  ]);
  expect(records.map(r => r.value)).toEqual([-3, 2, 0]);
});

it("weights by measured bases only, retaining zeros and omitting empty bins", () => {
  const records = [interval(90, 102, -6), interval(102, 103, 0), interval(108, 109, 0), interval(112, 119, 8)];
  expect(binSignal(records, view, 3)).toEqual([
    { start: 100, end: 104, covered: 3, value: -4 },
    { start: 108, end: 113, covered: 2, value: 4 },
  ]);
  expect(binSignal(records, view, 50)).toEqual([
    { start: 100, end: 101, covered: 1, value: -6 },
    { start: 101, end: 102, covered: 1, value: -6 },
    { start: 102, end: 103, covered: 1, value: 0 },
    { start: 108, end: 109, covered: 1, value: 0 },
    { start: 112, end: 113, covered: 1, value: 8 },
  ]);
});

it("splits long records at integer bin edges and never counts indel gaps as coverage", () => {
  const records = projectSignal([interval(500, 514, 5)], map, view);
  expect(binSignal(records, view, 2.9)).toEqual([
    { start: 100, end: 106, covered: 6, value: 5 },
    { start: 106, end: 113, covered: 4, value: 5 },
  ]);
  expect(binSignal(records, view, 0)).toEqual([]);
  expect(binSignal([], view, 3)).toEqual([]);
});
