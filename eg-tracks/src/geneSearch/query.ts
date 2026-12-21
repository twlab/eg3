import { referenceGenome } from "./referenceGenome";
import { preloadNames, searchNames } from "./indexClient";
import { preloadTrix, searchTrix } from "./trix";
import { displayChrom } from "./sources";
import type { Choice, Source } from "./sources";

export async function referenceGenes(genome: string, q: string, exact: boolean, signal: AbortSignal) {
  const url = new URL("https://lambda.epigenomegateway.org/v3/" + encodeURIComponent(referenceGenome(genome)) + "/genes/queryName");
  url.searchParams.set("q", q);
  url.searchParams.set(exact ? "isExact" : "getOnlyNames", "true");
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Gene lookup failed");
  const results = await response.json();
  if (!Array.isArray(results)) throw new Error("Invalid gene response");
  return results;
}

// Only the first catalog index gets background work. A failed preload is
// retried on explicit search and never triggers a different tab or service.
export async function preloadSource(source: Source | string, signal: AbortSignal) {
  if (typeof source !== "string" && source.kind === "biggenepred") {
    await preloadTrix(source, signal);
  } else {
    await preloadNames(typeof source === "string" ? source : source.local?.names ?? source.namesUrl, signal);
  }
}

export function scheduleGeneIndex(source: Source | string) {
  const ctrl = new AbortController();
  const start = () => { void preloadSource(source, ctrl.signal).catch(() => {}); };
  if (typeof window.requestIdleCallback === "function") {
    const token = window.requestIdleCallback(start, { timeout: 1500 });
    return () => { window.cancelIdleCallback(token); ctrl.abort(); };
  }
  const token = window.setTimeout(start, 250);
  return () => { window.clearTimeout(token); ctrl.abort(); };
}

const chrOrder = new Intl.Collator(undefined, { numeric: true });

export async function searchTrack(
  source: Source, chromosomes: object, query: string, signal: AbortSignal, exactOnly = false,
): Promise<Choice[]> {
  if (source.kind === "biggenepred") return searchTrix(source, query, signal, exactOnly);
  const hits = await searchNames(source.local?.names ?? source.namesUrl, query, signal);
  const choices: Choice[] = [];
  for (const hit of hits) {
    if (exactOnly && hit.rank > 1) continue;
    const chr = displayChrom(hit.chrom, chromosomes);
    if (chr) choices.push({ symbol: hit.symbol, rank: hit.rank, match: { hit, chr, source } });
  }
  return choices.sort((a, b) => a.rank - b.rank || a.symbol.localeCompare(b.symbol) ||
    chrOrder.compare(a.match!.chr, b.match!.chr) || a.match!.hit.start - b.match!.hit.start);
}
