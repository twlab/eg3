import type { GenomeCoordinate } from "wuepgg3-track";
import { expect, it, vi } from "vitest";
import Chromosome from "wuepgg3-track/src/models/Chromosome";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import Feature from "wuepgg3-track/src/models/Feature";
import FlankingStrategy from "wuepgg3-track/src/models/FlankingStrategy";
import Genome from "wuepgg3-track/src/models/Genome";
import RegionSet from "wuepgg3-track/src/models/RegionSet";
import { calculationScope } from "./calculationScope";

vi.mock("wuepgg3-track/src/models/genomes/allGenomes", () => ({ getGenomeConfig: vi.fn() }));
const genome = new Genome("example", [new Chromosome("chr1", 2000)]);
const config = { genome, navContext: genome.makeNavContext(), defaultRegion: "chr1:1-500" as const };
const set = new RegionSet("A", [
  new Feature("reverse", new ChromosomeInterval("chr1", 560, 760), "-"),
  new Feature("forward", new ChromosomeInterval("chr1", 120, 320), "+"),
], genome, new FlankingStrategy(0, 10, 20), "example", "set1", [{ name: "chr1", length: 2000 }]).serialize();
const session = { regionSets: [set], selectedRegionSet: null, viewRegion: "chr1:501-1000" as const,
  userViewRegion: "chr1:628-750" as const, overrideViewRegion: null };

it("uses the visible pan position rather than the wider fetch bounds", () => {
  expect(calculationScope(config, session, "view")).toEqual([{ chr: "chr1", start: 627, end: 750 }]);
  expect(calculationScope(config, { ...session, userViewRegion: "invalid" as GenomeCoordinate }, "view")).toEqual([]);
});

it("keeps the window of a reversed set member separate from the entire flanked set", () => {
  const active = { ...session, selectedRegionSet: set, userViewRegion: "reverse:621-670" as GenomeCoordinate };
  expect(calculationScope(config, active, "view")).toEqual([{ chr: "chr1", start: 620, end: 670 }]);
  expect(calculationScope(config, active, "set:set1")).toEqual([
    { chr: "chr1", start: 110, end: 340 }, { chr: "chr1", start: 540, end: 770 },
  ]);
  expect(calculationScope(config, active, "set:missing")).toEqual([]);
});

it("preserves scope after reordering and rejects stale or incompatible saved sets", () => {
  const other = { ...set, id: "set2", genomeName: "other" };
  const changed = { ...session, regionSets: [other, set] };
  expect(calculationScope(config, changed, "set:set1")).toHaveLength(2);
  expect(calculationScope(config, changed, "set:set2")).toEqual([]);
  expect(calculationScope(config, { ...changed, regionSets: [other] }, "set:set1")).toEqual([]);
  const shorter = new Genome("example", [new Chromosome("chr1", 600)]);
  expect(calculationScope({ ...config, genome: shorter }, session, "set:set1")).toEqual([]);
});
