import { savedPublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { activeSignals, type CustomSignal, type InputFormat } from "./plot/customSignal";

export type PublicTrack = {
  name: string;
  inputs: { lane: string; format: InputFormat; url: string }[];
};

// Reuse the public assembly checks for DNS names, private hosts and credentials.
// Limit the path syntax too. A URL alone cannot establish that a track is public.
// Senders must explicitly select it and recipients must approve loading it.
function publicUrl(url: unknown): url is string {
  return typeof url === "string" && url.length <= 2048 &&
    /^https:\/\/[a-z0-9.-]+(?::443)?(?:\/(?:[a-z0-9._~+-]|%20)+)+$/i.test(url) &&
    !/\/\.{1,2}(?:\/|$)/.test(url) && !!savedPublicFasta({ url });
}

export function eligibleGraph(input: { url: string; indexUrl?: string }): boolean {
  return !!input && publicUrl(input.url) && (input.indexUrl === undefined ||
    (publicUrl(input.indexUrl) && new URL(input.url).href !== new URL(input.indexUrl).href));
}

function fields<K extends string>(value: unknown, ...keys: K[]): value is Record<K, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.prototype.hasOwnProperty.call(value, key));
}

function eligible(value: unknown, lanes: string[]): value is PublicTrack {
  if (!fields(value, "name", "inputs")) return false;
  const { name, inputs } = value;
  if (typeof name !== "string" || !name || name.length > 40 || name !== name.trim() ||
      /[\p{Cc}\p{Cf}]/u.test(name) || !Array.isArray(inputs) || !inputs.length || inputs.length > 2) return false;
  const seen = new Set<string>();
  for (const input of inputs) {
    if (!fields(input, "lane", "format", "url")) return false;
    const { lane, format, url } = input;
    if (typeof lane !== "string" || !lanes.includes(lane) || seen.has(lane) || !publicUrl(url) ||
        (format !== "bigwig" && format !== "bed" && format !== "bigbed")) return false;
    seen.add(lane);
  }
  // A pair can mix BED and BigBed, but cannot mix intervals and quantitative data.
  return inputs.every(input => (input.format === "bigwig") === (inputs[0].format === "bigwig"));
}

export function publicTracks(tracks: CustomSignal[], lanes: string[]): PublicTrack[] {
  const result: PublicTrack[] = [];
  for (const { name, inputs } of activeSignals(tracks, lanes)) {
    const track = { name, inputs: lanes.flatMap(lane => {
      const entry = inputs.get(lane);
      return entry ? [{ lane, format: entry.format, url: entry.input }] : [];
    }) };
    // Exclude the whole active pair if either input is private, including its label.
    if (eligible(track, lanes)) result.push(track);
  }
  return result;
}

export function restoreTracks(value: unknown, lanes: string[]): CustomSignal[] {
  const invalid = new Error("Invalid shared pangenome tracks.");
  if (!Array.isArray(value) || value.length > 8) throw invalid;
  const tracks: CustomSignal[] = [];
  for (const track of value) {
    if (!eligible(track, lanes) || tracks.some(t => t.name.toLowerCase() === track.name.toLowerCase())) throw invalid;
    const inputs: CustomSignal["inputs"] = new Map();
    for (const { lane, format, url } of track.inputs) inputs.set(lane, { format, input: url });
    tracks.push({ id: `custom-${tracks.length + 1}`, name: track.name, inputs, visible: true });
  }
  return tracks;
}
