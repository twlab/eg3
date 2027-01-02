import { setSiteAssemblies } from "wuepgg3-track/src/models/genomes/allGenomes";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import { isBundledGenome, loadBundledGenome, parseCatalogGenome } from "./bundledGenomes";
import { readGenomeJson } from "wuepgg3-track/src/genome-hub/catalog";
import { createGenArkSource } from "wuepgg3-track/src/genome-hub/genarkSource";
import { isGenArkId } from "wuepgg3-track/src/genome-hub/genark.mjs";
import { parseGenomeIndex } from "./genomeHubIndex";

export interface SiteCatalog extends Omit<ReturnType<typeof parseGenomeIndex>, "ids" | "ucscGenArk"> {
  browserUrl?: string;
  genArk?: ReturnType<typeof createGenArkSource>;
  has: (id: string) => boolean;
  isDirectoryId: (id: string) => boolean;
  load: (id: string) => Promise<GenomeConfig | null>;
}

// Only the standalone entry point initializes this, once before React mounts.
export let siteCatalog: SiteCatalog | undefined;
export const bundledCatalog = { load: loadBundledGenome };

export function hasSiteGenome(id: string) {
  return isBundledGenome(id) || !!siteCatalog?.has(id);
}

export function loadSiteGenome(id: string) {
  return (siteCatalog ?? bundledCatalog).load(id);
}

export const HPRC_COLLECTION = "remote:hprc";

// An export from before the customGenome flag may carry its own map.
// Enabling GenArk must not reinterpret that upload as a UCSC assembly.
export function isCustomSessionGenome(id: string, view: { customGenome?: unknown; chromosomes?: unknown }) {
  return Boolean(view.customGenome ?? (
    Array.isArray(view.chromosomes) && view.chromosomes.length && siteCatalog?.isDirectoryId(id)
  ));
}

export async function loadGenomeCatalog(url: string | null) {
  siteCatalog = undefined;
  setSiteAssemblies();
  if (!url) return;
  try {
    const { ids, ucscGenArk, ...picker } = parseGenomeIndex(await readGenomeJson(url));
    const genArk = ucscGenArk ? createGenArkSource(undefined, picker.hprc) : undefined;
    if (picker.hprc) {
      picker.collections[HPRC_COLLECTION] = picker.hprc;
      picker.labels[HPRC_COLLECTION] = "HPRC Pangenome";
    }
    // A cold Share link can request a directory lookup. The source checks
    // membership before using an accession to construct either metadata URL.
    const isDirectoryId = (id: string) => !!genArk && isGenArkId(id) && !ids.has(id) && !isBundledGenome(id);
    const installed = new Map<string, GenomeConfig>();
    const requests = new Map<string, Promise<GenomeConfig | null>>();
    setSiteAssemblies(installed);
    siteCatalog = {
      ...picker,
      genArk,
      isDirectoryId,
      has: id => ids.has(id) || isDirectoryId(id),
      async load(id) {
        if (typeof id !== "string") return null;
        // A curated entry always wins, including when its file is unavailable.
        if (!ids.has(id) && !isDirectoryId(id)) return loadBundledGenome(id);
        let request = requests.get(id);
        if (!request) {
          const assembly = ids.has(id)
            ? readGenomeJson(new URL(encodeURIComponent(id) + ".json", url).href)
                .then(data => parseCatalogGenome(data, id))
            : genArk!.load(id);
          request = assembly
            .then(config => {
              installed.set(id, config);
              return config;
            })
            .catch(async error => {
              const bundled = await loadBundledGenome(id);
              if (bundled) {
                console.warn(`Using bundled ${id} because its genome file failed to load or validate.`, error);
                return bundled;
              }
              // Keep a failed new assembly retryable. Do not substitute an
              // unrelated custom genome or another assembly of the species.
              requests.delete(id);
              console.warn(`Could not load genome ${id}.`, error);
              return null;
            });
          requests.set(id, request);
        }
        return request;
      },
    };
  } catch (error) {
    console.warn("Using bundled genomes because the site catalog failed to load or validate.", error);
  }
}
