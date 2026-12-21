import genomeDataSchema from "./genomeDataSchema.json";
import validate from "./validateGenomeStructure";
import type { IGenome } from "../types/genome-hub";
import { validBandRange, validChromosomeName } from "./chromosomeValidation";
import { validSnpSearch } from "./snpSearch";
import { parsePublicFasta } from "./publicFasta";

export { genomeDataSchema };

export const genomeFileSchema = {
  type: "array",
  items: genomeDataSchema,
};

// JSON Schema checks each band structurally. Its key and interval depend on
// the chromosome list in this genome, which varies from assembly to assembly.
function chromosomeError({ chromosomes, cytobands }: Pick<IGenome, "chromosomes" | "cytobands">) {
  const lengths = new Map<string, number>();
  for (const [i, { name, length }] of chromosomes.entries()) {
    if (!validChromosomeName(name) || lengths.has(name)) {
      return { instancePath: `/chromosomes/${i}/name`, message: "Invalid or duplicate chromosome name" };
    }
    lengths.set(name, length);
  }
  for (const chrom of Object.keys(cytobands ?? {})) {
    const path = "/cytobands/" + chrom.replace(/~/g, "~0").replace(/\//g, "~1");
    const length = lengths.get(chrom);
    if (length === undefined) {
      return { instancePath: path, message: "Cytoband key must match a declared chromosome" };
    }
    for (const [i, band] of cytobands[chrom].entries()) {
      if (band.chrom !== chrom) {
        return { instancePath: `${path}/${i}/chrom`, message: "Must match the cytoband key" };
      }
      if (!validBandRange(band.chromStart, band.chromEnd, length)) {
        return { instancePath: `${path}/${i}`, message: "Expected 0 ≤ chromStart < chromEnd ≤ chromosome length" };
      }
    }
  }
}

export function validateGenomeData(data: any): {
  valid: boolean;
  errors?: any[];
  normalizedData: any[];
} {
  const items: any[] = Array.isArray(data) ? data : [data];
  const allErrors: any[] = [];

  items.forEach((item, i) => {
    validate(item);
    const errors = [...(validate.errors ?? [])];
    // The upload dialog treats extra fields as warnings. They must not
    // bypass the chromosome checks on an otherwise well-formed genome.
    if (errors.every(e => e.keyword === "additionalProperties")) {
      const error = chromosomeError(item);
      if (error) errors.push({ ...error, keyword: "chromosomes", schemaPath: "#/properties/chromosomes", params: {} });
      if (!validSnpSearch(item.snpSearch, item.id)) {
        errors.push({
          keyword: "snpSearch", schemaPath: "#/properties/snpSearch", params: {},
          instancePath: "/snpSearch", message: "SNP search must match the species and assembly",
        });
      }
      if (item.publicFasta !== undefined) {
        try {
          parsePublicFasta(item.publicFasta);
        } catch (error) {
          errors.push({
            keyword: "publicFasta", schemaPath: "#/properties/publicFasta", params: {},
            instancePath: "/publicFasta", message: error instanceof Error ? error.message : "Invalid public FASTA reference",
          });
        }
      }
    }
    if (errors.length) {
      const prefixed = errors.map((e) => ({
        ...e,
        instancePath:
          items.length > 1 ? `[${i}]${e.instancePath}` : e.instancePath,
      }));
      allErrors.push(...prefixed);
    }
  });

  if (allErrors.length > 0) {
    return { valid: false, errors: allErrors, normalizedData: items };
  }

  return { valid: true, normalizedData: items };
}
