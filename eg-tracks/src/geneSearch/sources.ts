import { referenceGenome } from "./referenceGenome";
import type { ITrackModel } from "../types/track-container";
import type { NameHit } from "./names";

export function isRefBed(track: Partial<ITrackModel>) {
  const type = track.type || track.filetype;
  return typeof type === "string" && type.toLowerCase() === "refbed";
}

export function isBigGenePred(track: Partial<ITrackModel>) {
  const type = track.type || track.filetype;
  return typeof type === "string" && type.toLowerCase() === "biggenepred";
}

export interface Source {
  kind?: "biggenepred";
  label: string;
  url: string;
  indexUrl: string;
  namesUrl: string;
  local?: { data: File; index: File; names: File };
}

// File names can repeat across folders or builds. These opaque keys are only
// for tab identity and the worker cache. They never go on the track or network.
let nextLocalId = 0;
const localKeys = new WeakMap<File, string>();
export function localFileKey(file: File) {
  let key = localKeys.get(file);
  if (!key) {
    key = "local:" + ++nextLocalId;
    localKeys.set(file, key);
  }
  return key;
}

function localRefBed({ fileObj, files }: Partial<ITrackModel>) {
  // A restored session has plain placeholders instead of live files.
  if (typeof File === "undefined" || !(fileObj instanceof File) ||
      !Array.isArray(files) || files.length !== 3) return;
  const [data, index, names] = files;
  if (fileObj !== data || !(index instanceof File) || !(names instanceof File) ||
      index.name !== data.name + ".tbi" || names.name !== data.name + ".names.tsv.gz") return;
  return {
    url: localFileKey(data), indexUrl: localFileKey(index), namesUrl: localFileKey(names),
    local: { data, index, names },
  };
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
  if (!hub) return track;
  if (isBigGenePred(track)) {
    const options = { ...track.options };
    for (const key of ["searchTrix", "searchTrixIndex"]) {
      if (options[key]) options[key] = webUrl(options[key], hub) ?? options[key];
    }
    return { ...track, url: webUrl(track.url, hub) ?? track.url, options };
  }
  if (!isRefBed(track)) return track;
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

// Use the same canonical cache keys for tab discovery and track reloads.
export function refBedUrls(track: Partial<ITrackModel>) {
  if (!isRefBed(track) || track.isText) return;
  if (track.fileObj) return localRefBed(track);
  const url = webUrl(track.url);
  const namesUrl = webUrl(track.options?.searchIndex);
  if (!url || !namesUrl) return;
  return { url, indexUrl: webUrl(track.indexUrl) || url + ".tbi", namesUrl };
}

export function geneSearchUrls(track: Partial<ITrackModel>): Omit<Source, "label"> | undefined {
  if (!isBigGenePred(track)) return refBedUrls(track);
  if (track.isText || track.fileObj) return;
  const url = webUrl(track.url);
  const namesUrl = webUrl(track.options?.searchTrix);
  if (!url || !namesUrl) return;
  const override = track.options?.searchTrixIndex;
  const indexUrl = override !== undefined ? webUrl(override)
    : new URL(namesUrl).pathname.endsWith(".ix") && !/[?#]/.test(namesUrl) ? namesUrl + "x" : undefined;
  if (indexUrl) return { kind: "biggenepred", url, namesUrl, indexUrl };
}

function matchesGenome(track: Partial<ITrackModel>, genome: string, genomeId?: string) {
  const assembly = track.metadata?.genome || track.genome;
  return !assembly || assembly === genome || assembly === genomeId;
}

export function searchSources(tracks: Partial<ITrackModel>[], genome: string, genomeId?: string): Source[] {
  const sources: Source[] = [];
  const seen = new Set<string>();
  const labels = new Map<string, number>();
  for (const track of tracks) {
    if (!matchesGenome(track, genome, genomeId)) continue;
    const urls = geneSearchUrls(track);
    if (!urls) continue;
    const { url, indexUrl, namesUrl } = urls;
    const key = JSON.stringify([urls.kind, url, indexUrl, namesUrl]);
    if (seen.has(key)) continue;
    seen.add(key);
    const name = String(track.options?.label || track.label || track.name || (urls.kind ? "bigGenePred" : "refBed"));
    const n = (labels.get(name) ?? 0) + 1;
    labels.set(name, n);
    sources.push({ ...urls, label: n > 1 ? name + " (" + n + ")" : name });
  }
  return sources;
}

export interface Match {
  source: Source;
  hit: NameHit;
  // Keep the native contig for Tabix. Display and navigate on the assembly's name.
  chr: string;
}

export interface TrixMatch {
  source: Source;
  ids: string[];
}

export interface Choice {
  trix?: TrixMatch;
  symbol: string;
  rank: number;
  match?: Match;
}

export interface SearchTab {
  label: string;
  source?: Source;
}

// Annotation groups can be arrays, nested arrays or named subgroups. Stop
// at each track so its options and metadata never become search sources.
function catalogTracks(catalog: unknown): Partial<ITrackModel>[] {
  if (!catalog || typeof catalog !== "object") return [];
  if ("filetype" in catalog || "type" in catalog) return [catalog as Partial<ITrackModel>];
  return Object.values(catalog).flatMap(catalogTracks);
}

export function preferredGeneSource(catalog: unknown, genome: string, genomeId?: string) {
  return searchSources(catalogTracks(catalog), genome, genomeId)[0];
}

export function preferredGeneIndex(catalog: unknown, genome: string, genomeId?: string) {
  return preferredGeneSource(catalog, genome, genomeId)?.namesUrl;
}

export function geneSearchTabs(
  catalog: unknown, tracks: ITrackModel[], genome: string, genomeId?: string, customGenome = false,
  defaultTracks: Partial<ITrackModel>[] = [],
): SearchTab[] {
  const configured = catalogTracks(catalog);
  const tabs: SearchTab[] = searchSources([...configured, ...tracks], genome, genomeId)
    .map(source => ({ label: source.label, source }));
  // A built-in assembly alone does not imply that the reference service
  // has gene data. Check the configuration locally without probing Lambda.
  function isReference(track: Partial<ITrackModel> & { apiConfig?: { genome?: string } }) {
    const type = track.type || track.filetype;
    const apiGenome = track.apiConfig?.genome;
    return typeof type === "string" && type.toLowerCase() === "geneannotation" &&
      matchesGenome(track, genome, genomeId) && (!apiGenome || apiGenome === genome || apiGenome === referenceGenome(genome));
  }
  if (!customGenome && (configured.some(isReference) || defaultTracks.some(isReference) || tracks.some(isReference))) {
    // A user-added file does not override an existing reference default.
    const reference = { label: "Reference genes" };
    if (searchSources(configured, genome, genomeId).length) tabs.push(reference);
    else tabs.unshift(reference);
  }
  return tabs;
}

export function displayChrom(chrom: string, chromosomes: object) {
  const bare = chrom.startsWith("chr") ? chrom.slice(3) : chrom;
  const aliases = [chrom, "chr" + bare, bare];
  if (bare === "M" || bare === "MT") aliases.push("chrM", "MT", "M", "chrMT");
  return aliases.find((name) => Object.prototype.hasOwnProperty.call(chromosomes, name));
}

// A tab change while comparing transcripts can retain the selected locus
// only if the new annotation has one unambiguous overlapping counterpart.
export function sameLocus(previous: Match, choices: Choice[]) {
  const { chr, hit } = previous;
  const matches = choices.filter(({ match }) => match && match.chr === chr &&
    match.hit.symbol.toLowerCase() === hit.symbol.toLowerCase() &&
    match.hit.strand === hit.strand && match.hit.start < hit.end && match.hit.end > hit.start);
  return matches.length === 1 ? matches[0] : undefined;
}

export function position(chr: string, start: number, end: number) {
  return chr + ":" + (start + 1) + "-" + end;
}
