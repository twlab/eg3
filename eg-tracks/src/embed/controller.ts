import { resolveRefBedUrls } from "../geneSearch/sources";
import type { ITrackModel } from "../types/track-container";
import { readRemoteHub } from "../models/remoteHub";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import type { Track, View, ViewerOptions } from "./api";
import { parseRegion } from "./region";
import { createSequenceSource } from "./sequence";

function checkedTracks(tracks: Track[], depth = 0): Track[] {
  if (!Array.isArray(tracks) || depth > 16) throw new TypeError("Invalid track list.");
  return tracks.map(track => {
    if (typeof track?.type !== "string" || !track.type.trim()) throw new TypeError("Missing track type.");
    for (const value of [track.name, track.label, track.url, track.indexUrl, track.options?.label]) {
      if (value !== undefined && typeof value !== "string") throw new TypeError("Invalid track label or URL.");
    }
    const resolved = resolveRefBedUrls(track as ITrackModel, globalThis.document?.baseURI ?? "");
    return {
      ...resolved, type: track.type,
      ...(track.tracks !== undefined && { tracks: checkedTracks(track.tracks, depth + 1) }),
    } as Track;
  });
}

/** Each host owns its view, listeners and requests, including during simultaneous mounts. */
export function createController(
  config: GenomeConfig, region?: string, tracks?: Track[], reference?: ViewerOptions["reference"],
) {
  const genomeName = config.genome.getName();
  let inline = tracks === undefined ? undefined : checkedTracks(tracks);
  let hub: Track[] | undefined;
  const currentTracks = () => [
    ...(inline ?? (hub ? [{ type: "ruler", name: "Ruler" }] : config.defaultTracks)),
    ...(hub ?? []),
  ];
  let state = {
    locus: parseRegion(config, region ?? config.defaultRegion),
    tracks: currentTracks() as Track[],
    sequenceError: "",
  };
  let disposed = false;
  let pending: AbortController | undefined;
  const updates = new Set<() => void>();
  const changes = new Set<(view: View) => void>();
  const sequenceSource = createSequenceSource(config, reference, error => {
    if (disposed) return;
    state = { ...state, sequenceError: error.message };
    updates.forEach(update => update());
  });

  function active() {
    if (disposed) throw new Error("This browser was destroyed.");
  }
  function getView() {
    active();
    return { genomeName, viewRegion: state.locus.region };
  }
  function updateTracks() {
    state = { ...state, tracks: currentTracks() as Track[] };
    updates.forEach(update => update());
  }

  return {
    config,
    getView,
    sequenceSource,
    async getSequence(region?: string) {
      active();
      if (!sequenceSource) throw new Error("This assembly has no indexed FASTA reference.");
      const { chr, start, end } = region === undefined ? state.locus : parseRegion(config, region);
      return sequenceSource.read(chr, start - 1, end);
    },
    snapshot: () => state,
    subscribe(update: () => void) {
      updates.add(update);
      return () => { updates.delete(update); };
    },
    on(event: "regionChange", listener: (view: View) => void) {
      active();
      if (event !== "regionChange" || typeof listener !== "function") throw new TypeError("Expected a regionChange listener.");
      changes.add(listener);
      return () => { changes.delete(listener); };
    },
    setRegion(input: string) {
      active();
      const locus = parseRegion(config, input);
      if (locus.region === state.locus.region) return;
      state = { ...state, locus, sequenceError: "" };
      updates.forEach(update => update());
      changes.forEach(listener => listener(getView()));
    },
    setInline(rows?: Track[]) {
      active();
      inline = rows === undefined ? undefined : checkedTracks(rows);
      updateTracks();
    },
    setTracks(rows: Track[]) {
      active();
      inline = checkedTracks(rows);
      pending?.abort();
      hub = undefined;
      updateTracks();
    },
    async loadHub(url: string) {
      active();
      pending?.abort();
      const request = new AbortController();
      pending = request;
      const rows = await readRemoteHub(url, request.signal);
      request.signal.throwIfAborted();
      const visible = rows.filter(track => track.showOnHubLoad === true);
      if (!visible.length) throw new Error("No visible tracks. Set showOnHubLoad to true in the hub.");
      hub = checkedTracks(visible as Track[]);
      updateTracks();
    },
    clearHub() {
      pending?.abort();
      if (hub) {
        hub = undefined;
        updateTracks();
      }
    },
    destroy() {
      disposed = true;
      // Hosts can retain a destroyed handle while preparing the next project.
      inline = hub = undefined;
      state = { ...state, tracks: [] };
      sequenceSource?.dispose();
      pending?.abort();
      updates.clear();
      changes.clear();
    },
  };
}
export type Controller = ReturnType<typeof createController>;
