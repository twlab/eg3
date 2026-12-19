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
  /** Serialized site assembly. This takes precedence over all catalog requests. */
  customGenome?: unknown;
  signal?: AbortSignal;
}

function publicCatalog(value: string) {
  const url = new URL(value, globalThis.document?.baseURI);
  const local = url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if ((!local && url.protocol !== "https:") || !url.pathname.endsWith("/index.json") ||
      url.username || url.password || /[?#]/.test(url.href)) {
    throw new Error("Use a public HTTPS genome catalog ending in /index.json");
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
  genomeName: string,
  { catalogUrl = DEFAULT_CATALOG_URL, customGenome, signal }: AssemblyOptions = {},
): Promise<GenomeConfig> {
  signal?.throwIfAborted();
  if (!isSiteAssemblyId(genomeName)) throw new Error("Invalid genome name");
  if (customGenome !== undefined) return parseSiteGenome(customGenome, genomeName);

  const index = publicCatalog(catalogUrl);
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
