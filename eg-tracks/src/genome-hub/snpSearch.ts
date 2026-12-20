import type { SnpSearchConfig } from "../types/genome-hub";
import genomeDataSchema from "./genomeDataSchema.json";

export const snpSearchSchema = genomeDataSchema.properties.snpSearch;
const names = snpSearchSchema.oneOf[1].properties!;
const speciesName = new RegExp(names.species.pattern);
const assemblyName = new RegExp(names.assembly.pattern);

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
