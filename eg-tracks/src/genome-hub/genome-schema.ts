import Ajv from "ajv";
import type { IGenome } from "../types/genome-hub";
import { validBandRange, validChromosomeName } from "./chromosomeValidation";
import { snpSearchSchema, validSnpSearch } from "./snpSearch";

export const genomeDataSchema = {
  type: "object",
  required: ["id", "chromosomes", "defaultRegion"],
  properties: {
    id: { type: "string" },
    name: { type: "string" },
    chromosomes: {
      type: "array",
      items: {
        type: "object",
        required: ["name", "length"],
        properties: {
          name: { type: "string" },
          length: { type: "integer", minimum: 1 },
        },
      },
    },
    cytobands: {
      type: "object",
      additionalProperties: {
        type: "array",
        items: {
          type: "object",
          required: ["chrom", "chromStart", "chromEnd", "name", "gieStain"],
          properties: {
            chrom: { type: "string" },
            chromStart: { type: "integer", minimum: 0 },
            chromEnd: { type: "integer", minimum: 1 },
            name: { type: "string" },
            gieStain: {
              type: "string",
              enum: [
                "gneg",
                "gpos25",
                "gpos50",
                "gpos75",
                "gpos100",
                "acen",
                "gvar",
                "stalk",
              ],
            },
          },
        },
      },
    },
    defaultRegion: { type: "string" },
    defaultTracks: {
      type: "array",
      items: {
        type: "object",
        required: ["type", "name"],
        properties: {
          type: { type: "string" },
          name: { type: "string" },
          genome: { type: "string" },
          url: { type: "string" },
          options: { type: "object" },
          metadata: { type: "object" },
          label: { type: "string" },
          isSelected: { type: "boolean" },
          flip: { type: "boolean" },
          fileObj: { type: "string" },
          files: { type: "array" },
          tracks: { type: "array" },
          isText: { type: "boolean" },
          textConfig: { type: "object" },
          apiConfig: { type: "object" },
          queryEndpoint: { type: "object" },
        },
      },
    },
    publicHubList: {
      type: "array",
      items: {
        type: "object",
        required: ["collection", "name", "numTracks", "url"],
        properties: {
          collection: { type: "string" },
          name: { type: "string" },
          numTracks: { type: "integer", minimum: 0 },
          oldHubFormat: { type: "boolean" },
          url: { type: "string" },
          description: {
            oneOf: [{ type: "string" }, { type: "object" }],
          },
        },
      },
    },
    publicHubData: { type: "object" },
    annotationTracks: {
      type: "object",
      properties: {
        Ruler: { type: "array" },
        Genes: { type: "array" },
        "Transcription Factor": { type: "array" },
        Variation: { type: "array" },
        RepeatMasker: { type: "object" },
        Conservation: { type: "array" },
        "Genome Annotation": { type: "array" },
        "Genome Comparison": { type: "array" },
        Mappability: { type: "array" },
      },
    },
    twoBitURL: { type: "string" },
    snpSearch: snpSearchSchema,
  },
  additionalProperties: false,
};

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
  const ajv = new Ajv({ allErrors: true });
  const validate = ajv.compile(genomeDataSchema);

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
