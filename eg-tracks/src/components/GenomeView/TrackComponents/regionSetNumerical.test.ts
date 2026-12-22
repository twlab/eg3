import { describe, expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import { FeatureAggregator } from "../../../models/FeatureAggregator";
import NavigationContext from "../../../models/NavigationContext";
import { NumericalAggregator } from "./commonComponents/numerical/NumericalAggregator";

vi.mock("../TrackManager", () => ({}));

const forward = new Feature("A", new ChromosomeInterval("chr1", 10, 14), "+");
const reverse = new Feature("B", new ChromosomeInterval("chr2", 10, 14), "-");
const repeated = new Feature("C", forward.locus, "-");
const context = new NavigationContext("regions", [forward, reverse, repeated]);
const view = new DisplayedRegionModel(context);

describe.each(["bigWig", "bedGraph"])("%s in Region Set View", (type) => {
  function record(start: number, end: number, value: number) {
    const signal = type === "bigWig" ? { score: value } : { 3: String(value) };
    return Object.freeze({ start, end, ...signal });
  }

  const first = { chr: "chr1", data: [record(8, 12, 1), record(12, 17, 2)] };
  const second = { chr: "chr2", data: [record(10, 12, 5), record(12, 14, 6)] };
  const cache = [{ dataCache: [first, second, first] }, { dataCache: [first] }];

  it("places each interval once in each occurrence, including reversed and clipped windows", () => {
    const aggregator = new NumericalAggregator();
    const [signal] = aggregator.xToValueMaker(cache, view, 12, { aggregateMethod: "SUM" });
    expect(signal).toEqual([1, 1, 2, 2, 6, 6, 5, 5, 2, 2, 1, 1]);
    const zoomed = new DisplayedRegionModel(context, 3, 10);
    const [visible] = aggregator.xToValueMaker(cache, zoomed, 7, {});
    expect(visible).toEqual([2, 6, 6, 5, 5, 2, 2]);
  });

  it("assigns fractional joins to one window, even when smoothing", () => {
    const data = [
      { chr: "chr1", data: [record(8, 17, 10)] },
      { chr: "chr2", data: [record(8, 17, 50)] },
    ];
    const aggregator = new NumericalAggregator();
    for (const smooth of [0, 3]) {
      const [signal] = aggregator.xToValueMaker(data, view, 7, { smooth });
      expect(signal).toEqual([10, 10, 50, 50, 50, 10, 10]);
    }
  });

  it("does not paint empty bins across boundaries in either sign", () => {
    const [positive, negative] = new NumericalAggregator().xToValueMaker([
      { chr: "chr1", data: [record(13, 14, 3)] },
      { chr: "chr2", data: [record(10, 11, -5)] },
    ], view, 12, {});
    expect(positive).toEqual([null, null, null, 3, null, null, null, null, 3, null, null, null]);
    expect(negative).toEqual([null, null, null, null, null, null, null, -5, null, null, null, null]);
  });

  it("keeps subpixel records in the same interval available to the aggregator", () => {
    const [signal] = new NumericalAggregator().xToValueMaker(cache, view, 3, {});
    expect(signal).toEqual([1.5, 5.5, 1.5]);
  });

  it("fills both sides of a join when a record covers adjacent windows", () => {
    const next = new Feature("next", new ChromosomeInterval("chr1", 14, 18), "+");
    const adjacent = new DisplayedRegionModel(new NavigationContext("pair", [forward, next]));
    const [signal] = new NumericalAggregator().xToValueMaker([
      { chr: "chr1", data: [record(8, 20, 3)] },
    ], adjacent, 5, { aggregateMethod: "SUM" });
    expect(signal).toEqual([3, 3, 3, 3, 3]);
  });
});

it("keeps an exact shared pixel edge at non-integer zoom on one chromosome", () => {
  const chr = new Feature("one", new ChromosomeInterval("chr1", 100, 200));
  const region = new DisplayedRegionModel(new NavigationContext("single", [chr]));
  const [signal] = new NumericalAggregator().xToValueMaker([
    { chr: "chr1", start: 100, end: 125, score: 1 },
    { chr: "chr1", start: 125, end: 200, score: 2 },
  ], region, 28, {});
  expect(signal).toEqual([...Array(7).fill(1), ...Array(21).fill(2)]);
});

it("keeps center markers inside their own window at its last pixel", () => {
  const point = new Feature("point", new ChromosomeInterval("chr1", 13, 14), "+", 1);
  const { xToFeaturesForward } = new FeatureAggregator().makeXMap([point], view, 3, true);
  expect(xToFeaturesForward).toEqual([[point], [], [point]]);
});
