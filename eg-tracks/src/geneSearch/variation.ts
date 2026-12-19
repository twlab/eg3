import { isSnpSearchConfig } from "../genome-hub/snpSearch";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import type NavigationContext from "../models/NavigationContext";
import ChromosomeInterval from "../models/ChromosomeInterval";
import { position } from "./sources";

type Assembly = Pick<GenomeConfig, "genome" | "snpSearch">;

export interface SnpMapping {
  chr: string;
  start: number;
  end: number;
  strand: string;
  alleles: string;
  ancestral: string;
}

export interface SnpResult {
  name: string;
  ambiguity: string;
  source: string;
  synonyms: string[];
  mappings: SnpMapping[];
}

export class VariantLookupError extends Error {}

const text = (value: unknown) => typeof value === "string" ? value : "";

function chromosome({ genome }: Assembly, seq: string) {
  if (!seq) return;
  // Prefer an exact match. Ensembl usually omits UCSC's chr prefix.
  const bare = seq.replace(/^chr/, "");
  const aliases = [seq, bare, "chr" + bare];
  if (bare === "MT" || bare === "M") aliases.push("chrM", "MT", "M", "chrMT");
  return aliases.find(name => Object.prototype.hasOwnProperty.call(genome._nameToChromosome, name));
}

export async function lookupSnp(config: Assembly, query: string, signal: AbortSignal): Promise<SnpResult> {
  const search = config.snpSearch;
  if (!isSnpSearchConfig(search, config.genome.getName())) throw new VariantLookupError("SNP search is unavailable for this genome.");
  const id = query.trim();
  if (!/^[a-z0-9_][a-z0-9_.:-]*$/i.test(id)) throw new VariantLookupError("Enter a variant ID such as rs7412.");
  const host = search.assembly === "GRCh37" ? "grch37.rest.ensembl.org" : "rest.ensembl.org";
  const url = "https://" + host + "/variation/" + search.species + "/" + encodeURIComponent(id);
  const response = await fetch(url + "?content-type=application/json", { signal, credentials: "omit" });
  if (response.status === 400 || response.status === 404) throw new VariantLookupError("No variant found. Check the ID and try again.");
  if (!response.ok) throw new VariantLookupError("Ensembl is unavailable. Try again later.");
  const data = await response.json();
  const mappings: SnpMapping[] = [];
  for (const item of Array.isArray(data?.mappings) ? data.mappings : []) {
    if (item?.assembly_name !== search.assembly) continue;
    const chr = chromosome(config, text(item.seq_region_name));
    const { start, end } = item;
    if (!chr || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 1 || end < 1 || start > end + 1 || end > config.genome.getChromosome(chr).getLength()) continue;
    // Ensembl positions are one-based inclusive. Anchor insertions (start = end + 1)
    // to the preceding reference base, as in the original region search.
    mappings.push({
      chr, start: Math.min(start, end), end,
      strand: item.strand === 1 ? "+" : item.strand === -1 ? "−" : "",
      alleles: text(item.allele_string),
      ancestral: text(item.ancestral_allele) || text(data.ancestral_allele),
    });
  }
  if (!mappings.length) throw new VariantLookupError("No matching location in this genome (" + search.assembly + ").");
  return {
    name: text(data.name) || id,
    ambiguity: text(data.ambiguity),
    source: text(data.source),
    synonyms: Array.isArray(data.synonyms) ? data.synonyms.filter((s: unknown) => typeof s === "string") : [],
    mappings,
  };
}

export function snpTarget(nav: NavigationContext, { chr, start, end }: SnpMapping) {
  const locus = new ChromosomeInterval(chr, start - 1, end);
  // In a region set the feature may have a different name or only cover part of the variant.
  for (const interval of nav.convertGenomeIntervalToBases(locus)) {
    if (interval.end - interval.start !== end - start + 1) continue;
    const feature = nav.convertBaseToFeatureCoordinate(interval.start).getName();
    const query = position(feature, start - 1, end);
    try {
      const parsed = nav.parse(query);
      if (parsed?.start === interval.start && parsed.end === interval.end) return query;
    } catch {
      // A feature name may not be addressable as a region.
    }
  }
}
