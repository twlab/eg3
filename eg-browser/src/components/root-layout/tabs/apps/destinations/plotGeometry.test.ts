import { scaleLinear } from "d3";
import { describe, expect, it, vi } from "vitest";
import { boxSummary, constrain, linePath, plotExtent, summarizeBins, zoomAxis } from "./plotGeometry";
import { hoverLabel, type Chart } from "./plotLabels";

vi.mock("wuepgg3-track", () => ({ COLORS: ["blue"] }));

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
      { name: "b", values: [1, null, null] },
      { name: "c", values: [null] },
    ]);
    expect(bins[0]?.median).toBe(0.5);
    expect(bins[1]).toMatchObject({ count: 1, low: 4, high: 4, median: 4 });
    expect(bins[2]).toBeNull();
  });
});

describe("Uncovered gene bins", () => {
  const scale = scaleLinear();
  const rows = [{ name: "Region A", values: [null, 0, null, 6, 7], coveredBases: [0, 12, 0, 10, 8] }];

  it("keeps gaps out of the signal domain, including when every bin is missing", () => {
    const y = (values: (number | null)[]) => plotExtent({
      kind: "line", color: "blue", rows: [{ name: "A", values }],
    }).y;
    expect(y([4, null, 5])).toEqual(y([4, 5]));
    expect(y([4, 0, 5])[0]).toBeLessThan(0);
    expect(y([null, null])).toEqual([0, 1]);
  });

  it("breaks lines at gaps and draws isolated measurements as dots", () => {
    expect(linePath([1, 2, null, 5, 6], scale, scale)).toBe("M1,1L2,2M4,5L5,6");
    expect(linePath(rows[0].values, scale, scale)).toMatch(/^M3,0A[^M]+M4,6L5,7$/);
    expect(linePath([null], scale, scale)).toBe("");
  });

  it("distinguishes no coverage, a measured zero and space beyond a row in tooltips", () => {
    for (const kind of ["heatmap", "line", "box"] as const) {
      const chart: Chart = {
        data: { kind, rows, color: "blue" }, boxes: summarizeBins(rows),
        x: scale, y: scale, hidden: new Set(), selected: new Set(),
      };
      expect(hoverLabel(chart, [1, 0])).toContain("No coverage");
      expect(hoverLabel(chart, [2, 0])).toContain(kind === "box" ? "Median  0" : "Bin 2 · 0");
      if (kind !== "box") expect(hoverLabel(chart, [2, 0])).toContain("12 bp");
      expect(hoverLabel(chart, [6, 0])).toBe("");
    }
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
