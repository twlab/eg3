import {
  genomeNameToConfig,
  setSiteAssemblies,
} from "wuepgg3-track/src/models/genomes/allGenomes";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import { parseSiteGenome } from "wuepgg3-track/src/genome-hub/SiteGenome";
import { readGenomeJson } from "wuepgg3-track/src/genome-hub/catalog";
import { parseGenomeIndex } from "./genomeHubIndex";

export interface SiteCatalog extends Omit<ReturnType<typeof parseGenomeIndex>, "ids"> {
  has: (id: string) => boolean;
  load: (id: string) => Promise<GenomeConfig | null>;
}

// Only the standalone entry point initializes this, once before React mounts.
export let siteCatalog: SiteCatalog | undefined;

export async function loadGenomeCatalog(url: string | null) {
  siteCatalog = undefined;
  setSiteAssemblies();
  if (!url) return;
  try {
    const { ids, ...picker } = parseGenomeIndex(await readGenomeJson(url));
    const installed = new Map<string, GenomeConfig>();
    const requests = new Map<string, Promise<GenomeConfig | null>>();
    setSiteAssemblies(installed);
    siteCatalog = {
      ...picker,
      has: id => ids.has(id),
      async load(id) {
        if (typeof id !== "string") return null;
        const bundled = genomeNameToConfig[id];
        // Keep old links to bundled genomes working even on a curated mirror.
        // Never turn an unlisted query parameter or session ID into a URL.
        if (!ids.has(id)) return bundled ?? null;
        let request = requests.get(id);
        if (!request) {
          const file = new URL(encodeURIComponent(id) + ".json", url);
          request = readGenomeJson(file.href)
            .then(data => {
              const config = parseSiteGenome(data, bundled ?? id);
              if (!bundled) installed.set(id, config);
              return config;
            })
            .catch(error => {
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
