import { describe, expect, it } from "vitest";
import { getGenomeConfig, getGenomeDefaultState } from "../../util";
import ChromosomeInterval from "../ChromosomeInterval";
import { ColoredFeature, Feature } from "../Feature";
import NavigationContext from "../NavigationContext";

describe("genome defaults", () => {
  it.each([
    "PAN010Mat", "PAN010Pat", "PAN011Mat", "PAN011Pat",
    "PAN027Mat", "PAN027Pat", "PAN028Mat", "PAN028Pat",
  ])("opens %s at the configured region", (name) => {
    const config = getGenomeConfig(name);
    expect(config?.genome.getName()).toBe(name);
    expect(getGenomeDefaultState(name)?.viewRegion).toBe(config?.defaultRegion);
  });

  it("returns null for unknown genomes", () => {
    expect(getGenomeDefaultState("unregistered")).toBeNull();
  });
});

describe("feature coordinates", () => {
  const chr1 = new ChromosomeInterval("chr1", 0, 100);
  const context = new NavigationContext("sample", [
    new Feature("chr1", chr1, "+"),
    new Feature("chr2", new ChromosomeInterval("chr2", 0, 80), "-"),
  ]);

  it("places raw chrom records at the same coordinates as model intervals", () => {
    const raw = { chrom: "chr2", start: 10, end: 30 };
    const placed = context.convertGenomeIntervalToBases(raw);
    expect(placed).toMatchObject([{ start: 150, end: 170 }]);
    expect(placed).toEqual(
      context.convertGenomeIntervalToBases(new ChromosomeInterval("chr2", 10, 30)),
    );
  });

  it("accounts for reverse strand offsets across chromosomes", () => {
    expect(context.parse("chr1:10-chr2:30")).toMatchObject({ start: 10, end: 150 });
  });

  it("reports a range error when a requested feature is missing", () => {
    expect(() => context.parse("chr3:10-20")).toThrow(RangeError);
  });

  it("keeps the color passed to the feature constructor", () => {
    const item = new ColoredFeature("feature", chr1, "+", 1, "red");
    expect(item.color).toBe("red");
    expect(item.withColor("blue").color).toBe("blue");
  });
});
