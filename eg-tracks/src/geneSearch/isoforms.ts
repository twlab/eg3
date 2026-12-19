import { TabixIndexedFile } from "@gmod/tabix";
import { RemoteFile } from "generic-filehandle";
import type { ITrackModel } from "../types/track-container";
import type Gene from "../models/Gene";
import { fromLocus } from "./refBed";
import { invalidateTrix } from "./trix";
import { geneReader } from "./bigGenePredIsoforms";
import { invalidateNames, notifyIndexReload } from "./indexClient";
import { geneSearchUrls, type Match, type Source } from "./sources";

// Separate from the renderer's downsampled view. Only open the chosen
// track, and retire old readers so many files don't retain chunk caches.
const readers = new Map<string, TabixIndexedFile>();
function reader(url: string, indexUrl: string, reload = false) {
  const key = JSON.stringify([url, indexUrl]);
  const overrides = { cache: (reload ? "reload" : "default") as RequestCache };
  const tabix = (!reload && readers.get(key)) || new TabixIndexedFile({
    filehandle: new RemoteFile(url, { overrides }),
    tbiFilehandle: new RemoteFile(indexUrl, { overrides }),
  });
  readers.delete(key);
  readers.set(key, tabix);
  if (readers.size > 3) readers.delete(readers.keys().next().value!);
  return tabix;
}

export function reloadRefBed(track: ITrackModel) {
  const urls = geneSearchUrls(track);
  if (urls) reloadGeneSearch(urls);
}

export function reloadGeneSearch(source: Omit<Source, "label">) {
  const { url, indexUrl, namesUrl } = source;
  if (source.kind === "biggenepred") {
    geneReader(url, true);
    invalidateTrix(source);
    notifyIndexReload(namesUrl);
    return;
  }
  reader(url, indexUrl, true);
  invalidateNames(namesUrl);
}

export async function loadIsoforms(match: Match, signal: AbortSignal) {
  const { source, hit } = match;
  const genes: Gene[] = [];
  signal.throwIfAborted();
  const tabix = reader(source.url, source.indexUrl);
  // Tabix shares the first index parse across lookups. A canceled selection
  // must not abort that parse for a second panel or a Strict Mode remount.
  await tabix.getMetadata();
  signal.throwIfAborted();
  await tabix.getLines(hit.chrom, hit.start, hit.end, {
    signal,
    lineCallback(line) {
      const gene = fromLocus(line, match);
      if (gene) genes.push(gene);
    },
  });
  const priority = (g: Gene) => g.id?.toLowerCase() === hit.matched.toLowerCase() ? 0 : 1;
  return genes.sort((a, b) => priority(a) - priority(b) || a.locus.start - b.locus.start ||
    b.locus.end - a.locus.end);
}
