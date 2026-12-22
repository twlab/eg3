import { validBandRange } from "../genome-hub/chromosomeValidation";
import ChromosomeInterval from "../models/ChromosomeInterval";
import Feature from "../models/Feature";
import { validRegionLocus } from "../models/FlankingStrategy";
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

// Trim surrounding spaces, never tabs. A missing BED field must not shift a
// numeric label into a coordinate or turn a sample name into a gene query.
function trimLine(line: string) {
  return line.replace(/^[^\S\t]+|[^\S\t]+$/g, "");
}

export function regionListLines(text: string): string[] {
  const header = /^(?:#|(?:track|browser)\s|chrom(?:osome)?\s+(?:chrom)?start\s+(?:chrom)?end(?:\s|$))/i;
  return text.split(/\r\n?|\n/).map(trimLine).filter(line => line.trim() && !header.test(line));
}

function inGenome(entry: string, feature: Feature, genome: Genome) {
  if (!validRegionLocus(feature.locus, genome)) {
    throw new InvalidRegion(`“${entry}” is outside ${genome.getName()}.`);
  }
  return feature;
}

function invalidCoordinates(entry: string) {
  return new InvalidRegion(`Check the coordinates in “${entry}”.`);
}

// One-based positions and zero-based BED use the same bounds and orientation
// in the editor, pasted sets and 3D labels. Leave bare gene names for lookup.
function coordinates(entry: string, genome: Genome, mode: InputMode, indexed: boolean) {
  if (/[\r\n]/.test(entry)) throw invalidCoordinates(entry);
  const position = /^([^:\s]+): *(\d[\d,]*) *- *(\d[\d,]*)$/.exec(entry);
  const tabular = entry.includes("\t");
  const fields = position ? position.slice(1)
    : tabular ? entry.split("\t", 6).map(field => field.trim()) : entry.split(/\s+/, 6);
  const [chr, left, right, label, , strand] = fields;

  if (position) {
    if (![left, right].every(value => /^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(value))) {
      throw invalidCoordinates(entry);
    }
  } else if (!/^\d+$/.test(left) || !/^\d+$/.test(right)) {
    // File indexes can contain IDs such as gene:ENSG... and multiword names.
    // Never send a malformed coordinate or a tabular row to queryName.
    if (tabular || (!indexed && /[:\s,;]/.test(entry))) throw invalidCoordinates(entry);
    return;
  }
  const start = Number(left.replace(/,/g, "")) - (position ? 1 : 0);
  const end = Number(right.replace(/,/g, ""));
  if (!validBandRange(start, end)) throw invalidCoordinates(entry);

  const locus = new ChromosomeInterval(chr, start, end);
  if (mode === "labels") {
    return inGenome(entry, new Feature(tabular && label ? label : entry, locus, "+"), genome);
  }
  if (strand && !/^[+.-]$/.test(strand)) {
    throw new InvalidRegion(`Check the BED strand in “${entry}”. Use +, - or .`);
  }
  const name = label && label !== "." ? label : `${chr} ${start + 1} ${end}`;
  return inGenome(entry, new Feature(name, locus, strand === "-" ? "-" : "+"), genome);
}

export function parseRegionLocus(value: string, genome: Genome): Feature {
  const entry = trimLine(value);
  const feature = coordinates(entry, genome, "regions", false);
  if (!feature) throw invalidCoordinates(entry);
  return feature;
}

async function resolveGene(entry: string, genome: Genome, tab: SearchTab | undefined, signal: AbortSignal) {
  if (!tab) throw new InvalidRegion(`Gene search is unavailable for ${genome.getName()}. Enter coordinates instead.`);
  const gene = await lookupGene(entry, genome, tab, signal);
  if (!gene) throw new InvalidRegion(`Could not find “${entry}” in ${tab.label}. Check the name or enter coordinates.`);
  return inGenome(entry, gene, genome);
}

// Submit small batches in input order. Only the chosen source sees lookups,
// including on failure. No partial results are committed to a region set.
async function resolveEntries(
  entries: string[], genome: Genome, tab: SearchTab | undefined, signal: AbortSignal, mode: InputMode,
): Promise<Feature[]> {
  const features: Feature[] = [];
  signal.throwIfAborted();
  const names = mode === "regions" ? new Set<string>() : undefined;
  // Preflight the entire pasted set before sending any gene queries. 3D
  // uploads instead skip bad rows individually inside the batch below.
  const inputs = mode === "regions"
    ? entries.map(entry => coordinates(entry, genome, mode, !!tab?.source) ?? entry)
    : entries;
  const batchSize = 4;
  for (let i = 0; i < inputs.length; i += batchSize) {
    const batch = inputs.slice(i, i + batchSize);
    const results = await Promise.all(batch.map(async entry => {
      if (typeof entry !== "string") return entry;
      try {
        if (mode === "labels") {
          const label = coordinates(entry, genome, mode, !!tab?.source);
          if (label) return label;
        }
        return await resolveGene(entry, genome, tab, signal);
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
  const entries = regionListLines(text);
  const features = await resolveEntries(entries, genome, tab, signal, "labels");
  return {
    loci: features.map(({ name, locus }) => ({ label: name, locus })),
    skipped: entries.length - features.length,
  };
}
