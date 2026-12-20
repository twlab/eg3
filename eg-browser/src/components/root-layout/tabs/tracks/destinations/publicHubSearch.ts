import type { ITrackModel } from "wuepgg3-track";
import type { UcscHub } from "@/lib/ucscPublicHubs";
import type { PublicHub } from "./useHubAssemblies";

export type LoadedTrack = ITrackModel & { datahub?: string };

// Hub metadata can be a hierarchy of arrays or objects such as { name, id }.
function text(value: unknown): string {
  if (value == null) return "";
  if (Array.isArray(value)) return value.map(text).join(" ");
  if (typeof value === "object") return text(Object.values(value));
  return String(value).toLowerCase();
}

function matchWords(query: string) {
  const words = query.toLowerCase().trim().split(/\s+/);
  return (fields: string) => words.every(word => fields.includes(word));
}

export function searchHubs(hubs: PublicHub[], query: string) {
  if (!query.trim()) return hubs;
  const matches = matchWords(query);
  return hubs.filter(hub => matches(text([hub.name, hub.genome, hub.collection, hub.url, hub.description])));
}

export function searchUcscHubs(hubs: UcscHub[], genomes: string[], query: string, currentOnly = true) {
  const matches = matchWords(query);
  const eligible = hubs.filter(hub => matches(text([
    hub.name, hub.description, hub.url, hub.genomes,
  ]))).sort((a, b) => a.name.localeCompare(b.name));
  const sections = genomes.map(genome => ({
    genome, hubs: eligible.filter(hub => hub.genomes.includes(genome)),
  }));
  if (!currentOnly) sections.push({
    genome: "", hubs: eligible.filter(hub => !genomes.some(id => hub.genomes.includes(id))),
  });
  return sections.filter(section => section.hubs.length);
}

export function trackGenome(track: LoadedTrack, fallback: string) {
  return track.metadata?.genome || track.querygenome || track.genome || fallback;
}

export function trackKey(track: LoadedTrack, fallback: string) {
  return JSON.stringify([trackGenome(track, fallback), track.url || [track.type, track.name]]);
}

// Build only after typing in Loaded tracks. Multiple hubs may list the same
// file with different labels, so match each listing before removing duplicates.
export function indexLoadedTracks(tracks: LoadedTrack[], genome: string) {
  const fields = tracks.map(track => text([
    track.name, track.label, track.options?.label, track.type, track.filetype,
    track.datahub, trackGenome(track, genome), track.metadata,
  ]));
  return (query: string) => {
    const matches = matchWords(query);
    const seen = new Set<string>();
    return tracks.filter((track, index) => {
      if (!matches(fields[index])) return false;
      const key = trackKey(track, genome);
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  };
}
