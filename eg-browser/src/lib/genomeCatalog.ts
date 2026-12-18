import {
  genomeNameToConfig,
  setSiteAssemblies,
} from "wuepgg3-track/src/models/genomes/allGenomes";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import { parseSiteGenome } from "wuepgg3-track/src/genome-hub/SiteGenome";
import { parseGenomeIndex } from "./genomeHubIndex";

export interface SiteCatalog extends Omit<ReturnType<typeof parseGenomeIndex>, "ids"> {
  has: (id: string) => boolean;
  load: (id: string) => Promise<GenomeConfig | null>;
}

// Only the standalone entry point initializes this, once before React mounts.
export let siteCatalog: SiteCatalog | undefined;

async function readJson(url: string, limit: number) {
  const response = await fetch(url, {
    cache: "no-cache",
    credentials: "omit",
    redirect: "error",
    referrerPolicy: "no-referrer",
    signal: AbortSignal.timeout(5000),
  });
  if (!response.ok || !response.body) throw new Error("Missing genome data");
  // Content-Length may describe the compressed file. Bound the decoded bytes.
  const reader = response.body.getReader();
  const decoder = new TextDecoder("utf-8", { fatal: true });
  let text = "";
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      limit -= value.byteLength;
      if (limit < 0) throw new Error("Genome data too large");
      text += decoder.decode(value, { stream: true });
    }
    return JSON.parse(text + decoder.decode());
  } finally {
    void reader.cancel().catch(() => {});
  }
}

export async function loadGenomeCatalog(url: string | null) {
  siteCatalog = undefined;
  setSiteAssemblies();
  if (!url) return;
  try {
    const { ids, ...picker } = parseGenomeIndex(await readJson(url, 8 * 1024 * 1024));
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
          request = readJson(file.href, 8 * 1024 * 1024)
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
