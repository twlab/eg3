import type { IGenome, ITrackModel } from "wuepgg3-track";
import { parsePublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { refBedUrls } from "wuepgg3-track/src/geneSearch/sources";
import { isSiteAssemblyId, reserved, validBandRange, validChromosomeName } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import type { LocalFastaFiles } from "../fastaBytes";
import { buildAssembly } from "@/components/genome-hub/assemblyBuilder";

export interface ProjectTrack {
  label: string;
  flip: boolean;
  options: { color?: string; height?: number };
  files: File[];
}
export interface Project {
  genome: IGenome;
  region: string;
  tracks: ProjectTrack[];
  reference?: LocalFastaFiles;
}

export function record(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function label(value: unknown) {
  if (typeof value !== "string" || !value.trim() || value.length > 512 || /[\p{Cc}]/u.test(value)) {
    throw new Error("Use a name of 1–512 characters without line breaks.");
  }
  return value.trim();
}

// Only transfer the display settings named in the dialog. Never copy URLs,
// persistent file handles, access tokens or arbitrary track options.
export function display(item: { label?: unknown; flip?: unknown; options?: unknown }) {
  const options: ProjectTrack["options"] = {};
  if (record(item.options)) {
    const { color, height } = item.options;
    if (typeof color === "string" && /^(?:#[\da-f]{3,8}|[a-z]{1,32}|rgba?\([\d., %]+\))$/i.test(color)) {
      options.color = color;
    }
    if (typeof height === "number" && height > 0 && height <= 10000) options.height = height;
  }
  return { label: label(item.label), flip: item.flip === true, options };
}

export function projectTrack(track: Partial<ITrackModel>, genome: IGenome): ProjectTrack | undefined {
  const assembly = track.metadata?.genome || track.genome;
  if (assembly && assembly !== genome.id && assembly !== genome.name) return;
  const source = refBedUrls(track);
  if (!source || !("local" in source)) return;
  const { local } = source;
  return {
    label: track.options?.label || track.label || track.name || local.data.name,
    flip: track.flip === true, options: { color: track.options?.color, height: track.options?.height },
    files: [local.data, local.index, local.names],
  };
}

export function interval(region: unknown, chromosomes: IGenome["chromosomes"]) {
  if (typeof region !== "string") return;
  const parts = /^([^:]+):(\d+(?:,\d{3})*)-(\d+(?:,\d{3})*)$/.exec(region);
  if (!parts) return;
  const size = chromosomes.find(c => c.name === parts[1])?.length;
  const start = Number(parts[2].replace(/,/g, "")), end = Number(parts[3].replace(/,/g, ""));
  if (size && validBandRange(start - 1, end, size)) return parts[1] + ":" + start + "-" + end;
}

export function openingRegion(genome: IGenome) {
  const first = genome.chromosomes[0];
  return interval(genome.defaultRegion, genome.chromosomes) ??
    first.name + ":1-" + Math.min(100000, first.length);
}

// Construct a new definition. Only public FASTA links are portable.
// Preview must never fetch the reference, tracks or any other remote data.
export function portableGenome(input: unknown): IGenome {
  if (!record(input) || !isSiteAssemblyId(input.id) || !Array.isArray(input.chromosomes) || !input.chromosomes.length) {
    throw new Error("Check the assembly ID and chromosome list in genome.json.");
  }
  let total = 0;
  const lengths = new Map<string, number>();
  const chromosomes = input.chromosomes.map((row: unknown) => {
    if (!record(row) || !validChromosomeName(row.name) || lengths.has(row.name) ||
        typeof row.length !== "number" || !Number.isSafeInteger(row.length) || row.length < 1) {
      throw new Error("Check chromosome names and lengths in genome.json. Each name must be unique.");
    }
    total += row.length;
    if (!Number.isSafeInteger(total)) throw new Error("Assembly exceeds the supported coordinate range.");
    lengths.set(row.name, row.length);
    return { name: row.name, length: row.length };
  });
  const region = interval(input.defaultRegion, chromosomes);
  if (!region) throw new Error("The default region is outside this assembly.");
  const [chromosome, limits] = region.split(":");
  const [start, end] = limits.split("-");
  const genome = buildAssembly(input.id, chromosomes, chromosome, start, end);
  if (input.publicFasta !== undefined) genome.publicFasta = parsePublicFasta(input.publicFasta);
  genome.name = label(input.name || input.id);
  if (reserved(genome.name)) throw new Error("Choose a non-reserved assembly name.");
  if (input.cytobands != null) {
    if (!record(input.cytobands)) throw new Error("Expected chromosome bands grouped by chromosome.");
    const bands: Record<string, unknown[]> = {};
    for (const [chrom, entries] of Object.entries(input.cytobands)) {
      if (!lengths.has(chrom) || !Array.isArray(entries)) throw new Error("Check chromosome bands for " + chrom + ".");
      bands[chrom] = entries.map((band: unknown) => {
        if (!record(band) || band.chrom !== chrom || !validBandRange(band.chromStart, band.chromEnd, lengths.get(chrom)) ||
            typeof band.name !== "string" || typeof band.gieStain !== "string" ||
            !/^(?:acen|gneg|gvar|stalk|gpos(?:25|33|50|66|75|100)?)$/.test(band.gieStain)) {
          throw new Error("Invalid chromosome band on " + chrom + ".");
        }
        const { chromStart, chromEnd, name, gieStain } = band;
        return { chrom, chromStart, chromEnd, name, gieStain };
      });
    }
    genome.cytobands = bands;
  }
  return genome;
}
