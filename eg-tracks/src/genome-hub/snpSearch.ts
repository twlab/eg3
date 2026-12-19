import type { SnpSearchConfig } from "../types/genome-hub";

const speciesName = /^[a-z][a-z0-9_]*$/;
const assemblyName = /^[A-Za-z0-9][A-Za-z0-9_.-]*$/;

export const snpSearchSchema = {
  oneOf: [
    { const: false },
    {
      type: "object",
      required: ["species", "assembly"],
      additionalProperties: false,
      properties: {
        species: { type: "string", pattern: speciesName.source },
        assembly: { type: "string", pattern: assemblyName.source },
      },
    },
  ],
};

/** Only explicit Ensembl aliases and assembly names are accepted, never URLs. */
export function isSnpSearchConfig(value: unknown, id?: string): value is SnpSearchConfig {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const keys = Object.keys(value);
  if (keys.length !== 2 || !keys.includes("species") || !keys.includes("assembly")) return false;
  const { species, assembly } = value as Partial<SnpSearchConfig>;
  if (typeof species !== "string" || !speciesName.test(species) ||
      typeof assembly !== "string" || !assemblyName.test(assembly)) return false;

  if (id === "hg19" && assembly !== "GRCh37") return false;
  if (id === "hg38" && assembly !== "GRCh38") return false;
  if (assembly === "GRCh37" || assembly === "GRCh38") {
    return species === "human" || species === "homo_sapiens";
  }
  return true;
}

export function validSnpSearch(value: unknown, id: string) {
  return value === undefined || value === false || isSnpSearchConfig(value, id);
}
