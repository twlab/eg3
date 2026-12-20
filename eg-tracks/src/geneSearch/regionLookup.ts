import { validBandRange } from "../genome-hub/chromosomeValidation";
import ChromosomeInterval from "../models/ChromosomeInterval";
import Feature from "../models/Feature";
import type Genome from "../models/Genome";
import { bigGenePredIsoforms } from "./bigGenePredIsoforms";
import { loadIsoforms } from "./isoforms";
import { referenceGenes, searchTrack } from "./query";
import { matchesTranscript } from "./refBed";
import { displayChrom, type SearchTab } from "./sources";

// Skip only input errors in 3D files. Network, index and cancellation
// errors must still reject the whole upload.
class InvalidRegion extends RangeError {}
type InputMode = "regions" | "labels";

// Flanking strategies need one strand and one interval. Never span different
// loci, even when they have the same symbol.
function ambiguous(entry: string) {
  return new InvalidRegion(`“${entry}” matches multiple locations. Enter coordinates for the one you want.`);
}

function geneSpan(entry: string, features: Feature[]) {
  features.sort((a, b) => a.locus.start - b.locus.start);
  const [first] = features;
  if (!first) return;
  const { chr, start } = first.locus;
  let end = first.locus.end;
  for (const { locus, strand } of features) {
    if (locus.chr !== chr || first.strand !== strand || locus.start >= end) throw ambiguous(entry);
    end = Math.max(end, locus.end);
  }
  return new Feature(first.name, new ChromosomeInterval(chr, start, end), first.strand);
}

async function lookupGene(entry: string, genome: Genome, tab: SearchTab, signal: AbortSignal) {
  const chromosomes = genome._nameToChromosome;
  const query = entry.toLowerCase();
  if (!tab.source) {
    const records = await referenceGenes(genome.getName(), entry, true, signal);
    const hits: Feature[] = [];
    for (const record of records) {
      if (record.name?.toLowerCase() !== query) continue;
      const chr = displayChrom(record.chrom, chromosomes);
      if (chr) hits.push(new Feature(record.name,
        new ChromosomeInterval(chr, record.txStart, record.txEnd), record.strand));
    }
    return geneSpan(entry, hits);
  }

  // Rank 0 is exact, rank 1 is an accession without a version. Ignore all
  // prefix and typo suggestions, and prefer the exact version when present.
  const choices = await searchTrack(tab.source, chromosomes, entry, signal, true);
  const rank = choices.some(hit => hit.rank === 0) ? 0 : 1;
  const exact = choices.filter(hit => hit.rank === rank);
  if (exact.length > 1) throw ambiguous(entry);
  const { match, trix } = exact[0] ?? {};
  if (match) {
    const { hit, chr } = match;
    if (hit.matched === hit.symbol || hit.matched === hit.geneId) {
      return new Feature(hit.symbol, new ChromosomeInterval(chr, hit.start, hit.end), hit.strand);
    }
    // The index contains the gene span. A transcript accession needs the
    // bounds of that transcript, including MANE's alternate accessions.
    const genes = (await loadIsoforms(match, signal)).filter(g => matchesTranscript(g, hit.matched));
    if (genes.length > 1) throw ambiguous(entry);
    if (genes.length) return new Feature(hit.matched, genes[0].locus, genes[0].strand);
  }
  if (trix) {
    const genes = await bigGenePredIsoforms(trix, chromosomes, signal);
    // A Trix word can also be from a description. Verify the underlying field.
    const bySymbol = genes.filter(g => g.name.toLowerCase() === query);
    if (bySymbol.length) return geneSpan(entry, bySymbol);
    const transcripts = genes.filter(g => g.id.toLowerCase() === query ||
      g.id.toLowerCase().replace(/\.\d+$/, "") === query);
    if (transcripts.length > 1) throw ambiguous(entry);
    if (transcripts.length) {
      const [gene] = transcripts;
      return new Feature(gene.id, gene.locus, gene.strand);
    }
  }
}

