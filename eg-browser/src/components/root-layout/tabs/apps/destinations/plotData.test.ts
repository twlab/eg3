import { expect, it } from "vitest";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import Feature, { NumericalFeature } from "wuepgg3-track/src/models/Feature";
import {
  genePlotBins, genePlotRows, PlotSignalError, scatterFromMeans, scatterMeans, scatterPlotPoints,
  weightedGenePlotRows, weightedScatterMeans,
} from "./plotData";

const interval = (start: number, end: number) => new ChromosomeInterval("chr1", start, end);
const signal = (value: number, start = 10, end = 11) =>
  new NumericalFeature("", interval(start, end)).withValue(value);
const forward = new Feature("forward", interval(10, 23), "+");
const reverse = new Feature("reverse", interval(10, 23), "-");

it("keeps a constant signal flat across bins regardless of how the file splits its records", () => {
  const region = new Feature("flat", interval(0, 160), "+");
  const whole = [signal(5, 0, 160)];
  const split = [signal(5, 0, 80), signal(5, 80, 160)];
  const expected = [{ name: "flat", values: [5, 5], coveredBases: [80, 80] }];
  expect(weightedGenePlotRows([region], [whole], 2)).toEqual(expected);
  expect(weightedGenePlotRows([region], [split], 2)).toEqual(expected);
  expect(genePlotRows([region], [whole], 2)[0].values).toEqual([0, 10]);
});

it("leaves unstranded windows in genomic order", () => {
  const window = new Feature("unstranded", interval(10, 23), ".");
  expect(weightedGenePlotRows([window], [[signal(6)]], 3)).toEqual([
    { name: "unstranded", values: [6, null, null], coveredBases: [1, 0, 0] },
  ]);
});

it("clips at both edges, splits records across bins, and reverses coverage with the values", () => {
  // [10,14) has four 2s, [14,18) has a 2 and three -2s, [18,23) has two 3s.
  const records = [signal(3, 21, 25), signal(-2, 15, 18), signal(2, 5, 15)];
  const untouched = [...records];
  expect(weightedGenePlotRows([forward, reverse], [records, records], 3)).toEqual([
    { name: "forward", values: [2, -1, 3], coveredBases: [4, 4, 2] },
    { name: "reverse", values: [3, -1, 2], coveredBases: [2, 4, 4] },
  ]);
  expect(records).toEqual(untouched);
  expect(weightedScatterMeans([forward], [records], [[]])).toEqual([
    { x: 1, y: null, xBases: 10, yBases: 0 },
  ]);
});

it("separates empty bins and regions from covered bases with a measured zero", () => {
  const outside = [signal(4, 1, 10), signal(5, 23, 24)];
  expect(weightedGenePlotRows([forward], [outside], 3)).toEqual([]);
  expect(weightedGenePlotRows([forward, reverse], [outside, [signal(0, 14, 15)]], 3)).toEqual([
    { name: "forward", values: [null, null, null], coveredBases: [0, 0, 0] },
    { name: "reverse", values: [null, 0, null], coveredBases: [0, 1, 0] },
  ]);
});

it("averages each axis over its own covered bases and only plots complete pairs", () => {
  const long = new Feature("long", interval(0, 100), "+");
  const x = [signal(10, 0, 10), signal(0, 10, 100)];
  const split = [signal(10, 0, 10), signal(0, 10, 60), signal(0, 60, 100)];
  const y = [signal(-6, 20, 25), signal(6, 90, 95)];
  const means = weightedScatterMeans([long, long, long], [x, split, []], [y, [], y]);
  expect(means).toEqual([
    { x: 1, y: 0, xBases: 100, yBases: 10 },
    { x: 1, y: null, xBases: 100, yBases: 0 },
    { x: null, y: 0, xBases: 0, yBases: 10 },
  ]);
  expect(scatterFromMeans([{ name: "long" }], means).points).toEqual([{ name: "long", x: 1, y: 0, xBases: 100, yBases: 10 }]);
  expect(scatterMeans([long], [x], [y])[0].x).toBe(5);
});

it("ignores neighbors but rejects overlapping scores in the queried region, even for unsorted input", () => {
  const neighbors = [signal(2, 2, 10), signal(3, 1, 11)];
  expect(weightedGenePlotRows([forward], [neighbors], 3)[0].values).toEqual([3, null, null]);
  const overlap = [signal(0, 19, 23), signal(3, 10, 20)];
  expect(() => weightedGenePlotRows([forward], [overlap], 3)).toThrow(/overlapping.*forward/i);
  expect(() => weightedScatterMeans([forward], [[]], [overlap])).toThrow(PlotSignalError);
});

it("rejects malformed intervals, missing scores and non-finite results", () => {
  for (const record of [
    signal(1, 17, 17), signal(1, 10, 11.5), signal(1, NaN, 15), signal(NaN), signal(Infinity),
    signal(Number.MAX_VALUE, 10, 23), new NumericalFeature("", interval(10, 11)),
    new NumericalFeature("", new ChromosomeInterval("chr2", 10, 15)).withValue(5),
  ]) {
    expect(() => weightedGenePlotRows([forward], [[record]], 3)).toThrow(PlotSignalError);
  }
});

