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

const genome = new Genome("test", [new Chromosome("chr1", 1000)]);
const row = (name: string, strand = "+", start = 200, end = 400, chr = "chr1") =>
  new Feature(name, new ChromosomeInterval(chr, start, end), strand);

it.each([
  [FlankingStrategy.SURROUND_ALL, 180, 410],
  [FlankingStrategy.SURROUND_START, 380, 410],
  [FlankingStrategy.SURROUND_END, 180, 210],
] as const)("applies display direction after computing biological flanks for strategy %i", (type, start, end) => {
  const minus = row("minus", "-");
  const set = new RegionSet("Set", [minus], genome, new FlankingStrategy(type, 10, 20),
    genome.getName(), "example-id", [{ name: "chr1", length: 1000 }]);
  const forward = set.cloneAndSet("noFlip", true);
  const restored = RegionSet.deserialize(JSON.parse(JSON.stringify(forward.serialize())));
  expect(restored.id).toBe(set.id);
  expect(restored.noFlip).toBe(true);
  expect(restored.features[0].strand).toBe("-");
  expect(restored.makeNavContext().getFeatures()[0]).toMatchObject({ strand: "+", locus: { start, end } });
  expect(restored.cloneAndSet("noFlip", false).makeFlankedFeatures()[0])
    .toMatchObject({ strand: "-", locus: { start, end } });
  expect(set.cloneAndAllPlusStrand().makeFlankedFeatures()[0]?.strand).toBe("+");
  expect(minus.strand).toBe("-");
  expect(set.serialize()).not.toHaveProperty("noFlip");
  expect(RegionSet.deserialize(set.serialize()).noFlip).toBe(false);
});

it("uses forward coordinates for older manually added regions with no strand", () => {
  const set = new RegionSet("Set", [row("old", ""), row("new")], genome, new FlankingStrategy(1, 10, 20));
  expect(set.makeFlankedFeatures()).toMatchObject([
    { strand: "+", locus: { start: 190, end: 220 } },
    { strand: "+", locus: { start: 190, end: 220 } },
  ]);
  expect(set.features[0].strand).toBe("");
});

it("accepts single bases and validates an entire batch before adding it", () => {
  const set = new RegionSet("Set", [], genome, new FlankingStrategy());
  expect(set.getValidationError()).toMatch(/at least one region/);
  const first = row("start", "+", 0, 1);
  const last = row("end", "-", 999, 1000);
  const single = set.cloneAndAddFeature(first);
  expect(single.cloneAndAddFeatures([last, row("alias", "-", 0, 1)]).makeNavContext().getTotalBases()).toBe(3);
  for (const invalid of [first, last, row("  "), row("zero", "+", 1, 1), row("low", "+", -1, 300),
    row("high", "+", 500, 1100), row("unknown", "+", 1, 100, "constructor")]) {
    expect(() => single.cloneAndAddFeatures([last, invalid])).toThrow(RangeError);
    expect(single.features).toEqual([first]);
    expect(new RegionSet("Set", [first, last, invalid], genome, new FlankingStrategy()).getValidationError()).toBeTruthy();
  }
});

it("clips valid windows at the edge and identifies rows that would disappear entirely", () => {
  const set = new RegionSet("Edge", [row("middle"), row("right", "-", 900, 1000)], genome, new FlankingStrategy(1, 50, 0));
  expect(set.makeFlankedFeatures()[1]).toBeNull();
  expect(set.getValidationError()).toMatch(/right/);
  expect(() => set.makeNavContext()).toThrow(RangeError);
  expect(set.cloneAndDeleteFeature(1).getValidationError()).toBe("");
  const fixed = set.cloneAndSet("flankingStrategy", new FlankingStrategy(1, 50, 1));
  expect(fixed.makeFlankedFeatures()[1]?.locus).toMatchObject({ start: 999, end: 1000 });
  expect(fixed.getValidationError()).toBe("");
});

it("keeps invalid flank settings editable without fabricating a different interval", () => {
  const set = new RegionSet("Test", [row("middle")], genome, new FlankingStrategy());
  set.customChromosomes = [{ name: "chr1", length: 1000 }];
  for (const strategy of [new FlankingStrategy(1), new FlankingStrategy(2), new FlankingStrategy(1, -1, 20),
    new FlankingStrategy(0, 20, 1.5), new FlankingStrategy(2, NaN, 10),
    new FlankingStrategy(1, 0, Number.MAX_SAFE_INTEGER + 1), new FlankingStrategy().cloneAndSetProp("type", 3)]) {
    expect(strategy.makeFlankedFeature(set.features[0], genome)).toBeNull();
    const restored = RegionSet.deserialize({ ...set.serialize(), flankingStrategy: strategy });
    expect(restored.makeFlankedFeatures()).toEqual([null]);
    expect(restored.getValidationError()).toBeTruthy();
    expect(restored.cloneAndSet("flankingStrategy", new FlankingStrategy()).getValidationError()).toBe("");
  }
});
