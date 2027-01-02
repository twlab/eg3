import { graphLinkLimit, graphPrefix } from "@/lib/pangenomeLink";
import { isSiteAssemblyId, validChromosomeName } from "wuepgg3-track/src/genome-hub/chromosomeValidation";
import { displayRegion, modes, type Locus, type Mode } from "./comparison";
import type { Metric } from "./overview";
import type { CpGPin } from "./plot/linkedCpGs";
import { sessionComparison } from "@/lib/pangenomeSession";
import type { SignalLayer } from "./plot/signalData";
import type { CustomSignal } from "./plot/customSignal";
import { eligibleGraph, restoreTracks, type PublicTrack } from "./publicTracks";

export interface DensityView {
  metric: Metric;
  pin?: { contig: string; bin: number } | null;
}

export interface ComparisonView {
  graph: "hprc-2.1" | "example-1";
  assembly: string;
  position: string;
  lanes: string[];
  mode: Mode;
  overlay?: boolean;
  layers: SignalLayer[];
  site?: number;
  cpg?: CpGPin;
  walk?: { start: number; end: number };
  density?: DensityView;
}

// Remote sources are one-time link data. Do not widen ComparisonView, which
// is also the format used by sessions and the standalone package.
export interface RemoteComparison extends Omit<ComparisonView, "graph"> {
  graph: "remote";
  reference: string;
  url: string;
  indexUrl?: string;
  sourceHash?: string;
}

export type LinkView = ComparisonView | RemoteComparison;
export type SharedComparison<V extends LinkView = LinkView> = { view: V; custom: CustomSignal[] };

const invalid = "Invalid pangenome link. Ask the sender to copy a new view.";
const tooLong = "This link is too long. Include fewer tracks or use shorter public URLs.";

const remoteFields = [
  "graph", "reference", "url", "indexUrl", "sourceHash", "assembly", "position",
  "lanes", "mode", "overlay", "layers", "site",
];
const validPath = (key: unknown) => typeof key === "string" && /^[\w.-]{1,96}#(?:0|[1-9]\d{0,9})$/.test(key);

export function isRemoteComparison(value: unknown): value is RemoteComparison {
  if (!value || typeof value !== "object" || Array.isArray(value) ||
      Object.keys(value).some(key => !remoteFields.includes(key))) return false;
  const view = value as RemoteComparison;
  const { assembly, reference, lanes, mode, position, layers, overlay, site, sourceHash } = view;
  if (view.graph !== "remote" || !isSiteAssemblyId(assembly) || !eligibleGraph(view) ||
      (sourceHash !== undefined && (!view.indexUrl || typeof sourceHash !== "string" || !/^[0-9a-f]{64}$/.test(sourceHash))) ||
      !validPath(reference) || !Array.isArray(lanes) || !lanes.length || lanes.length > 2 ||
      new Set(lanes).size !== lanes.length || lanes.includes(reference) || !lanes.every(validPath) ||
      !modes.some(m => mode === m) || !Array.isArray(layers) || layers.length ||
      (overlay !== undefined && overlay !== false)) return false;

  const region = typeof position === "string" && /^([\w.-]{1,128}):([1-9]\d{0,9})-([1-9]\d{0,9})$/.exec(position);
  if (!region || !validChromosomeName(region[1])) return false;
  const start = Number(region[2]) - 1, end = Number(region[3]);
  // Sequence sites distinguish an insertion before a base from the base itself.
  return start < end && (site === undefined || (mode === "sequence" &&
    Number.isSafeInteger(site) && site >= 2 * start && site < 2 * end));
}

function validate(value: unknown, version: string, assembly: string): SharedComparison {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new Error(invalid);
  const { tracks, ...candidate } = value as Record<string, unknown>;
  if (candidate.graph === "remote") {
    if (version !== "2" || !isRemoteComparison(candidate) || candidate.assembly !== assembly ||
        !Array.isArray(tracks) || tracks.length) throw new Error(invalid);
    return { view: candidate, custom: [] };
  }
  const view = sessionComparison({ genomeId: assembly, pangenome: candidate });
  if (!view) throw new Error(invalid);
  const custom = restoreTracks(tracks, view.lanes);
  if ((version === "2" && !custom.length) || (custom.length && (view.graph !== "hprc-2.1" ||
      view.density || view.mode === "sequence" || view.mode === "walks"))) throw new Error(invalid);
  return { view, custom };
}

function encode(view: LinkView, tracks: PublicTrack[], version: "1" | "2") {
  const json = JSON.stringify({ ...view, tracks });
  const bytes = new TextEncoder().encode(json);
  if (bytes.length > graphLinkLimit || tracks.length > 8) throw new Error(tooLong);
  // Check exactly what will be shared before putting any URL on the clipboard.
  validate(JSON.parse(json), version, view.assembly);
  const encoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  const fragment = graphPrefix + version + "." + encoded;
  if (fragment.length > graphLinkLimit) throw new Error(tooLong);
  return fragment;
}

// Alongside ?blob only carry explicitly opted-in public sources. An ordinary
// built-in comparison already travels inside the saved session.
export function comparisonFragment(view: LinkView, tracks: PublicTrack[]): string {
  return encode(view, tracks, "2");
}

export function comparisonLink(base: string, view: LinkView, tracks: PublicTrack[]) {
  const url = new URL(base);
  url.username = url.password = url.search = url.hash = "";
  url.searchParams.set("genome", view.assembly);
  url.searchParams.set("position", view.position);
  url.hash = encode(view, tracks, view.graph === "remote" ? "2" : "1");
  if (url.href.length > graphLinkLimit) throw new Error(tooLong);
  return url.href;
}

// Decoding performs no network requests. The recipient still has to
// approve external files before the panel can start loading them.
export function readComparison(payload: string, assembly: string, locus: Locus): SharedComparison {
  try {
    if (payload.length > graphLinkLimit || !/^[12]\.[\w-]+$/.test(payload)) throw new Error();
    const bytes = Uint8Array.from(atob(payload.slice(2).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const result = validate(value, payload[0], assembly);
    if (result.view.position !== displayRegion(locus)) throw new Error();
    return result;
  } catch {
    throw new Error(invalid);
  }
}
