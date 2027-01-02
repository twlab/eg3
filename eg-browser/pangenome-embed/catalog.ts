import { parseGenomeIndex, readGenomeJson } from "wuepgg3-track/src/genome-hub/catalog";
import { createGenArkSource } from "wuepgg3-track/src/genome-hub/genarkSource";
import type { SiteCatalog } from "../src/lib/genomeCatalog";

export const fullBrowser = "https://epigenomegateway.wustl.edu/browser/";

// This bundle has its own read-only catalog. Never register assemblies
// with a host app, read its configuration or use its URL for donor links.
export let siteCatalog: SiteCatalog | undefined;
let pending: Promise<void> | undefined;

export function prepareCatalog() {
  if (!pending) {
    pending = readGenomeJson("https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/index.json", AbortSignal.timeout(12000))
      .then(index => {
        const { hprc } = parseGenomeIndex(index);
        if (!hprc?.length) throw new Error("No donor pairs");
        const source = createGenArkSource(undefined, hprc);
        const ids = new Set(hprc.flatMap(item => item.assemblies));
        const cache = new Map<string, ReturnType<typeof source.load>>();
        siteCatalog = {
          hprc, browserUrl: fullBrowser, collections: {}, labels: {}, defaultHubId: "",
          has: id => ids.has(id), isDirectoryId: id => ids.has(id),
          async load(id) {
            if (!ids.has(id)) return null;
            let assembly = cache.get(id);
            if (!assembly) {
              assembly = source.load(id).catch(error => { cache.delete(id); throw error; });
              cache.set(id, assembly);
            }
            return assembly;
          },
        };
      }).catch(() => {
        // Loss of assay metadata must not prevent a graph comparison.
        pending = undefined;
      });
  }
  return pending;
}
