import { DataHubParser, mapUrl, type ITrackModel } from "wuepgg3-track";
import { parseRemoteHub } from "wuepgg3-track/src/models/remoteHub";
import { convertUcscTracks, type UcscHub, type UcscPreview, type UcscTrack } from "./ucscPublicHubs";

export type ConnectedHub = {
  id: string;
  name: string;
  genome: string;
  url: string;
  description: string;
  descriptionUrl?: string;
  source: "public" | "custom";
  skipped: number;
  insecure: number;
  tracks: UcscTrack[];
  preview?: UcscPreview[];
};

// A pasted URL belongs to Custom even if the same hub is in the public directory.
export const hubId = (url: string, genome: string, source: ConnectedHub["source"]) =>
  JSON.stringify([source, genome, url]);

export function connectHub(
  hub: UcscHub, genome: string, source: ConnectedHub["source"],
  result: ReturnType<typeof convertUcscTracks>,
): ConnectedHub {
  if (!result.tracks.length && !result.preview) {
    if (result.insecure && result.insecure === result.skipped) {
      throw new Error(`All ${result.insecure} tracks use HTTP. Ask the host for HTTPS files with CORS enabled.`);
    }
    throw new Error(`No supported HTTPS tracks for ${genome}. Check the assembly, track types and file URLs.`);
  }
  const { url, name, description, descriptionUrl } = hub;
  return { id: hubId(url, genome, source), url, name, description, descriptionUrl, genome, source, ...result };
}

// Keep the directory hierarchy out of saved sessions, screenshots and shared links.
export function hubModels(hub: ConnectedHub, tracks: UcscTrack[] = hub.tracks): ITrackModel[] {
  const rows = tracks.map(({ name, type, url, indexUrl, options, metadata }) => ({
    name, type, url, indexUrl, options, metadata,
  }));
  return new DataHubParser().getTracksInHub(rows, hub.name, hub.genome);
}

// Detect the format from the actual response, including URLs with no file extension.
// A user-supplied URL and all its child descriptors stay out of the UCSC API.
export async function openBrowserHub(input: string, genome: string, signal: AbortSignal) {
  const address = new URL(mapUrl(input.trim()) || input.trim(), document.baseURI).href;
  const { looksLikeUcscHub, readHubText, readUcscHub } = await import("./ucscHubText");
  const { text, url } = await readHubText(address, signal, "auto");
  if (looksLikeUcscHub(text)) {
    const { rows, ...details } = await readUcscHub(url, genome, signal, text);
    const hub = { ...details, url: address, genomes: [genome] };
    return { ucsc: connectHub(hub, genome, "custom", convertUcscTracks(hub, rows)) };
  }
  try {
    return { washu: parseRemoteHub(text, url) };
  } catch {
    throw new Error("Expected a WashU JSON track list, UCSC hub.txt or trackDb.txt. Check that the URL opens a file.");
  }
}
