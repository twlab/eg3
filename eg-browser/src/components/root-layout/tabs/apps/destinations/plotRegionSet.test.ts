import { expect, it, vi } from "vitest";
import Chromosome from "wuepgg3-track/src/models/Chromosome";
import DisplayedRegionModel from "wuepgg3-track/src/models/DisplayedRegionModel";
import Genome from "wuepgg3-track/src/models/Genome";
import RegionSet from "wuepgg3-track/src/models/RegionSet";
import { getGenomeConfig } from "wuepgg3-track/src/models/genomes/allGenomes";
import type { PlotAnalysis } from "./plotAnalysis";
import { createPlotSet, selectedRegionIndices } from "./plotRegionSet";

vi.mock("wuepgg3-track/src/models/genomes/allGenomes", () => ({ getGenomeConfig: vi.fn() }));

const genome = new Genome("hg38", [new Chromosome("chr1", 500), new Chromosome("extra", 9)]);
const track = { label: "Signal", type: "bigwig" as const, color: "blue" };
const plot: PlotAnalysis = {
  format: "eg3-plot", version: 1, browserVersion: "64.10", genome: "hg38", setName: "Source",
  flanking: { type: 1, upstream: 30, downstream: 20 }, tracks: [track, track],
  kind: "scatter", size: 12, color: "blue", page: 0, hidden: [], selected: [],
  regions: [
    { chr: "chr1", start: 0, end: 20, strand: "+", name: "Gene", chromosomeLength: 500 },
    { chr: "chr1", start: 20, end: 70, strand: ".", name: "Gene (2)", chromosomeLength: 500 },
    { chr: "chr1", start: 450, end: 500, strand: "-", name: "Gene", chromosomeLength: 500 },
  ],
  means: [{ x: 0, y: 1 }, { x: 2, y: null }, { x: 0, y: 1 }],
};

it("maps paired scatter indices in source order even with overlapping points, repeated names and missing scores", () => {
  expect(selectedRegionIndices(plot, new Set([1]))).toEqual([2]);
  expect(selectedRegionIndices(plot, new Set([1, 0]))).toEqual([0, 2]);
  expect(selectedRegionIndices(plot, new Set())).toEqual([]);
  const set = createPlotSet(plot, [2], " Selected ", genome, false);
  expect(set.name).toBe("Selected");
  expect(set.features).toEqual([{ name: "Gene", locus: { chr: "chr1", start: 450, end: 500 }, strand: "-" }]);
  expect(set).not.toHaveProperty("customChromosomes");
  expect(set).not.toHaveProperty("id");
  expect(set).not.toHaveProperty("tracks");
});

it("reopens exact ranked windows of a custom genome sharing a catalog name and stays editable", () => {
  const local = { ...plot, genome: "local-id" };
  const before = structuredClone(local);
  const set = createPlotSet(local, [2, 0, 1], "Ranked", genome, true, "local-id");
  const restored = RegionSet.deserialize(JSON.parse(JSON.stringify(set)));
  expect(getGenomeConfig).not.toHaveBeenCalled();
  expect(restored.getValidationError()).toBe("");
  expect(restored.features.map(f => f.name)).toEqual(["Gene", "Gene (3)", "Gene (2)"]);
  expect(restored.features.map(f => f.strand)).toEqual(["-", "+", "."]);
  const context = restored.makeNavContext();
  expect(context.getFeatures().map(f => [f.locus.start, f.locus.end])).toEqual([[450, 500], [0, 20], [20, 70]]);
  expect(context.parse(new DisplayedRegionModel(context).currentRegionAsInput())).toMatchObject({ start: 0, end: 120 });
  expect(restored.genome.getChromosome("extra").getLength()).toBe(9);
  expect(restored.cloneAndDeleteFeature(0).getValidationError()).toBe("");
  expect(local).toEqual(before);
});

it("uses navigable labels even when a saved analysis has coordinate-like, blank and reserved names", () => {
  const regions = ["A:5-12\n", "  ", "constructor"].map((name, i) => ({ ...plot.regions[i], name }));
  const set = createPlotSet({ ...plot, regions }, [0, 1, 2], "Windows", genome, true);
  const context = RegionSet.deserialize(set).makeNavContext();
  const middle = new DisplayedRegionModel(context, 15, 80);
  expect(context.parse(middle.currentRegionAsInput())).toMatchObject({ start: 15, end: 80 });
});

it("rejects stale rows, changed assemblies and invalid intervals before saving", () => {
  for (const rows of [[], [0, -1], [3], [1.5], [1, 1]]) {
    expect(() => createPlotSet(plot, rows, "Set", genome, false)).toThrow();
  }
  expect(() => createPlotSet(plot, [0], " ", genome, false)).toThrow(/name/);
  expect(() => createPlotSet({ ...plot, genome: "mm10" }, [0], "Set", genome, false)).toThrow(/assembly/);
  for (const changes of [{ end: 501 }, { start: 20 }, { chromosomeLength: 501 }, { chr: "constructor" }]) {
    const regions = [{ ...plot.regions[0], ...changes }];
    expect(() => createPlotSet({ ...plot, regions }, [0], "Set", genome, false)).toThrow(/assembly/);
  }
});
