import { graphLinkLimit, graphPrefix } from "@/lib/pangenomeLink";
import { displayRegion, modes, type Locus, type Mode } from "./comparison";
import type { Metric } from "./overview";
import type { CpGPin } from "./plot/linkedCpGs";
import { walkFields, walkSelection } from "./plot/walkData";
import { signalLayers, type SignalLayer } from "./plot/signalData";
import { restoreTracks, type PublicTrack } from "./publicTracks";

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

const invalid = "Invalid pangenome link. Ask the sender to copy a new view.";
const tooLong = "This link is too long. Include fewer tracks or use shorter public URLs.";

// Serialize only the comparison and the public groups the sender selected.
// The reference query remains readable by mirrors without the Full panel.
export function comparisonLink(base: string, view: ComparisonView, tracks: PublicTrack[]) {
  const url = new URL(base);
  url.username = url.password = url.search = url.hash = "";
  url.searchParams.set("genome", view.assembly);
  url.searchParams.set("position", view.position);
  const bytes = new TextEncoder().encode(JSON.stringify({ ...view, tracks }));
  if (bytes.length > graphLinkLimit || tracks.length > 8) throw new Error(tooLong);
  const encoded = btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
  url.hash = graphPrefix + "1." + encoded;
  if (url.href.length > graphLinkLimit) throw new Error(tooLong);
  return url.href;
}

function validDensity(d: DensityView) {
  if (!d || !["branches", "nodes"].includes(d.metric) ||
      Object.keys(d).some(key => key !== "metric" && key !== "pin")) return false;
  const pin = d.pin;
  return pin == null || (Object.keys(pin).length === 2 && typeof pin.contig === "string" && /^chr(?:[1-9]|1\d|2[0-2]|X|Y|M)$/.test(pin.contig) &&
    Number.isInteger(pin.bin) && pin.bin >= 0 && pin.bin < 2500);
}

function validCpG(pin: CpGPin, locus: Locus, lanes: number) {
  if (!pin || Object.keys(pin).length !== 2 || !Number.isInteger(pin.row) ||
      pin.row < 0 || pin.row >= lanes || locus.end - locus.start > 150_000) return false;
  const { key } = pin;
  if (typeof key === "number") {
    return Number.isSafeInteger(key) && key >= locus.start && key < locus.end - 1;
  }
  if (typeof key !== "string") return false;
  // nativeCpGKeys emits oriented GBZ node IDs and one-based offsets.
  // Adjacent bases either continue the same node or enter the next at 1.
  const pair = /^([1-9]\d{0,15})([+−]):([1-9]\d{0,15})\/([1-9]\d{0,15})([+−]):([1-9]\d{0,15})$/.exec(key);
  if (!pair) return false;
  const [, c, strandC, offsetC, g, strandG, offsetG] = pair;
  if (![2 * Number(c), 2 * Number(g), Number(offsetC), Number(offsetG)].every(Number.isSafeInteger)) return false;
  return c === g ? strandC === strandG && Number(offsetG) === Number(offsetC) + 1 : offsetG === "1";
}

// Validate before starting a graph worker. Neither the graph nor the index
// can be specified by URL. Both are pinned by the built-in preset.
export function readComparison(payload: string, assembly: string, locus: Locus) {
  try {
    if (payload.length > graphLinkLimit || !/^1\.[\w-]+$/.test(payload)) throw new Error();
    const bytes = Uint8Array.from(atob(payload.slice(2).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const { graph, position, lanes, mode, layers, overlay, site, cpg, density, walk, tracks } = value;
    const hprc = graph === "hprc-2.1";
    const allowed = ["graph", "assembly", "position", "lanes", "mode", "layers", "overlay", "site", "cpg", "density", "walk", "tracks"];
    if (Object.keys(value).some(k => !allowed.includes(k)) || value.assembly !== assembly ||
        position !== displayRegion(locus) || (assembly !== "hg38" && assembly !== "t2t-chm13-v2.0") ||
        (hprc ? assembly !== "hg38" : graph !== "example-1") ||
        !Array.isArray(lanes) || !lanes.length || lanes.length > 2 || new Set(lanes).size !== lanes.length ||
        !lanes.every(l => typeof l === "string" && /^[\w.-]{1,96}#\d+$/.test(l)) ||
        !(modes.includes(mode) || (hprc && (mode === "walks" || mode === "epigenome"))) ||
        !Array.isArray(layers) || new Set(layers).size !== layers.length ||
        !layers.every(k => typeof k === "string" && Object.prototype.hasOwnProperty.call(signalLayers, k)) ||
        (overlay !== undefined && typeof overlay !== "boolean") ||
        (density !== undefined && (!hprc || !validDensity(density))) ||
        (cpg !== undefined && (!hprc || mode !== "epigenome" || density || !validCpG(cpg, locus, lanes.length))) ||
        (site !== undefined && (mode !== "sequence" || !Number.isSafeInteger(site) ||
          site < 2 * locus.start || site >= 2 * locus.end))) throw new Error();

    if (walk !== undefined && (mode !== "walks" || density || !walk ||
        Object.keys(walk).length !== 2 || !Number.isSafeInteger(walk.start) || !Number.isSafeInteger(walk.end) ||
        !walkSelection(walkFields(walk), locus))) throw new Error();
    const custom = restoreTracks(tracks, lanes);
    if ((!hprc && (layers.length || overlay)) ||
        (custom.length && (!hprc || density || mode === "sequence" || mode === "walks"))) throw new Error();
    const view: ComparisonView = { graph, assembly, position, lanes, mode, layers, overlay, site, cpg, density, walk };
    return { view, custom };
  } catch {
    throw new Error(invalid);
  }
}

export type SharedComparison = ReturnType<typeof readComparison>;
