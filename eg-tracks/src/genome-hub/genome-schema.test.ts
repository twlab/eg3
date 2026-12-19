import { describe, expect, it } from "vitest";
import { validateGenomeData } from "./genome-schema";
import GenomeSerializer from "./GenomeSerializer";

const genome = {
  id: "custom",
  chromosomes: [{ name: "chr1", length: 120 }],
  defaultRegion: "chr1:1-100",
};
const invalidGenome = {
  ...genome,
  chromosomes: [{ name: "chr1", length: 0 }],
};

function withBands(chrom: string, changes: object = {}) {
  const band = { chrom, chromStart: 0, chromEnd: 120, name: "p", gieStain: "gneg", ...changes };
  return {
    ...genome,
    chromosomes: [{ name: chrom, length: 120 }],
    defaultRegion: `${chrom}:1-100`,
    cytobands: { [chrom]: [band] },
  };
}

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

  it.each(["chr1", "NC_045512.2", "SARS-CoV-2", "HG002#1#contig-42"])(
    "accepts cytobands on declared sequence %s",
    (chrom) => {
      const input = { ...withBands(chrom), name: genome.id };
      expect(validateGenomeData(input)).toEqual({ valid: true, normalizedData: [input] });
      const config = GenomeSerializer.deserialize(input);
      expect(config.cytobands).toEqual(input.cytobands);
      expect(config.navContext.parse(config.defaultRegion)).toMatchObject({ start: 0, end: 100 });
    },
  );

  it("requires the key to belong to this genome even when extra fields are warnings", () => {
    const { cytobands } = withBands("SARS-CoV-2");
    const result = validateGenomeData([withBands("SARS-CoV-2"), { ...genome, cytobands, extra: 1 }]);
    expect(result.valid).toBe(false);
    expect(result.errors).toContainEqual(expect.objectContaining({
      keyword: "chromosomes", instancePath: "[1]/cytobands/SARS-CoV-2",
    }));
  });

  it("requires chrom to match its key even when both sequences are declared", () => {
    const input = withBands("NC_045512.2", { chrom: "chr1" });
    input.chromosomes.push(...genome.chromosomes);
    expect(validateGenomeData(input)).toMatchObject({
      valid: false,
      errors: [{ instancePath: "/cytobands/NC_045512.2/0/chrom" }],
    });
  });

  it("retains stain and interval validation on non-human keys", () => {
    for (const change of [{ gieStain: "unknown" }, { chromStart: 120 }, { chromEnd: 121 }]) {
      expect(validateGenomeData(withBands("SARS-CoV-2", change)).valid).toBe(false);
    }
  });

  it("rejects reserved chromosome keys even when the declaration and band agree", () => {
    for (const key of ["constructor", "prototype", "toString", "__proto__"]) {
      expect(validateGenomeData(withBands(key)).valid).toBe(false);
    }
  });
});
