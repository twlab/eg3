import { expect, it, vi } from "vitest";
import { clusterBands, heatLabel, heatPanels, heatRange, heatTitle } from "./plotHeat";
import type { PlotAnalysis } from "./plotAnalysis";

vi.mock("wuepgg3-track", () => ({ COLORS: ["blue"] }));

const heat: PlotAnalysis = {
  format: "eg3-plot", version: 2, method: "covered-bases", genome: "example",
  browserVersion: "test", kind: "heatmap", setName: "Three", dataPoints: 50,
  flanking: { type: 0, upstream: 0, downstream: 0 },
  regions: ["A", "B", "C"].map((name, start) => ({
    name, start, end: start + 1, chr: "chr1", chromosomeLength: 20, strand: "+",
  })),
  tracks: ["Alpha", "Beta"].map(label => ({ type: "bigwig", label, color: "red" })),
  values: [[1], [3], [2]], coveredBases: [[1], [1], [1]],
  comparisons: [{ values: [[null], [-1], [0]], coveredBases: [[0], [1], [1]] }],
  layout: { order: "cluster", k: 2, indices: [1, 2, 0], groups: [2, 1, 2] },
  color: "red", selected: [], hidden: [], page: 0,
};

it("maps top-first rows onto upward SVG axes and aligns hover with both signals", () => {
  const panels = heatPanels(heat, heat.layout);
  expect(panels.map(panel => panel.rows.map(row => row.name))).toEqual([["A", "C", "B"], ["A", "C", "B"]]);
  expect(clusterBands(panels[0].rows)).toEqual([{ group: 2, start: 0, end: 2 }, { group: 1, start: 2, end: 3 }]);
  expect(heatRange(panels)).toEqual({ domain: [-1, 3], missing: true });
  expect(heatLabel(panels, 2, 1)).toMatch(/B · Bin 1 · C1\nAlpha +3 · 1 bp\nBeta +[−-]1 · 1 bp/);
  expect(heatLabel(panels, 0, 1)).toContain("No coverage");
  expect(heatLabel(panels, 1, 1)).toContain("Beta  0 · 1 bp");
  expect(heatPanels(heat)[0].rows.map(row => row.name)).toEqual(["A", "B", "C"]);
});

it("keeps replicate suffixes readable in narrow heatmaps", () => {
  expect(heatTitle("Control 1", 7)).toEqual(["Control", "1"]);
  expect(heatTitle("A long signal track name replicate 2", 12)).toEqual(["A long signa", "…replicate 2"]);
});
