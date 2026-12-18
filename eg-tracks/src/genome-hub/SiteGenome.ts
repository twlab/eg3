import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import TrackModel from "../models/TrackModel";
import { isSupportedTrackType } from "../models/trackTypes";
import type { IGenome } from "../types/genome-hub";
import GenomeSerializer from "./GenomeSerializer";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// TrackModel copies properties onto instances, and options and metadata are
// merged into other objects later. Reject reserved keys before either happens.
function checkKeys(value: unknown, depth = 0) {
  if (!value || typeof value !== "object") return;
  if (depth > 32) throw new Error("Genome data is too deeply nested");
  for (const [key, item] of Object.entries(value)) {
    if (key === "prototype" || key in Object.prototype) {
      throw new Error("Reserved key in genome data");
    }
    checkKeys(item, depth + 1);
  }
}

function resource(value: unknown) {
  if (typeof value !== "string" || !/^https:\/\//i.test(value)) return false;
  const url = new URL(value);
  return !url.username && !url.password;
}

function track(value: unknown): boolean {
  if (!record(value) || typeof value.name !== "string" ||
      Object.keys(value).some(key => key in TrackModel.prototype)) return false;
  const type = value.type ?? value.filetype;
  if (typeof type !== "string" || !isSupportedTrackType(type)) return false;
  for (const key of ["label", "genome", "querygenome"]) {
    if (key in value && typeof value[key] !== "string") return false;
  }
  const { options, metadata, tracks, queryEndpoint, files } = value;
  if (value.fileObj || (files !== undefined && (!Array.isArray(files) || files.length))) return false;
  if (options !== undefined && (!record(options) ||
      ("label" in options && typeof options.label !== "string") ||
      ("searchIndex" in options && !resource(options.searchIndex)))) return false;
  if (queryEndpoint !== undefined && (!record(queryEndpoint) ||
      ("name" in queryEndpoint && typeof queryEndpoint.name !== "string") ||
      ("endpoint" in queryEndpoint && !resource(queryEndpoint.endpoint)))) return false;
  if (metadata !== undefined && (!record(metadata) ||
      ("genome" in metadata && typeof metadata.genome !== "string"))) return false;
  if (tracks !== undefined && (!Array.isArray(tracks) || !tracks.every(track))) return false;
  if ("indexUrl" in value && !resource(value.indexUrl)) return false;
  if ("url" in value && value.url !== "") return resource(value.url);
  return ["ruler", "geneannotation", "snp"].includes(type.toLowerCase()) ||
    (Array.isArray(tracks) && tracks.length > 0);
}

// Match the sections understood by the Annotation Tracks menu.
function section(value: unknown) {
  if (Array.isArray(value)) {
    return Array.isArray(value[0])
      ? value.every(group => Array.isArray(group) && group.every(track))
      : value.every(track);
  }
  return record(value) && Object.values(value).every(group =>
    Array.isArray(group) && group.every(track));
}

function hub(value: unknown) {
  return record(value) && typeof value.name === "string" &&
    typeof value.collection === "string" && resource(value.url) &&
    (!("numTracks" in value) || (typeof value.numTracks === "number" &&
      Number.isSafeInteger(value.numTracks) && value.numTracks >= 0)) &&
    (!("oldHubFormat" in value) || typeof value.oldHubFormat === "boolean");
}

// The custom-upload schema restricts chromosome names and stain values to
// human conventions. Built-ins also have nonhuman contigs and stains.
function validBands(cytobands: unknown, bundled: GenomeConfig) {
  return record(cytobands) && Object.entries(cytobands).every(([chrom, bands]) => {
    // Some older assemblies list bands for an unplaced chromosome (e.g. rn4 chrY).
    const chromosome = bundled.genome.getChromosome(chrom);
    if (!chromosome && !bundled.cytobands?.[chrom]) return false;
    return Array.isArray(bands) && bands.every(band =>
      record(band) && band.chrom === chrom && typeof band.gieStain === "string" &&
      typeof band.name === "string" && typeof band.chromStart === "number" &&
      typeof band.chromEnd === "number" && Number.isSafeInteger(band.chromStart) &&
      Number.isSafeInteger(band.chromEnd) && band.chromStart >= 0 &&
      band.chromEnd > band.chromStart &&
      (!chromosome || band.chromEnd <= Number(chromosome.getLength())));
  });
}

function validate(input: unknown, bundled: GenomeConfig): asserts input is IGenome {
  const { genome } = bundled;
  if (!record(input) || input.id !== genome.getName() || input.name !== input.id) {
    throw new Error("Mismatched genome identity");
  }
  // Saved coordinates and highlights depend on chromosome order as well as size.
  const chromosomes = input.chromosomes;
  if (!Array.isArray(chromosomes) || chromosomes.length !== genome._chromosomes.length ||
      !genome._chromosomes.every((chr, i) => {
        const item = chromosomes[i];
        return record(item) && item.name === chr.getName() && item.length === Number(chr.getLength());
      })) throw new Error("Incompatible chromosome map");

  const region = typeof input.defaultRegion === "string" &&
    /^(.+):(\d+)-(\d+)$/.exec(input.defaultRegion);
  const chromosome = region && genome.getChromosome(region[1]);
  if (!region || !chromosome || Number(region[2]) > Number(region[3]) ||
      Number(region[3]) === 0 || Number(region[3]) > Number(chromosome.getLength())) {
    throw new Error("Invalid default region");
  }

  checkKeys(input);
  if (!resource(input.twoBitURL) || !validBands(input.cytobands, bundled)) {
    throw new Error("Invalid sequence or cytobands");
  }
  if (!Array.isArray(input.defaultTracks) || !input.defaultTracks.every(track) ||
      !record(input.annotationTracks) || !Object.values(input.annotationTracks).every(section)) {
    throw new Error("Invalid genome tracks");
  }
  if (!record(input.publicHubData) || !Array.isArray(input.publicHubList) ||
      !input.publicHubList.every(hub)) throw new Error("Invalid public hubs");
}

/** Validate a complete replacement for a known site assembly before installing it. */
export function parseSiteGenome(input: unknown, bundled: GenomeConfig): GenomeConfig {
  validate(input, bundled);
  const config = GenomeSerializer.deserialize(input);
  if (!config.navContext.parse(config.defaultRegion)) throw new Error("Unusable default region");
  return config;
}
