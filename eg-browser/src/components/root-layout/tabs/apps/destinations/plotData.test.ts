import { expect, it } from "vitest";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import Feature, { NumericalFeature } from "wuepgg3-track/src/models/Feature";
import { genePlotRows, scatterPlotPoints } from "./plotData";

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
