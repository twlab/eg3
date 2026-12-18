import { searchNames } from "./indexClient";
import { displayChrom, groupMatches } from "./sources";
import type { Choice, Match, Source } from "./sources";

export async function referenceGenes(genome: string, q: string, exact: boolean, signal: AbortSignal) {
  const url = new URL("https://lambda.epigenomegateway.org/v3/" + encodeURIComponent(genome) + "/genes/queryName");
  url.searchParams.set("q", q);
  url.searchParams.set(exact ? "isExact" : "getOnlyNames", "true");
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error("Gene lookup failed");
  const results = await response.json();
  if (!Array.isArray(results)) throw new Error("Invalid gene response");
  return results;
}

export interface SearchState {
  choices: Choice[];
  failed: string[];
  pending: number;
}

// A partial result is useful immediately. Don't queue the next genome's
// worth of work if the user has moved on to a different query.
export async function searchTracks(
  sources: Source[], chromosomes: object, query: string, signal: AbortSignal,
  progress: (state: SearchState) => void, downloadSignal = signal,
) {
  const byIndex = new Map<string, Source[]>();
  for (const s of sources) {
    if (!byIndex.has(s.namesUrl)) byIndex.set(s.namesUrl, []);
    byIndex.get(s.namesUrl)!.push(s);
  }
  const queue = Array.from(byIndex.entries());
  let next = 0;
  let pending = sources.length;
  const matches: Match[] = [];
  const failed: string[] = [];
  async function run() {
    while (!signal.aborted && next < queue.length) {
      const [url, owners] = queue[next++];
      try {
        const hits = await searchNames(url, query, downloadSignal);
        if (signal.aborted) return;
        for (const hit of hits) {
          const chr = displayChrom(hit.chrom, chromosomes);
          if (chr) for (const source of owners) matches.push({ hit, chr, source });
        }
      } catch {
        if (signal.aborted) return;
        failed.push(...owners.map(s => s.label));
      }
      pending -= owners.length;
      const choices = groupMatches(matches);
      for (const group of choices) {
        group.matches.sort((a, b) => a.hit.rank - b.hit.rank ||
          sources.indexOf(a.source) - sources.indexOf(b.source));
      }
      progress({ choices, failed: [...failed], pending });
    }
  }
  await Promise.all([run(), run()]);
}
