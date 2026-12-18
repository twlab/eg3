import {
  allDefaultGenomeCollections,
  getGenomeConfig,
} from "wuepgg3-track/src/models/genomes/allGenomes";
import type { GenomeConfig } from "wuepgg3-track/src/models/genomes/GenomeConfig";
import { parseSiteGenome } from "wuepgg3-track/src/genome-hub/SiteGenome";

type Collections = typeof allDefaultGenomeCollections;

export interface SiteCatalog {
  collections: Collections;
  load: (id: string) => Promise<GenomeConfig | null>;
}

// Only the standalone entry point initializes this, once before React mounts.
// Keep the built-in registry intact for local and embedded use.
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

// This first format allows reordering and relabeling the existing assemblies.
// A partial index must never silently remove genomes from the picker.
function validateIndex(index: { schemaVersion: number; collections: Collections }) {
  const keys = Object.keys(allDefaultGenomeCollections);
  const groups = index?.collections;
  if (index?.schemaVersion !== 1 || !groups || Object.keys(groups).length !== keys.length) {
    throw new Error("Unknown genome catalog format");
  }
  const ids = new Set(Object.values(allDefaultGenomeCollections).flatMap(
    group => group.flatMap(species => species.assemblies),
  ));
  const remaining = new Set(ids);
  for (const key of keys) {
    const group = groups[key as keyof Collections];
    if (!Array.isArray(group) || !group.length) throw new Error("Missing collection");
    for (const { name, logoUrl, color, assemblies } of group) {
      if (typeof name !== "string" || !name.trim() || typeof color !== "string" ||
          typeof logoUrl !== "string" || !logoUrl.startsWith("https://") ||
          new URL(logoUrl).protocol !== "https:" ||
          !Array.isArray(assemblies) || !assemblies.length ||
          !assemblies.every(id => remaining.delete(id))) {
        throw new Error("Invalid species or assembly");
      }
    }
  }
  if (remaining.size) throw new Error("Missing assembly");
  return ids;
}

export async function loadGenomeCatalog(url: string | null) {
  siteCatalog = undefined;
  if (!url) return;
  try {
    const index = await readJson(url, 256 * 1024);
    const ids = validateIndex(index);
    // Share each in-flight request and its result for this page only. New
    // page loads revalidate the same URLs, even if they have a long max-age.
    const requests = new Map<string, Promise<GenomeConfig>>();
    siteCatalog = {
      collections: index.collections,
      async load(id) {
        if (!ids.has(id)) return null;
        let request = requests.get(id);
        if (!request) {
          const bundled = getGenomeConfig(id)!;
          const file = new URL(encodeURIComponent(id) + ".json", url);
          request = readJson(file.href, 8 * 1024 * 1024)
            .then(data => parseSiteGenome(data, bundled))
            .catch(error => {
              console.warn(`Using bundled ${id} because its genome file failed to load or validate.`, error);
              return bundled;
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
