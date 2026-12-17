import { describe, expect, it } from "vitest";
import { validateGenomeData } from "./genome-schema";

const genome = {
  id: "custom",
  chromosomes: [{ name: "chr1", length: 120 }],
  defaultRegion: "chr1:1-100",
};
const invalidGenome = {
  ...genome,
  chromosomes: [{ name: "chr1", length: 0 }],
};

describe("custom genome validation", () => {
  it("normalizes a valid single genome into a list", () => {
    expect(validateGenomeData(genome)).toEqual({
      valid: true,
      normalizedData: [genome],
    });
  });

  it("identifies the invalid field in a single genome", () => {
    expect(validateGenomeData(invalidGenome)).toMatchObject({
      valid: false,
      errors: [{ instancePath: "/chromosomes/0/length" }],
    });
  });

  it("includes the genome index when importing a list", () => {
    expect(validateGenomeData([genome, invalidGenome])).toMatchObject({
      valid: false,
      errors: [{ instancePath: "[1]/chromosomes/0/length" }],
    });
  });
});
