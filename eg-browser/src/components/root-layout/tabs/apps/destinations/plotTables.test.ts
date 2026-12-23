import { csvParseRows, tsvParseRows } from "d3";
import { expect, it } from "vitest";
import type { PlotAnalysis } from "./plotAnalysis";
import { plotTables } from "./plotTables";

const common = {
  format: "eg3-plot" as const,
  version: 1 as const,
  browserVersion: "64.4.0",
  genome: "hg38",
  setName: "Peaks",
  flanking: { type: 0 as const, upstream: 0, downstream: 0 },
  color: "blue",
  selected: [],
  hidden: [],
  page: 0,
};
const track = { label: "Signal", type: "bigwig" as const, color: "blue" };
const first = { name: "Gene", chr: "chr1", start: 10, end: 12, strand: "+", chromosomeLength: 10000 };

it("exports every plotted bin in display order, including hidden lines and unequal final widths", () => {
  // A 179-base interval produces 45 bins when targeting 50 points.
  const analysis: PlotAnalysis = {
    ...common, kind: "line", dataPoints: 50, tracks: [track], hidden: [1],
    regions: [first, { ...first, strand: "-", end: 189 }],
    values: [[0, -1 / 3], Array.from({ length: 45 }, (_, i) => i + 1)],
  };
  const files = plotTables(analysis, "\t");
  expect(Object.keys(files)).toEqual(["values.tsv"]);
  const rows = tsvParseRows(files["values.tsv"]);
  expect(rows).toHaveLength(48);
  expect(rows[0]).toEqual([
    "genome", "region_set", "region_id", "region", "chr", "start", "end", "strand",
    "track", "bin", "bin_start", "bin_end", "value", "hidden",
  ]);
  expect(rows[1]).toEqual([
    "hg38", "Peaks", "1", "Gene", "chr1", "10", "12", "+", "Signal", "1", "10", "11", "0", "false",
  ]);
  expect(rows[2].slice(9)).toEqual(["2", "11", "12", "-0.3333333333333333", "false"]);
  expect(rows[3]).toEqual([
    "hg38", "Peaks", "2", "Gene", "chr1", "10", "189", "-", "Signal", "1", "186", "189", "1", "true",
  ]);
  expect(rows[47].slice(9)).toEqual(["45", "10", "14", "45", "true"]);
});

it("uses chart quartiles and whiskers, counts outliers and omits absent bins from counts", () => {
  const values = [-10, 1, 2, 2, 3, 3, 4, 18].map((v, i) => i === 0 ? [v, 0] : [v]);
  const files = plotTables({
    ...common, kind: "box", dataPoints: 50, tracks: [track], values,
    regions: values.map(row => ({ ...first, end: first.start + row.length })),
  }, ",");
  expect(Object.keys(files)).toEqual(["values.csv", "summary.csv"]);
  expect(csvParseRows(files["values.csv"])).toHaveLength(10);
  expect(csvParseRows(files["summary.csv"])).toEqual([
    ["bin", "count", "lower_whisker", "q1", "median", "q3", "upper_whisker", "outlier_count"],
    ["1", "8", "1", "1.5", "2.5", "3.5", "4", "2"],
    ["2", "1", "0", "0", "0", "0", "0", "0"],
  ]);
});

it("ties selection to plotted pairs while retaining unpaired regions and their available means", () => {
  const means = [{ x: null, y: 0 }, { x: -2, y: 4 }, { x: 1, y: null }, { x: 0, y: 0 }, { x: null, y: null }];
  const files = plotTables({
    ...common, kind: "scatter", size: 10, tracks: [track, { ...track, label: "Control" }],
    regions: means.map(() => first), means, selected: [1],
  }, "\t");
  expect(Object.keys(files)).toEqual(["values.tsv"]);
  const rows = tsvParseRows(files["values.tsv"]);
  expect(rows.map(row => row[2])).toEqual(["region_id", "1", "2", "3", "4", "5"]);
  expect(rows.map(row => row.slice(8))).toEqual([
    ["x_track", "y_track", "x", "y", "paired", "selected"],
    ["Signal", "Control", "", "0", "false", "false"],
    ["Signal", "Control", "-2", "4", "true", "false"],
    ["Signal", "Control", "1", "", "false", "false"],
    ["Signal", "Control", "0", "0", "true", "true"],
    ["Signal", "Control", "", "", "false", "false"],
  ]);
});

