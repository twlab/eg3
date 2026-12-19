import { hasSiteGenome, isCustomSessionGenome, loadSiteGenome } from "./genomeCatalog";
import { DisplayedRegionModel, generateUUID, getGenomeConfig, RegionSet } from "wuepgg3-track";
import { isBrowserView, isPrivateField } from "../../../backend/api/view.mjs";
import { navigationInput } from "./liveView";
import type { BrowserSession } from "./redux/slices/browserSlice";

type RecordData = Record<string, unknown>;

function record(value: unknown): value is RecordData {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function invalid(): never {
  throw new Error("Invalid legacy session.");
}

// The old database stored arbitrary client state. Apply the same exclusions as
// the session API before any part of the view reaches local storage or Share.
function clean(key: string, value: unknown) {
  if (["__proto__", "constructor", "prototype"].includes(key) || isPrivateField(key, value) ||
      /^(password|token|credentials|api[_-]?key|secret|owner)$/i.test(key)) return undefined;
  if (typeof value === "string" && (
    /^(?:https?:)?\/\/[^/?#\s]*@/i.test(value) ||
    /[?&](?:bundle(?:Id)?|token|access_token|auth|api[_-]?key|signature|x-amz-signature)=/i.test(value)
  )) return undefined;
  return value;
}

const trackFields = [
  "name", "type", "filetype", "label", "options", "flip", "url", "indexUrl",
  "metadata", "genome", "querygenome", "queryEndpoint", "isText", "textConfig",
  "apiConfig", "details",
];

function trackView(track: unknown): RecordData {
  if (!record(track) || track.fileObj || (Array.isArray(track.files) ? track.files.length : track.files)) {
    return invalid();
  }
  const result = Object.fromEntries(Object.entries(track).filter(([key]) => trackFields.includes(key)));
  if (track.tracks != null) {
    if (!Array.isArray(track.tracks)) return invalid();
    result.tracks = track.tracks.map(trackView);
  }
  return result;
}

function portableSet(value: unknown) {
  if (!record(value)) return invalid();
  // Some EG3 saves contain the whole serialized Genome inside the RegionSet.
  const set = RegionSet.deserialize(value as unknown as Parameters<typeof RegionSet.deserialize>[0]);
  // The current selector needs a local ID, including to exit a 2022 set.
  const id = typeof value.id === "string" && value.id ? value.id : generateUUID();
  return { ...set.serialize(), id };
}

function readSets(state: RecordData) {
  const sets = state.regionSets ?? [];
  if (!Array.isArray(sets)) return invalid();
  const regionSets = sets.map(portableSet);
  const selected = state.selectedRegionSet ?? state.regionSetView;
  const index = state.regionSetViewIndex ?? -1;
  if (typeof index !== "number" || !Number.isInteger(index) || index < -1 || index >= sets.length) {
    return invalid();
  }
  // A saved collection alone does not mean the viewer was in region set mode.
  const selectedRegionSet = selected != null ? portableSet(selected) : regionSets[index] ?? null;
  return { regionSets, selectedRegionSet };
}

function readRegion(state: RecordData, genomeId: string, selected: ReturnType<typeof portableSet> | null) {
  const genome = state.customGenome ? null : getGenomeConfig(genomeId);
  const context = selected ? RegionSet.deserialize(selected).makeNavContext() : genome?.navContext;
  const interval = state.viewInterval;
  const region = state.userViewRegion ?? state.viewRegion ?? (interval == null ? state.displayRegion : null);
  if (typeof region === "string") {
    if (!region.trim() || (context && !context.parse(region))) return invalid();
    return region;
  }
  if (region == null && interval == null) {
    if (selected && context) return navigationInput(new DisplayedRegionModel(context).currentRegionAsString());
    return genome?.defaultRegion ?? null;
  }

  // The 2022 serializer saved zero-based context intervals. Older EG3 objects
  // sometimes contain a DisplayedRegionModel instead of a coordinate string.
  const start = record(region) ? region._startBase : record(interval) ? interval.start : null;
  const end = record(region) ? region._endBase : record(interval) ? interval.end : null;
  if (!context || typeof start !== "number" || typeof end !== "number" ||
      !Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || start >= end ||
      end > context.getTotalBases()) return invalid();
  return navigationInput(new DisplayedRegionModel(context, start, end).currentRegionAsString());
}

// An interval is a pair of offsets in the assembly's chromosome map. Resolve
// only the selected entry, and only through this site's trusted catalog.
export async function loadLegacyView(entry: unknown) {
  if (record(entry) && record(entry.state) && !entry.state.customGenome) {
    const state = entry.state;
    const id = state.genomeId ?? state.genomeName ?? state.name ?? state.id;
    if (typeof id === "string" && isCustomSessionGenome(id, state)) {
      return legacyView({ ...entry, state: { ...state, customGenome: true } });
    }
    if (typeof id === "string" && hasSiteGenome(id) && !await loadSiteGenome(id)) {
      return invalid();
    }
  }
  return legacyView(entry);
}

// Open a single entry as an unassociated view. The caller checks custom
// assemblies against local installations and assigns fresh session/track IDs.
export function legacyView(entry: unknown): BrowserSession {
  if (!record(entry)) return invalid();
  const { label, state } = JSON.parse(JSON.stringify(entry), clean);
  if (!record(state)) return invalid();
  const oldId = typeof state.id === "string" && getGenomeConfig(state.id)?.genome ? state.id : null;
  const genomeId = state.genomeId ?? state.genomeName ?? state.name ?? oldId;
  const tracks = state.tracks ?? state.defaultTracks ?? [];
  if (typeof genomeId !== "string" || !Array.isArray(tracks)) return invalid();
  const { regionSets, selectedRegionSet } = readSets(state);
  const view = {
    genomeId,
    title: label || state.title || "Untitled Session",
    tracks: tracks.map(trackView),
    viewRegion: readRegion(state, genomeId, selectedRegionSet),
    regionSets,
    selectedRegionSet,
    metadataTerms: state.metadataTerms ?? [],
    highlights: state.highlights ?? [],
    customGenome: state.customGenome === true,
    chromosomes: state.chromosomes ?? null,
    bundleId: null,
  };
  if (!isBrowserView(view)) return invalid();
  return view as unknown as BrowserSession;
}
