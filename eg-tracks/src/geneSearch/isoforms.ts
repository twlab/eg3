import { TabixIndexedFile } from "@gmod/tabix";
import { BlobFile } from "generic-filehandle";
import { openRemoteTabix } from "../getRemoteData/remoteTabix";
import type { ITrackModel } from "../types/track-container";
import type Gene from "../models/Gene";
import { fromLocus, matchesTranscript } from "./refBed";
import { invalidateTrix } from "./trix";
import { geneReader } from "./bigGenePredIsoforms";
import { invalidateNames, notifyIndexReload } from "./indexClient";
import { geneSearchUrls, type Match, type Source } from "./sources";

// Separate from the renderer's downsampled view. Only open the chosen
// track, and retire old readers so many files don't retain chunk caches.
const readers = new Map<string, TabixIndexedFile>();
const localReaders = new WeakMap<File, { index: File; tabix: TabixIndexedFile }>();
function reader({ url, indexUrl, local }: Omit<Source, "label">, reload = false) {
  // No global list retains local files when a track goes away.
  if (local) {
    const { data, index } = local;
    const cached = localReaders.get(data);
    if (!reload && cached?.index === index) return cached.tabix;
    const tabix = new TabixIndexedFile({
      filehandle: new BlobFile(data), tbiFilehandle: new BlobFile(index),
    });
    localReaders.set(data, { index, tabix });
    return tabix;
  }
  const key = JSON.stringify([url, indexUrl]);
  const tabix = (!reload && readers.get(key)) ||
    openRemoteTabix(url, indexUrl, reload ? "reload" : "default", "refbed");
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
  const { url, namesUrl } = source;
  if (source.kind === "biggenepred") {
    geneReader(url, true);
    invalidateTrix(source);
    notifyIndexReload(namesUrl);
    return;
  }
  reader(source, true);
  invalidateNames(namesUrl);
}

export async function loadIsoforms(match: Match, signal: AbortSignal) {
  const { source, hit } = match;
  const genes: Gene[] = [];
  signal.throwIfAborted();
  const tabix = reader(source);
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
  const matching = new Set(genes.filter(gene => matchesTranscript(gene, hit.matched)));
  const priority = (g: Gene) => matching.has(g) ? 0 : 1;
  return genes.sort((a, b) => priority(a) - priority(b) || a.locus.start - b.locus.start ||
    b.locus.end - a.locus.end);
}
