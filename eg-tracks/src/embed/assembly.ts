import { parseGenomeIndex, readGenomeJson } from "../genome-hub/catalog";
import { createGenArkSource } from "../genome-hub/genarkSource";
import { isGenArkId } from "../genome-hub/genark.mjs";
import { isSiteAssemblyId, parseSiteGenome } from "../genome-hub/SiteGenome";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import type { IGenome } from "../types/genome-hub";

export const DEFAULT_CATALOG_URL =
  "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json";

export interface AssemblyOptions {
  catalogUrl?: string;
  /** A single exported assembly file, bypassing the catalog and GenArk. */
  genomeUrl?: string;
  /** Serialized site assembly. This takes precedence over all catalog requests. */
  customGenome?: unknown;
  signal?: AbortSignal;
}

function publicGenomeUrl(value: string, suffix: ".json" | "/index.json") {
  const invalid = () => new Error(`Use a public HTTPS genome URL ending in ${suffix}`);
  if (typeof value !== "string" || !value.trim()) throw invalid();
  let url: URL;
  try {
    url = new URL(value, globalThis.document?.baseURI);
  } catch {
    throw invalid(); // URL parser errors may include private credentials.
  }
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || !url.pathname.endsWith(suffix) ||
      url.username || url.password || /[?#]/.test(url.href)) {
    throw invalid();
  }
  return url;
}

function normalizeCatalogDefaults(data: unknown, id: string) {
  if (!data || typeof data !== "object") return;
  const definition = data as Partial<IGenome>;
  // Seven legacy defaults use :0- for the first base. Match the site's
  // interpretation while keeping the viewer's input strictly one-based.
  if (typeof definition.defaultRegion === "string") {
    definition.defaultRegion = definition.defaultRegion.replace(/:0-/, ":1-");
  }

  // Two legacy files include bands with no corresponding chromosome. The full
  // app verifies them against bundled bands. Here they can never be displayed.
  const orphan = id === "rn4" ? "chrY" : id === "panTro5" ? "chrM" : undefined;
  if (!orphan) return;
  const { chromosomes, cytobands } = definition;
  if (Array.isArray(chromosomes) && !chromosomes.some(c => c?.name === orphan) &&
      cytobands && typeof cytobands === "object") {
    delete cytobands[orphan];
  }
}

/** Resolve one assembly without registering it globally or loading the full genome picker. */
export async function loadAssembly(
  genomeName: string | undefined,
  { catalogUrl, genomeUrl, customGenome, signal }: AssemblyOptions = {},
): Promise<GenomeConfig> {
  signal?.throwIfAborted();
  if (genomeUrl !== undefined) {
    if (catalogUrl !== undefined || customGenome !== undefined) {
      throw new Error("Do not combine genomeUrl with catalogUrl or customGenome");
    }
    if (genomeName !== undefined && !isSiteAssemblyId(genomeName)) throw new Error("Invalid genome name");
    const file = publicGenomeUrl(genomeUrl, ".json");
    const data = await readGenomeJson(file.href, signal);
    signal?.throwIfAborted();
    // The exported ID, not the filename or display label, identifies the assembly.
    if (!data || typeof data !== "object" || !("id" in data) || !isSiteAssemblyId(data.id)) {
      throw new Error("Expected an assembly JSON file with a valid id");
    }
    return parseSiteGenome(data, genomeName ?? data.id);
  }

  if (!isSiteAssemblyId(genomeName)) throw new Error("Invalid genome name");
  if (customGenome !== undefined) return parseSiteGenome(customGenome, genomeName);

  const index = publicGenomeUrl(catalogUrl === undefined ? DEFAULT_CATALOG_URL : catalogUrl, "/index.json");
  const { ids, ucscGenArk, hprc } = parseGenomeIndex(await readGenomeJson(index.href, signal));
  signal?.throwIfAborted();
  if (!ids.has(genomeName)) {
    if (ucscGenArk && isGenArkId(genomeName)) return createGenArkSource(signal, hprc).load(genomeName);
    throw new Error(`Genome ${genomeName} is absent from the catalog`);
  }

  const file = new URL(encodeURIComponent(genomeName) + ".json", index);
  const data = await readGenomeJson(file.href, signal);
  signal?.throwIfAborted();
  normalizeCatalogDefaults(data, genomeName);
  return parseSiteGenome(data, genomeName);
}
