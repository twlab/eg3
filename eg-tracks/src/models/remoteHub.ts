import JSON5 from "json5";
import { resolveRefBedUrls } from "../geneSearch/sources";
import type { ITrackModel } from "../types/track-container";
import { mapUrl } from "./TrackModel";

export type HubTrack = ITrackModel & { showOnHubLoad?: boolean };

function webUrl(path: string, base: string) {
  const url = new URL(mapUrl(path) ?? path, base);
  if (!/^https?:$/.test(url.protocol) || url.username || url.password) {
    throw new Error("Expected an HTTP or HTTPS URL.");
  }
  return url.href;
}

function readTrack(value: unknown, base: string): HubTrack {
  const track = value as HubTrack;
  const type = track?.type || track?.filetype;
  if (typeof type !== "string" || !type.trim()) throw new Error("Missing track type.");

  const resolved = {
    ...resolveRefBedUrls(track, base),
    type,
    // The track table needs a grouping key even in a minimal hub.
    metadata: { "Track type": type.toLowerCase(), ...track.metadata },
  };
  for (const field of ["url", "indexUrl"] as const) {
    const path = track[field];
    if (!path) continue;
    if (typeof path !== "string") throw new Error("Invalid track URL.");
    resolved[field] = webUrl(path, base);
  }
  if (track.tracks) resolved.tracks = track.tracks.map(child => readTrack(child, base));
  return resolved;
}

/** Read a modern hub, resolving paths against the hub file even after a redirect. */
export async function readRemoteHub(path: string, signal?: AbortSignal): Promise<HubTrack[]> {
  const url = webUrl(path, document.baseURI);
  const response = await fetch(url, { signal });
  if (!response.ok) throw new Error(`Hub request failed (HTTP ${response.status}).`);
  return parseRemoteHub(await response.text(), response.url || url);
}

export function parseRemoteHub(text: string, base: string): HubTrack[] {
  const data = JSON5.parse(text);
  if (!Array.isArray(data)) throw new Error("Expected an array of tracks.");
  return data.map(item => readTrack(item, base));
}
