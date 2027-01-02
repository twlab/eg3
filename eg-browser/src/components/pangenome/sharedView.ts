import { graphLinkLimit, graphPrefix } from "@/lib/pangenomeLink";
import { displayRegion, type Locus, type Mode } from "./comparison";
import type { Metric } from "./overview";
import type { CpGPin } from "./plot/linkedCpGs";
import { sessionComparison } from "@/lib/pangenomeSession";
import type { SignalLayer } from "./plot/signalData";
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

// Validate before starting a graph worker. Neither the graph nor the index
// can be specified by URL. Both are pinned by the built-in preset.
export function readComparison(payload: string, assembly: string, locus: Locus) {
  try {
    if (payload.length > graphLinkLimit || !/^1\.[\w-]+$/.test(payload)) throw new Error();
    const bytes = Uint8Array.from(atob(payload.slice(2).replace(/-/g, "+").replace(/_/g, "/")), c => c.charCodeAt(0));
    const value = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
    const { tracks, ...pangenome } = value;
    const view = sessionComparison({ genomeId: assembly, pangenome });
    if (!view || view.position !== displayRegion(locus)) throw new Error();
    const custom = restoreTracks(tracks, view.lanes);
    if (custom.length && (view.graph !== "hprc-2.1" || view.density ||
        view.mode === "sequence" || view.mode === "walks")) throw new Error();
    return { view, custom };
  } catch {
    throw new Error(invalid);
  }
}

export type SharedComparison = ReturnType<typeof readComparison>;
