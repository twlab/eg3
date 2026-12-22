import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import TrackModel from "../models/TrackModel";
import { isSupportedTrackType } from "../models/trackTypes";
import type { IGenome } from "../types/genome-hub";
import GenomeSerializer from "./GenomeSerializer";
import { isSiteAssemblyId, reserved, validBandRange, validChromosomeName } from "./chromosomeValidation";
import { validSnpSearch } from "./snpSearch";

function record(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export { isSiteAssemblyId };

// TrackModel copies properties onto instances, and options and metadata are
// merged into other objects later. Reject reserved keys before either happens.
function checkKeys(value: unknown, depth = 0) {
  if (!value || typeof value !== "object") return;
  if (depth > 32) throw new Error("Genome data is too deeply nested");
  for (const [key, item] of Object.entries(value)) {
    if (reserved(key)) {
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
  if (record(options) && type.toLowerCase() === "biggenepred") {
    const { searchTrix, searchTrixIndex } = options;
    if (searchTrix !== undefined || searchTrixIndex !== undefined) {
      if (typeof searchTrix !== "string" || !resource(searchTrix)) return false;
      if (searchTrixIndex !== undefined ? !resource(searchTrixIndex)
          : !new URL(searchTrix).pathname.endsWith(".ix") || /[?#]/.test(searchTrix)) return false;
    }
  }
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

function checkTracks(value: unknown, path: string) {
  if (!Array.isArray(value)) throw new Error("Expected a track list at " + path);
  const invalid = value.findIndex(item => !track(item));
  if (invalid >= 0) throw new Error(`Invalid track at ${path}[${invalid}]`);
}

// Identify the offending group and track in a publisher's annotation file.
function checkSection(value: unknown, path: string) {
  if (Array.isArray(value) && Array.isArray(value[0])) {
    value.forEach((group, i) => checkTracks(group, `${path}[${i}]`));
  } else if (record(value)) {
    for (const [name, group] of Object.entries(value)) checkTracks(group, path + "." + name);
  } else {
    checkTracks(value, path);
  }
}

function hub(value: unknown) {
  return record(value) && typeof value.name === "string" &&
    typeof value.collection === "string" && resource(value.url) &&
    (!("numTracks" in value) || (typeof value.numTracks === "number" &&
      Number.isSafeInteger(value.numTracks) && value.numTracks >= 0)) &&
    (!("oldHubFormat" in value) || typeof value.oldHubFormat === "boolean");
}

// Standalone sites carry this small compatibility record instead of a second
// copy of every chromosome map. Only the build supplies these values.
export interface BundledIdentity {
  id: string;
  chromosomes: string;
  extraBands: string[];
  snpSearch?: GenomeConfig["snpSearch"];
}

type Reference = GenomeConfig | BundledIdentity;

function chromosomeLengths(input: unknown, bundled?: Reference) {
  const original = bundled && "genome" in bundled ? bundled.genome._chromosomes : undefined;
  if (!Array.isArray(input) || !input.length || (original && original.length !== input.length)) {
    throw new Error("Incompatible chromosome map");
  }
  const lengths = new Map<string, number>();
  let total = 0;
  for (const [i, chromosome] of input.entries()) {
    if (!record(chromosome)) throw new Error("Invalid chromosome");
    const { name, length } = chromosome;
    if (!validChromosomeName(name) || lengths.has(name) ||
        typeof length !== "number" || !Number.isSafeInteger(length) || length <= 0) {
      throw new Error("Invalid chromosome name or length");
    }
    // Existing coordinates and highlights depend on chromosome order and size.
    if (original && (name !== original[i].getName() || length !== Number(original[i].getLength()))) {
      throw new Error("Incompatible chromosome map");
    }
    total += length;
    if (!Number.isSafeInteger(total)) throw new Error("Unsafe genome length");
    lengths.set(name, length);
  }
  return lengths;
}

// Built-ins also have stains outside the custom-upload schema's enum.
function validBands(cytobands: unknown, lengths: Map<string, number>, bundled?: Reference) {
  return record(cytobands) && Object.entries(cytobands).every(([chrom, bands]) => {
    // Some older assemblies list bands for an unplaced chromosome (e.g. rn4 chrY).
    const length = lengths.get(chrom);
    if (!length && !(bundled && ("genome" in bundled
        ? bundled.cytobands?.[chrom] : bundled.extraBands.includes(chrom)))) return false;
    return Array.isArray(bands) && bands.every(band =>
      record(band) && band.chrom === chrom && typeof band.gieStain === "string" &&
      typeof band.name === "string" && validBandRange(band.chromStart, band.chromEnd, length));
  });
}

function validate(
  input: Record<string, unknown>,
  bundled?: Reference,
): asserts input is Record<string, unknown> & IGenome {
  checkKeys(input);
  const lengths = chromosomeLengths(input.chromosomes, bundled);
  const region = typeof input.defaultRegion === "string" &&
    /^(.+):(\d+)-(\d+)$/.exec(input.defaultRegion);
  const length = region && lengths.get(region[1]);
  if (!region || !length || Number(region[2]) > Number(region[3]) ||
      Number(region[3]) === 0 || Number(region[3]) > length) {
    throw new Error("Invalid default region");
  }

  const noSequence = !bundled && input.twoBitURL === "";
  if (!noSequence && !resource(input.twoBitURL)) throw new Error("Invalid twoBitURL");
  if (!validBands(input.cytobands, lengths, bundled)) throw new Error("Invalid cytobands");
  checkTracks(input.defaultTracks, "defaultTracks");
  if (!record(input.annotationTracks)) throw new Error("Invalid annotationTracks");
  for (const [name, section] of Object.entries(input.annotationTracks)) {
    checkSection(section, "annotationTracks." + name);
  }
  if (!record(input.publicHubData) || !Array.isArray(input.publicHubList) ||
      !input.publicHubList.every(hub)) throw new Error("Invalid public hubs");
}

/** Use the bundled definition when one exists, otherwise the catalog ID. */
export function parseSiteGenome(input: unknown, expected: GenomeConfig | string): GenomeConfig {
  return parseDefinition(input, typeof expected === "string" ? expected : expected.genome.getName(),
    typeof expected === "string" ? undefined : expected);
}

// Verify the same ordered (name, length) pairs as the synchronous reader.
// No site data is installed until this promise resolves.
export async function parseCatalogReplacement(input: unknown, expected: BundledIdentity) {
  const config = parseDefinition(input, expected.id, expected);
  const pairs = config.genome._chromosomes.map(c => [c.getName(), c.getLength()]);
  const bytes = new TextEncoder().encode(JSON.stringify(pairs));
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  const hex = Array.from(digest, byte => byte.toString(16).padStart(2, "0")).join("");
  if (hex !== expected.chromosomes) throw new Error("Incompatible chromosome map");
  return config;
}

function parseDefinition(input: unknown, id: string, bundled?: Reference): GenomeConfig {
  if (!isSiteAssemblyId(id) || !record(input) || input.id !== id ||
      (bundled && input.name !== id) ||
      ("name" in input && (typeof input.name !== "string" || !input.name.trim()))) {
    throw new Error("Mismatched genome identity");
  }

  // New assemblies can omit optional resources. The picker supplies display
  // names, while GenomeSerializer uses the runtime name as the stable ID.
  const data = bundled ? input : {
    defaultTracks: [{ type: "ruler", name: "Ruler" }],
    annotationTracks: {}, cytobands: {}, publicHubList: [], publicHubData: {}, twoBitURL: "",
    ...input,
    name: id,
  };
  validate(data, bundled);
  if (!validSnpSearch(data.snpSearch, id)) throw new Error("Invalid snpSearch for this assembly");
  const config = GenomeSerializer.deserialize(data);
  // A catalog may supply an indexed FASTA for a new assembly instead of
  // a 2bit source. Never fall back to another sequence when it fails.
  if (data.publicFasta !== undefined && (!config.publicFasta || config.twoBitURL)) {
    throw new Error("Invalid publicFasta. Use public file URLs and omit twoBitURL.");
  }
  // Older site catalogs predate snpSearch. Only inherit a default after the
  // full chromosome map matches the bundle. An explicit false wins.
  if (bundled && data.snpSearch === undefined) config.snpSearch = bundled.snpSearch;
  if (!config.navContext.parse(config.defaultRegion)) throw new Error("Unusable default region");
  return config;
}
