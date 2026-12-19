import { genomeNameToConfig } from "wuepgg3-track/src/models/genomes/allGenomes";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import GenomeSerializer from "wuepgg3-track/src/genome-hub/GenomeSerializer";
import {
  parseCatalogReplacement, parseSiteGenome, type BundledIdentity,
} from "wuepgg3-track/src/genome-hub/SiteGenome";

type Asset = Omit<BundledIdentity, "id"> & { file: string };
declare const __BUNDLED_GENOMES__: Record<string, Asset>;
const assets = new Map<string, Asset>(Object.entries(
  typeof __BUNDLED_GENOMES__ === "undefined" ? {} : __BUNDLED_GENOMES__,
));
const pending = new Map<string, Promise<GenomeConfig | null>>();

export function isBundledGenome(id: string) {
  return typeof id === "string" && (assets.has(id) || !!genomeNameToConfig[id]);
}

// Local paths are fixed by the build. A session can only select an ID.
export async function loadBundledGenome(id: string): Promise<GenomeConfig | null> {
  if (typeof id !== "string") return null;
  if (genomeNameToConfig[id]) return genomeNameToConfig[id];
  const asset = assets.get(id);
  if (!asset) return null;
  let request = pending.get(id);
  if (!request) {
    const url = new URL(import.meta.env.BASE_URL + asset.file, window.location.href);
    request = fetch(url, { mode: "same-origin", redirect: "error", signal: AbortSignal.timeout(30000) })
      .then(response => {
        if (!response.ok) throw new Error("Missing local genome file");
        return response.json();
      })
      .then(async data => {
        // The build verifies every local asset with the synchronous parser.
        const genome = data as Parameters<typeof GenomeSerializer.deserialize>[0];
        if (genome.id !== id || genome.name !== id) throw new Error("Unexpected assembly ID");
        const config = globalThis.crypto?.subtle
          ? await parseCatalogReplacement(genome, { id, ...asset })
          : GenomeSerializer.deserialize(genome);
        genomeNameToConfig[id] = config;
        return config;
      })
      .catch(error => {
        console.warn(`Could not load bundled genome ${id}.`, error);
        return null;
      })
      .finally(() => pending.delete(id));
    pending.set(id, request);
  }
  return request;
}

export async function parseCatalogGenome(data: unknown, id: string) {
  const asset = assets.get(id);
  if (asset && globalThis.crypto?.subtle) {
    return parseCatalogReplacement(data, { id, ...asset });
  }
  // HTTP mirrors without Web Crypto can compare the full local map directly.
  if (!isBundledGenome(id)) return parseSiteGenome(data, id);
  const config = await loadBundledGenome(id);
  if (!config) throw new Error("Missing local chromosome map");
  return parseSiteGenome(data, config);
}
