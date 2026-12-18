import type { ITrackModel } from "../types/track-container";
import type { NameHit } from "./names";

const chrOrder = new Intl.Collator(undefined, { numeric: true });

export interface Source {
  label: string;
  url: string;
  indexUrl: string;
  namesUrl: string;
}

function webUrl(value: unknown, base?: string) {
  if (typeof value !== "string" || !value.trim()) return;
  try {
    const u = new URL(value, base);
    if (/^https?:$/.test(u.protocol) && !u.username && !u.password) return u.href;
  } catch {
    // A bad optional index must not prevent the other tracks from loading.
  }
}

// Resolve the names and coordinate indexes relative to the hub, even when
// the data itself lives in a different directory or bucket.
export function resolveRefBedUrls(track: ITrackModel, hub: string): ITrackModel {
  if (track.type?.toLowerCase() !== "refbed" || !hub) return track;
  const searchIndex = track.options?.searchIndex;
  return {
    ...track,
    url: webUrl(track.url, hub) ?? track.url,
    ...(track.indexUrl && { indexUrl: webUrl(track.indexUrl, hub) ?? track.indexUrl }),
    ...(searchIndex && {
      options: { ...track.options, searchIndex: webUrl(searchIndex, hub) ?? searchIndex },
    }),
  };
}

export function searchSources(tracks: ITrackModel[], genome: string, genomeId?: string): Source[] {
  const sources: Source[] = [];
  const seen = new Set<string>();
  const labels = new Map<string, number>();
  for (const track of tracks) {
    if (track.type?.toLowerCase() !== "refbed" || track.isText || track.fileObj) continue;
    const assembly = track.metadata?.genome || track.genome;
    if (assembly && assembly !== genome && assembly !== genomeId) continue;
    const url = webUrl(track.url);
    const namesUrl = webUrl(track.options?.searchIndex);
    if (!url || !namesUrl) continue;
    const indexUrl = webUrl(track.indexUrl) || url + ".tbi";
    const key = JSON.stringify([url, indexUrl, namesUrl]);
    if (seen.has(key)) continue;
    seen.add(key);
    const name = String(track.options?.label || track.label || track.name || "refBed");
    const n = (labels.get(name) ?? 0) + 1;
    labels.set(name, n);
    sources.push({ url, indexUrl, namesUrl, label: n > 1 ? name + " (" + n + ")" : name });
  }
  return sources;
}

export interface Match {
  source: Source;
  hit: NameHit;
  // Keep the native contig for Tabix. Display and navigate on the assembly's name.
  chr: string;
}

export interface Choice {
  symbol: string;
  rank: number;
  chr?: string;
  start?: number;
  end?: number;
  matches: Match[];
}

export function displayChrom(chrom: string, chromosomes: object) {
  const bare = chrom.startsWith("chr") ? chrom.slice(3) : chrom;
  const aliases = [chrom, "chr" + bare, bare];
  if (bare === "M" || bare === "MT") aliases.push("chrM", "MT", "M", "chrMT");
  return aliases.find((name) => Object.prototype.hasOwnProperty.call(chromosomes, name));
}

// Merge overlapping loci across sources, never across chromosomes or strands.
// Two independent genes in the same source must remain independently selectable.
export function groupMatches(matches: Match[]): Choice[] {
  const bins = new Map<string, Match[]>();
  for (const item of matches) {
    const key = JSON.stringify([item.hit.symbol.toLowerCase(), item.chr, item.hit.strand]);
    if (!bins.has(key)) bins.set(key, []);
    bins.get(key)!.push(item);
  }
  const choices: Choice[] = [];
  for (const bin of bins.values()) {
    let active: Choice[] = [];
    for (const item of bin.sort((a, b) => a.hit.start - b.hit.start)) {
      const { hit, chr } = item;
      // Only overlapping groups can absorb a hit. Don't repeatedly scan
      // hundreds of earlier, disjoint loci of the same symbol.
      active = active.filter(candidate => candidate.end! > hit.start);
      const locus = active.find(candidate => !candidate.matches.some(m => m.source === item.source));
      if (locus) {
        locus.matches.push(item);
        locus.end = Math.max(locus.end!, hit.end);
        locus.rank = Math.min(locus.rank, hit.rank);
      } else {
        const group = { symbol: hit.symbol, start: hit.start, end: hit.end, rank: hit.rank, chr, matches: [item] };
        active.push(group);
        choices.push(group);
      }
    }
  }
  // A typo hint from one source cannot displace a real match from another.
  const valid = choices.some(c => c.rank < 4) ? choices.filter(c => c.rank < 4) : choices;
  return valid.sort((a, b) => a.rank - b.rank || a.symbol.localeCompare(b.symbol) ||
    chrOrder.compare(a.chr!, b.chr!) || a.start! - b.start!);
}

export function position(chr: string, start: number, end: number) {
  return chr + ":" + (start + 1) + "-" + end;
}
