import { describe, expect, it } from "vitest";
import { boxSummary, constrain, plotExtent, summarizeBins, zoomAxis } from "./plotGeometry";

describe("Gene Plot box statistics", () => {
  it("uses the original linear quartiles for odd and even sample sizes", () => {
    expect(boxSummary([4, 3, 1, 2])).toMatchObject({ q1: 1.5, median: 2.5, q3: 3.5 });
    expect(boxSummary([0, 1, 2, 3, 4])).toMatchObject({ q1: 0.75, median: 2, q3: 3.25 });
  });
  it("ends whiskers at observations within the fences and retains both tails", () => {
    expect(boxSummary([-10, 1, 2, 2, 3, 3, 4, 18])).toEqual({
      count: 8,
      low: 1,
      q1: 1.5,
      median: 2.5,
      q3: 3.5,
      high: 4,
      outliers: [-10, 18],
    });
    expect(boxSummary([-3, 0, 0, 0, 2, 2, 2, 5])?.outliers).toEqual([]);
  });
  it("ignores absent bins and non-finite values without treating them as zeros", () => {
    const bins = summarizeBins([
      { name: "a", values: [0, 4, NaN] },
      { name: "b", values: [1] },
    ]);
    expect(bins[0]?.median).toBe(0.5);
    expect(bins[1]).toMatchObject({ count: 1, low: 4, high: 4, median: 4 });
    expect(bins[2]).toBeNull();
  });
});

it("keeps constant signals visible and uses the longest region for the bin axis", () => {
  const rows = [
    { name: "a", values: [0] },
    { name: "b", values: [0, 0, 0] },
  ];
  const view = plotExtent({ kind: "line", rows, color: "blue" });
  expect(view.x).toEqual([0.5, 3.5]);
  expect(view.y[0]).toBeLessThan(0);
  expect(view.y[1]).toBeGreaterThan(0);
  expect(plotExtent({ kind: "heatmap", rows, color: "blue" }).y).toEqual([-0.5, 1.5]);
});

it("bounds pan and zoom including a click with no drag", () => {
  expect(constrain([-3, 1], [0, 8])).toEqual([0, 4]);
  expect(constrain([7, 11], [0, 8])).toEqual([4, 8]);
  expect(zoomAxis([0, 8], 0.5, [0, 8])).toEqual([2, 6]);
  expect(zoomAxis([0, 8], 2, [0, 8])).toEqual([0, 8]);
  const [lo, hi] = constrain([3, 3], [0, 8]);
  expect(hi).toBeGreaterThan(lo);
});
