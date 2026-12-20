import { expect, it, vi } from "vitest";
import Chromosome from "../Chromosome";
import ChromosomeInterval from "../ChromosomeInterval";
import Feature from "../Feature";
import FlankingStrategy from "../FlankingStrategy";
import Genome from "../Genome";
import RegionSet from "../RegionSet";
import { getGenomeConfig } from "../genomes/allGenomes";

vi.mock("../genomes/allGenomes", () => ({ getGenomeConfig: vi.fn() }));

it("reopens an uploaded genome's region set without resolving its name against the public catalog", () => {
  const genome = new Genome("hg38", [new Chromosome("local", 2000)]);
  const feature = new Feature("Example", new ChromosomeInterval("local", 1200, 1600), "-");
  const set = new RegionSet("Custom", [feature], genome, new FlankingStrategy(0, 500, 100));
  set.customChromosomes = [{ name: "local", length: 2000 }];
  const saved = JSON.parse(JSON.stringify(set.serialize()));
  const restored = RegionSet.deserialize(saved);
  expect(restored.makeFlankedFeatures()[0]?.locus).toMatchObject({ chr: "local", start: 1100, end: 2000 });
  expect(restored.serialize()).toEqual(saved);
  expect(getGenomeConfig).not.toHaveBeenCalled();
  for (const invalid of [[], [...set.customChromosomes, ...set.customChromosomes],
    [{ name: "constructor", length: 1 }], [{ name: "local", length: -1 }]]) {
    expect(() => RegionSet.deserialize({ ...saved, customChromosomes: invalid })).toThrow();
  }
  delete saved.customChromosomes;
  expect(() => RegionSet.deserialize(saved)).toThrow(/unknown genome/);
  expect(getGenomeConfig).toHaveBeenCalledWith("hg38");
});