async function resolveEntry(
  entry: string, genome: Genome, tab: SearchTab | undefined, signal: AbortSignal, mode: InputMode,
) {
  // Parse the entire position. Gene names such as MIR-10-11 can contain
  // multiple numbers. A colon position is 1-based, BED columns are 0-based.
  const position = /^(\S+):\s*(\d[\d,]*)\s*-\s*(\d[\d,]*)$/.exec(entry);
  // Keep empty BED fields in place, so a missing start cannot turn the
  // end and a numeric label into a different interval.
  const tabular = mode === "labels" && entry.includes("\t");
  const bed = tabular ? /^(\S+)\t(\d+)\t(\d+)(?:\t.*)?$/.exec(entry)
    : /^(\S+)\s+(\d+)\s+(\d+)(?:\s+.*)?$/.exec(entry);
  const coords = position ?? bed;
  if (coords) {
    const [, chr, left, right] = coords;
    if (![left, right].every(value => /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value))) {
      throw new InvalidRegion(`Check the coordinates in “${entry}”.`);
    }
    const start = Number(left.replace(/,/g, "")) - (position ? 1 : 0);
    const end = Number(right.replace(/,/g, ""));
    if (!validBandRange(start, end)) {
      throw new InvalidRegion(`Check the coordinates in “${entry}”.`);
    }
    const name = mode === "labels" ? entry.split("\t", 4)[3] || entry : entry.replace(/[:-]/g, " ");
    return new Feature(name, new ChromosomeInterval(chr, start, end), "+");
  }
  // Never send a malformed BED row or coordinate (including its label)
  // to the public reference service as a gene name.
  if (tabular || (mode === "labels" && !tab?.source && /[:\s]/.test(entry))) {
    throw new InvalidRegion("Invalid coordinate or BED row");
  }
  if (!tab) throw new InvalidRegion(`Gene search is unavailable for ${genome.getName()}. Enter coordinates instead.`);
  const gene = await lookupGene(entry, genome, tab, signal);
  if (!gene) throw new InvalidRegion(`Could not find “${entry}” in ${tab.label}. Check the name or enter coordinates.`);
  return gene;
}

// Submit small batches in input order. Only the chosen source sees lookups,
// including on failure. No partial results are committed to a region set.
async function resolveEntries(
  entries: string[], genome: Genome, tab: SearchTab | undefined, signal: AbortSignal, mode: InputMode,
): Promise<Feature[]> {
  const features: Feature[] = [];
  signal.throwIfAborted();
  const names = mode === "regions" ? new Set<string>() : undefined;
  const batchSize = 4;
  for (let i = 0; i < entries.length; i += batchSize) {
    const batch = entries.slice(i, i + batchSize);
    const results = await Promise.all(batch.map(async entry => {
      try {
        const feature = await resolveEntry(entry, genome, tab, signal, mode);
        const { chr, start, end } = feature.locus;
        if (!Object.prototype.hasOwnProperty.call(genome._nameToChromosome, chr) ||
            !validBandRange(start, end, genome.getChromosome(chr).getLength())) {
          throw new InvalidRegion(`“${entry}” is outside ${genome.getName()}.`);
        }
        return feature;
      } catch (error) {
        if (mode === "labels" && error instanceof InvalidRegion) return null;
        throw error;
      }
    }));
    signal.throwIfAborted();
    for (const feature of results) {
      if (!feature) continue;
      if (names?.has(feature.name)) throw new RangeError(`“${feature.name}” occurs more than once. Remove the duplicate.`);
      names?.add(feature.name);
      features.push(feature);
    }
  }
  return features;
}

export function resolveRegionList(
  entries: string[], genome: Genome, tab: SearchTab | undefined, signal: AbortSignal,
): Promise<Feature[]> {
  return resolveEntries(entries, genome, tab, signal, "regions");
}

export async function resolveLabelFile(
  text: string, genome: Genome, tab: SearchTab | undefined, signal: AbortSignal,
) {
  const header = /^(?:#|(?:track|browser)\s|chrom(?:osome)?\s+(?:chrom)?start\s+(?:chrom)?end(?:\s|$))/i;
  // Preserve empty BED columns, including an absent chromosome. Trimming
  // tabs can turn a BED label into a gene name sent to the reference service.
  const entries = text.split(/\r\n?|\n/).map(line => line.replace(/^[^\S\t]+|[^\S\t]+$/g, ""))
    .filter(line => line.trim() && !header.test(line));
  const features = await resolveEntries(entries, genome, tab, signal, "labels");
  return {
    loci: features.map(({ name, locus }) => ({ label: name, locus })),
    skipped: entries.length - features.length,
  };
}
