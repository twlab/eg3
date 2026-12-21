import { expect, it } from "vitest";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import Feature, { NumericalFeature } from "wuepgg3-track/src/models/Feature";
import { genePlotBins, genePlotRows, scatterFromMeans, scatterMeans, scatterPlotPoints } from "./plotData";

const interval = (start: number, end: number) => new ChromosomeInterval("chr1", start, end);
const signal = (value: number, start = 10, end = 11) =>
  new NumericalFeature("", interval(start, end)).withValue(value);
const forward = new Feature("forward", interval(10, 23), "+");
const reverse = new Feature("reverse", interval(10, 23), "-");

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
