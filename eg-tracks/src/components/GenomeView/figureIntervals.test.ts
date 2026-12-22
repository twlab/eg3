import { expect, it, vi } from "vitest";
import Chromosome from "../../models/Chromosome";
import ChromosomeInterval from "../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../models/DisplayedRegionModel";
import Feature from "../../models/Feature";
import FlankingStrategy from "../../models/FlankingStrategy";
import Genome from "../../models/Genome";
import NavigationContext from "../../models/NavigationContext";
import RegionSet from "../../models/RegionSet";
import { figureIntervals } from "./trackWindow";

vi.mock("../../models/genomes/allGenomes", () => ({ getGenomeConfig: vi.fn() }));

const genome = new Genome("test", [new Chromosome("chr2", 1000), new Chromosome("chr1", 500)]);

it("freezes zero-based half-open coordinates across a chromosome boundary", () => {
  const region = new DisplayedRegionModel(genome.makeNavContext(), 999, 1001);
  const intervals = figureIntervals(region);
  region.pan(1);
  expect(intervals).toEqual([
    { chromosome: "chr2", start: 999, end: 1000, strand: "+" },
    { chromosome: "chr1", start: 0, end: 1, strand: "+" },
  ]);
  expect(figureIntervals(region)).toEqual([{ chromosome: "chr1", start: 0, end: 2, strand: "+" }]);
});

it("keeps repeated flanked regions in display order and clips the reverse strand once", () => {
  const locus = new ChromosomeInterval("chr2", 200, 400);
  const regions = new RegionSet("Private set", [
    new Feature("Reverse", locus, "-"), new Feature("Forward", locus, "+"),
  ], genome, new FlankingStrategy(0, 10, 20));
  const region = new DisplayedRegionModel(regions.makeNavContext(), 30, 250);
  expect(figureIntervals(region)).toEqual([
    { chromosome: "chr2", start: 180, end: 380, strand: "-" },
    { chromosome: "chr2", start: 190, end: 210, strand: "+" },
  ]);
});

it("does not turn an alignment gap into a genomic interval", () => {
  const nav = new NavigationContext("alignment", [NavigationContext.makeGap(40)]);
  expect(figureIntervals(new DisplayedRegionModel(nav))).toEqual([]);
  expect(figureIntervals()).toEqual([]);
});