it("handles sparse long regions and a single covered base without allocating a per-base array", () => {
  const region = new Feature("sparse", interval(0, 3_000_000_000), "-");
  const row = weightedGenePlotRows([region], [[signal(9, 2_999_999_999, 3_000_000_000)]], 50)[0];
  expect(row.values).toEqual([9, ...Array(49).fill(null)]);
  expect(row.coveredBases).toEqual([1, ...Array(49).fill(0)]);
});

it("keeps Gene Plot record-end binning, length weighting, partial last bins and strand order", () => {
  const values = [signal(2, 10, 14), signal(-4, 12, 15), signal(5, 20, 23)];
  expect(genePlotRows([forward, reverse], [values, values], 3)).toEqual([
    { name: "forward", values: [2, -3, 3] },
    { name: "reverse", values: [3, -3, 2] },
  ]);
});

it("uses one-base bins for very short intervals without changing rounded widths in longer rows", () => {
  const short = new Feature("short", interval(10, 12), "+");
  const long = new Feature("long", interval(10, 189), "+");
  const rows = genePlotRows([short, long], [[signal(4)], [signal(4)]], 50);
  expect(rows[0].values).toEqual([4, 0]);
  expect(rows[1].values).toHaveLength(45);
  expect(rows[1].values[0]).toBe(1);
});

it("distinguishes a missing signal from zero and retains empty regions in a valid Gene Plot", () => {
  expect(genePlotRows([forward, reverse], [[], [signal(NaN)]], 3)).toEqual([]);
  expect(genePlotRows([forward, reverse], [[], [signal(0)]], 3)).toEqual([
    { name: "forward", values: [0, 0, 0] },
    { name: "reverse", values: [0, 0, 0] },
  ]);
});

it("pairs unweighted record means by region before calculating Pearson correlation", () => {
  const result = scatterPlotPoints(
    [forward, forward, reverse, reverse],
    [[signal(0), signal(2, 11, 21)], [], [signal(10)], [signal(4)]],
    [[signal(2)], [signal(10)], [signal(NaN)], [signal(0)]],
  );
  expect(result.points).toEqual([
    { name: "forward", x: 1, y: 2 },
    { name: "reverse", x: 4, y: 0 },
  ]);
  expect(result.correlation).toBeCloseTo(-1);
});

it("keeps small differences on large baselines in the Pearson calculation", () => {
  const means = [-1, 0, 1].map(i => ({ x: 1_000_000 + i / 100, y: 2 - i }));
  const { correlation } = scatterFromMeans([forward, reverse, forward], means);
  expect(correlation).toBeCloseTo(-1, 12);
  expect(correlation).toBeGreaterThanOrEqual(-1);
});

it("returns undefined Pearson correlation for absent, single or constant pairs", () => {
  expect(scatterPlotPoints([forward], [[]], [[signal(4)]])).toEqual({ points: [], correlation: NaN });
  expect(scatterPlotPoints([forward], [[signal(2)]], [[signal(4)]]).correlation).toBeNaN();
  const values = [[signal(2)], [signal(4)]];
  const constant = [[signal(3)], [signal(3)]];
  expect(scatterPlotPoints([forward, reverse], values, constant).correlation).toBeNaN();
  expect(scatterPlotPoints([forward, reverse], constant, values).correlation).toBeNaN();
});

it("maps a merged partial bin to the same genomic bounds on both strands", () => {
  // The final two bases at the half-step threshold join the preceding bin.
  const { lefts, rights, genomicIndex } = genePlotBins(10, 24, 4, false);
  expect(lefts).toEqual([10, 14, 18]);
  expect(rights).toEqual([14, 18, 24]);
  expect([0, 1, 2].map(genomicIndex)).toEqual([2, 1, 0]);
  const features = ["+", "-"].map(strand => new Feature(strand, interval(10, 24), strand));
  const rows = genePlotRows(features, features.map(() => [signal(-3, 21, 24)]), 4);
  expect(rows.map(row => row.values)).toEqual([[0, 0, -1.5], [-1.5, 0, 0]]);
});

it("keeps one-sided means and reproduces the same complete pairs from a JSON round trip", () => {
  const features = [forward, reverse, forward, reverse, forward];
  const xs = [[signal(-1), signal(3)], [], [signal(0)], [signal(11)], [signal(Infinity)]];
  const ys = [[signal(4)], [signal(-3)], [signal(0)], [signal(NaN)], []];
  const means = scatterMeans(features, xs, ys);
  expect(means).toEqual([
    { x: 1, y: 4 },
    { x: null, y: -3 },
    { x: 0, y: 0 },
    { x: 11, y: null },
    { x: null, y: null },
  ]);
  const restored = scatterFromMeans(features, JSON.parse(JSON.stringify(means)));
  expect(restored.points).toEqual([{ name: "forward", x: 1, y: 4 }, { name: "forward", x: 0, y: 0 }]);
  expect(restored.correlation).toBeCloseTo(1);
  expect(restored).toEqual(scatterPlotPoints(features, xs, ys));
});