it("quotes special characters and protects formula-like labels without changing numbers or strands", () => {
  const label = '  =SUM("β",2)\npart\t2';
  const analysis: PlotAnalysis = {
    ...common, kind: "heatmap", dataPoints: 50, tracks: [{ ...track, label }],
    genome: "@assembly", setName: "＋1,\t2", regions: [{ ...first, name: "-1+2", chr: "+chr1" }],
    values: [[-1.234567891234567, 0]],
  };
  const csv = plotTables(analysis, ",")["values.csv"];
  const tsv = plotTables(analysis, "\t")["values.tsv"];
  expect(csvParseRows(csv)).toEqual(tsvParseRows(tsv));
  expect(csvParseRows(csv)[1]).toEqual([
    "'@assembly", "'＋1,\t2", "1", "'-1+2", "'+chr1", "10", "12", "+",
    "'" + label, "1", "10", "11", "-1.234567891234567", "false",
  ]);
  expect(analysis.tracks[0].label).toBe(label);
});

it("exports covered bases beside values, keeping zeros and blanks distinct", () => {
  const opts = { ...common, version: 2 as const, method: "covered-bases" as const };
  const box = plotTables({
    ...opts, kind: "box", dataPoints: 50, tracks: [track], regions: [first, first],
    values: [[null, 0], [null, 2.5]], coveredBases: [[0, 1], [0, 1]],
  }, "\t");
  expect(tsvParseRows(box["values.tsv"]).map(row => row.slice(-4))).toEqual([
    ["value", "hidden", "method", "covered_bp"],
    ["", "false", "covered-bases", "0"], ["0", "false", "covered-bases", "1"],
    ["", "false", "covered-bases", "0"], ["2.5", "false", "covered-bases", "1"],
  ]);
  const summary = tsvParseRows(box["summary.tsv"]);
  expect(summary).toHaveLength(3);
  expect(summary[1]).toEqual(["1", "0", "", "", "", "", "", "0"]);
  expect(summary[2].slice(0, 2)).toEqual(["2", "2"]);
  expect(summary[2][4]).toBe("1.25");
  const scatter = plotTables({
    ...opts, kind: "scatter", size: 8, tracks: [track, track], regions: [first, first],
    means: [{ x: 1, xBases: 1, y: 0, yBases: 2 }, { x: 0, xBases: 1, y: null, yBases: 0 }],
  }, ",");
  expect(csvParseRows(scatter["values.csv"]).map(row => row.slice(-5))).toEqual([
    ["paired", "selected", "method", "x_covered_bp", "y_covered_bp"],
    ["true", "false", "covered-bases", "1", "2"], ["false", "false", "covered-bases", "1", "0"],
  ]);
});

it("keeps stable input IDs and writes each track's bins, gaps and coverage in display order", () => {
  const heat: PlotAnalysis = {
    ...common, kind: "heatmap", version: 2, method: "covered-bases", dataPoints: 50,
    tracks: [track, { ...track, label: "=control" }], regions: [first, { ...first, strand: "-" }],
    layout: { order: "cluster", k: 2, indices: [1, 0], groups: [0, 1] },
    values: [[null, 0], [3, 4]], coveredBases: [[0, 1], [1, 1]],
    comparisons: [{ values: [[1, 0], [null, 5]], coveredBases: [[1, 1], [0, 1]] }],
  };
  const rows = csvParseRows(plotTables(heat, ",")["values.csv"]);
  expect(rows).toEqual(tsvParseRows(plotTables(heat, "\t")["values.tsv"]));
  expect(rows.map(r => [r[2], r[8], r[10], r[12], ...r.slice(-4)])).toEqual([
    ["region_id", "track", "bin_start", "value", "covered_bp", "display_row", "cluster", "track_id"],
    ["2", "Signal", "11", "3", "1", "1", "1", "1"],
    ["2", "Signal", "10", "4", "1", "1", "1", "1"],
    ["2", "'=control", "11", "", "0", "1", "1", "2"],
    ["2", "'=control", "10", "5", "1", "1", "1", "2"],
    ["1", "Signal", "10", "", "0", "2", "0", "1"],
    ["1", "Signal", "11", "0", "1", "2", "0", "1"],
    ["1", "'=control", "10", "1", "1", "2", "0", "2"],
    ["1", "'=control", "11", "0", "1", "2", "0", "2"],
  ]);
});
