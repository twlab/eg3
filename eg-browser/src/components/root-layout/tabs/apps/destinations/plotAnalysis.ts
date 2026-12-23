import { color } from "d3";
import { isPlotTrack } from "@/lib/regionPlot";
import type { Feature, Genome, ITrackModel } from "wuepgg3-track";
import type { IFlankingStrategy } from "wuepgg3-track/src/models/FlankingStrategy";
import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import { isLiveUrl } from "../../../../../../../backend/api/live/view.mjs";
import { version } from "../../../../../../package.json";
import { genePlotBins, isPair, scatterFromMeans, type PlotProps, type ScatterMean } from "./plotData";
import { plotExtent, type Pair, type View } from "./plotGeometry";
import { clusterWidth, type ProfileOrder } from "./profileOrder";

export const binCounts = [50, 60, 70, 80, 90, 100];
export const fileLimit = 32 * 1024 * 1024;
const maxRegions = 10000;
export type NumericalTrack = ITrackModel & { type: "bigwig" | "bedgraph" };
export type GeneKind = "box" | "line" | "heatmap";
type TrackSource = {
  label: string;
  type: NumericalTrack["type"];
  color: string;
  url?: string;
  indexUrl?: string;
  ensemblStyle?: boolean;
};
type Interval = {
  name: string;
  chr: string;
  chromosomeLength: number;
  start: number;
  end: number;
  strand: string;
};

// Matrices and group assignments stay in input order. A heatmap's indices
// describe its top-to-bottom order, shared across all tracks.
export type HeatLayout = { order: ProfileOrder; k: number; indices: number[]; groups: number[]; shared?: boolean };
export type HeatMatrix = { values: (number | null)[][]; coveredBases?: number[][] };

export type PlotAnalysis = {
  format: "eg3-plot";
  browserVersion: string;
  genome: string;
  tracks: TrackSource[];
  setName: string;
  flanking: IFlankingStrategy;
  // The final 0-based half-open intervals, after flanking and clipping.
  regions: Interval[];
  color: string;
  view?: View;
  selected: number[];
  hidden: number[];
  page: number;
  layout?: HeatLayout;
  comparisons?: HeatMatrix[];
} & (
  | { version: 1; kind: GeneKind; dataPoints: number; values: number[][] }
  | { version: 1; kind: "scatter"; size: number; means: ScatterMean[] }
  | { version: 2; method: "covered-bases"; kind: GeneKind; dataPoints: number;
      values: (number | null)[][]; coveredBases: number[][] }
  | { version: 2; method: "covered-bases"; kind: "scatter"; size: number; means: Required<ScatterMean>[] }
);

// Version 1 is the original record-based calculation. An older reader must
// reject v2 rather than treat uncovered bins as zeros on a subsequent rerun.
export const analysisHeader = { format: "eg3-plot", version: 1, browserVersion: version } as const;

export const weightedHeader = { ...analysisHeader, version: 2, method: "covered-bases" } as const;

function trackLabel(track: ITrackModel) {
  const label = String(track.options?.label || track.label || track.name || "");
  if (label && !/(?:[a-z]+:\/\/|blob:|data:|[?&]\w+=|^(?:[A-Z]:[\\/]|\/))/i.test(label)) return label;
  const filename = track.url && isLiveUrl(track.url) && new URL(track.url).pathname.split("/").pop();
  return filename || String(track.type);
}

// A query assembly in an alignment has a different coordinate system.
// Remote Tracks can supply mixed-case types, while data readers use lowercase.
export function plotTracks(tracks: ITrackModel[], genomeId: string): NumericalTrack[] {
  const labels = new Set<string>();
  const result: NumericalTrack[] = [];
  for (const track of tracks) {
    const assembly = track.metadata?.genome || track.genome;
    if (assembly && assembly !== genomeId) continue;
    if (!track.url && !(track.fileObj instanceof File)) continue;
    const item = { ...track, type: track.type?.toLowerCase() };
    if (!isPlotTrack(item)) continue;
    const base = trackLabel(item);
    let label = base;
    for (let n = 2; labels.has(label); n++) label = base + " (" + n + ")";
    labels.add(label);
    result.push({ ...item, label, options: { ...item.options, label } });
  }
  return result;
}

// A saved analysis is a data file, never a session or a list of URLs to fetch.
// Keep only plain public addresses for matching tracks already in this view.
export function trackSource(track: NumericalTrack): TrackSource {
  const { url, indexUrl, type } = track;
  const label = trackLabel(track);
  const portable = isPortableTrack(track) && url && isLiveUrl(url) && isLiveUrl(indexUrl);
  const raw = track.options?.color;
  return {
    type,
    label,
    color: typeof raw === "string" && color(raw) ? raw : "blue",
    ...(typeof track.options?.ensemblStyle === "boolean" ? { ensemblStyle: track.options.ensemblStyle } : {}),
    ...(portable ? { url, ...(indexUrl && { indexUrl }) } : {}),
  };
}

export function matchingTrack(source: TrackSource, tracks: NumericalTrack[]) {
  if (!source.url) return "";
  const matches = tracks.filter(t => t.type === source.type && t.url === source.url &&
    (t.indexUrl || undefined) === source.indexUrl && t.options?.ensemblStyle === source.ensemblStyle && isPortableTrack(t));
  return matches.length === 1 ? String(matches[0].id) : "";
}

export function analysisRegions(regions: Feature[], genome: Genome): Interval[] {
  return regions.map(feature => {
    const { chr, start, end } = feature.locus;
    return { name: feature.getName(), chr, start, end, strand: feature.getStrand(),
      chromosomeLength: genome.getChromosome(chr).getLength() };
  });
}

export function chartData(a: PlotAnalysis): PlotProps {
  if (a.kind === "scatter") {
    const [x, y] = a.tracks;
    return {
      kind: a.kind, size: a.size, color: a.color, xLabel: x.label, yLabel: y.label,
      xColor: x.color, yColor: y.color, ...scatterFromMeans(a.regions, a.means),
    };
  }
  const rows = a.regions.map(({ name }, i) => ({
    name, values: a.values[i], ...(a.version === 2 ? { coveredBases: a.coveredBases[i] } : {}),
  }));
  return { kind: a.kind, color: a.color, rows };
}

export function analysisJSON(a: PlotAnalysis) {
  if (a.regions.length > maxRegions) throw new Error("Save up to 10,000 regions per analysis or download the table.");
  if (a.kind !== "scatter") {
    for (const matrix of [a, ...(a.comparisons ?? [])]) {
      if (matrix.values.some(row => row.some(v => !(a.version === 2 && v === null) && !Number.isFinite(v)))) {
        throw new Error("A bin has a non-finite value. Check the source track.");
      }
    }
  }
  const text = JSON.stringify(a, null, a.version === 1 ? 2 : undefined) + "\n";
  if (new Blob([text]).size > fileLimit) throw new Error("This analysis exceeds 32 MiB. Use a smaller set or save the table.");
  return text;
}

function check(ok: unknown, message = "Invalid analysis. Choose a JSON file saved by Gene Plot or Scatter Plot."): asserts ok {
  if (!ok) throw new Error(message);
}

function record(value: unknown): Record<string, unknown> {
  check(value && typeof value === "object" && !Array.isArray(value));
  return value as Record<string, unknown>;
}

function list(value: unknown, length?: number): unknown[] {
  check(Array.isArray(value) && (length === undefined || value.length === length));
  return value;
}

function integer(value: unknown, lo = 0, hi = Number.MAX_SAFE_INTEGER) {
  check(typeof value === "number" && Number.isSafeInteger(value) && value >= lo && value <= hi);
  return value;
}

function coverage(value: unknown, bases: unknown, width: number) {
  const n = integer(bases, 0, width);
  check((value === null) === (n === 0), "The saved value does not match the number of covered bases.");
  return n;
}

function text(value: unknown) {
  check(typeof value === "string" && !value.includes("\0"));
  return value;
}

function paint(value: unknown) {
  check(typeof value === "string" && color(value));
  return value;
}

function readTrack(value: unknown): TrackSource {
  const { type, label, color, url, indexUrl, ensemblStyle } = record(value);
  check(type === "bedgraph" || type === "bigwig");
  const source: TrackSource = { type, label: text(label), color: paint(color) };
  if (ensemblStyle !== undefined) {
    check(typeof ensemblStyle === "boolean");
    source.ensemblStyle = ensemblStyle;
  }
  if (url !== undefined) {
    check(typeof url === "string" && !!url && isLiveUrl(url));
    source.url = url;
  }
  if (indexUrl !== undefined) {
    check(url && typeof indexUrl === "string" && !!indexUrl && isLiveUrl(indexUrl));
    source.indexUrl = indexUrl;
  }
  return source;
}

function indices(value: unknown, count: number) {
  const ids = list(value).map(i => integer(i, 0, count - 1));
  check(new Set(ids).size === ids.length);
  return ids;
}

function readLayout(value: unknown, count: number): HeatLayout {
  const layout = record(value);
  const { order, shared } = layout;
  check(shared === undefined || typeof shared === "boolean");
  check(order === "original" || order === "high" || order === "low" || order === "peak" || order === "cluster");
  const k = integer(layout.k, 2, 6);
  const rows = indices(list(layout.indices, count), count);
  if (order === "original") check(rows.every((id, i) => id === i));
  const groups = list(layout.groups, count).map(g => integer(g, 0, order === "cluster" ? k : 0));
  if (order === "cluster") {
    // The figure labels contiguous groups from 1 through the number of
    // occupied clusters. Unassigned rows come last, even if all are missing.
    let previous = 0;
    for (const i of rows) {
      const group = groups[i];
      check(!group || (previous <= group && group <= previous + 1));
      previous = group || k + 1;
    }
  }
  return { order, k, indices: rows, groups, ...(shared !== undefined && { shared }) };
}

function readAxis(value: unknown, [lo, hi]: Pair): Pair {
  const [a, b] = list(value, 2);
  const tolerance = (hi - lo) * 1e-8;
  check(typeof a === "number" && typeof b === "number" && a < b && a >= lo - tolerance && b <= hi + tolerance,
    "The saved plot limits are outside the data range.");
  return [a, b];
}

// Rebuild only supported fields. In particular, do not deserialize a TrackModel,
// open files, or change the browser's session in response to imported JSON.
export function readAnalysis(raw: string, scatter: boolean, genomeId: string, genome: Genome): PlotAnalysis {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    throw new Error("Could not read this JSON file. Open the analysis JSON, or extract it from the ZIP first.");
  }
  const a = record(value);
  const { kind } = a;
  check(a.format === "eg3-plot" && (
    (a.version === 1 && a.method === undefined) || (a.version === 2 && a.method === "covered-bases")
  ));
  check(kind === "scatter" || kind === "line" || kind === "box" || kind === "heatmap");
  check(scatter === (kind === "scatter"), "Open this file in " + (scatter ? "Gene Plot." : "Scatter Plot."));
  check(typeof a.genome === "string" && a.genome === genomeId, "This analysis is for a different genome. Open its original assembly first.");
  const inputs = list(a.regions);
  check(inputs.length > 0 && inputs.length <= maxRegions, "Choose an analysis with 1 to 10,000 regions.");
  const regions = inputs.map(item => {
    const r = record(item);
    const chr = text(r.chr);
    const chromosomeLength = integer(r.chromosomeLength, 1);
    check(genome.getChromosome(chr)?.getLength?.() === chromosomeLength,
      "A chromosome in this analysis does not match the current assembly.");
    const start = integer(r.start, 0, chromosomeLength - 1);
    const end = integer(r.end, start + 1, chromosomeLength);
    const strand = text(r.strand);
    check(["+", "-", ".", ""].includes(strand));
    return { name: text(r.name), chr, chromosomeLength, start, end, strand };
  });
  const f = record(a.flanking);
  const type = f.type;
  check(type === 0 || type === 1 || type === 2);
  const flanking: IFlankingStrategy = { type, upstream: integer(f.upstream, Number.MIN_SAFE_INTEGER),
    downstream: integer(f.downstream, Number.MIN_SAFE_INTEGER) };
  check(kind === "heatmap" || (a.layout === undefined && a.comparisons === undefined));
  const layout = a.layout === undefined ? undefined : readLayout(a.layout, regions.length);
  const extra = a.comparisons === undefined ? [] : list(a.comparisons);
  check(extra.length <= 3 && (!extra.length || layout));
  const common = {
    format: analysisHeader.format, browserVersion: text(a.browserVersion), genome: genomeId, regions,
    tracks: list(a.tracks, scatter ? 2 : 1 + extra.length).map(readTrack), setName: text(a.setName),
    ...(layout && { layout }),
    flanking, color: paint(a.color), page: integer(a.page, 0, kind === "line" ? regions.length - 1 : 0),
    hidden: indices(a.hidden, kind === "line" ? regions.length : 0),
  };
  let result: PlotAnalysis;
  if (kind === "scatter") {
    const records = list(a.means, regions.length).map(record);
    const means = records.map(({ x, y }) => {
      check((x === null || (typeof x === "number" && Number.isFinite(x))) &&
        (y === null || (typeof y === "number" && Number.isFinite(y))));
      return { x, y };
    });
    const paired = means.filter(isPair).length;
    check(paired > 0);
    const size = integer(a.size, 1, 100);
    const selected = indices(a.selected, paired);
    if (a.version === 1) {
      result = { ...common, version: 1, kind, means, size, selected };
    } else {
      const measured = means.map(({ x, y }, i) => {
        const width = regions[i].end - regions[i].start;
        return { x, y, xBases: coverage(x, records[i].xBases, width), yBases: coverage(y, records[i].yBases, width) };
      });
      result = { ...common, version: 2, method: "covered-bases", kind, means: measured, size, selected };
    }
  } else {
    const dataPoints = integer(a.dataPoints);
    check(binCounts.includes(dataPoints));
    const selected = indices(a.selected, 0);
    const sources = [a, ...extra.map(record)];
    if (a.version === 1) {
      const [primary, ...comparisons] = sources.map(source => {
        check(source.coveredBases === undefined);
        const values = list(source.values, regions.length).map((item, i) => {
          const { start, end } = regions[i];
          const row = list(item, genePlotBins(start, end, dataPoints).lefts.length);
          check(row.every(v => typeof v === "number" && Number.isFinite(v)));
          return row as number[];
        });
        return { values };
      });
      result = { ...common, version: 1, kind, ...primary, dataPoints, selected,
        ...(comparisons.length > 0 && { comparisons }) };
    } else {
      const [primary, ...comparisons] = sources.map(source => {
        const counts = list(source.coveredBases, regions.length);
        const coveredBases: number[][] = [];
        const values = list(source.values, regions.length).map((item, i) => {
          const { start, end, strand } = regions[i];
          const { lefts, rights, genomicIndex } = genePlotBins(start, end, dataPoints, strand !== "-");
          const row = list(item, lefts.length);
          const bases = list(counts[i], lefts.length);
          coveredBases.push(row.map((v, b) => {
            check(v === null || (typeof v === "number" && Number.isFinite(v)));
            const k = genomicIndex(b);
            return coverage(v, bases[b], rights[k] - lefts[k]);
          }));
          return row as (number | null)[];
        });
        check(coveredBases.some(row => row.some(n => n > 0)));
        return { values, coveredBases };
      });
      result = { ...common, version: 2, method: "covered-bases", kind, ...primary, dataPoints, selected,
        ...(comparisons.length > 0 && { comparisons }) };
    }
  }
  if (layout?.order === "cluster" && result.kind === "heatmap") {
    const lengths = result.values.map(row => row.some(v => v === null) ? 0 : row.length);
    const width = clusterWidth(lengths);
    check(lengths.every((length, i) => (length > 0 && length === width) === (layout.groups[i] > 0)),
      "The saved clusters do not match the measured heatmap profiles.");
  }
  if (a.view !== undefined) {
    const view = record(a.view);
    const bounds = plotExtent(chartData(result));
    result.view = { x: readAxis(view.x, bounds.x), y: readAxis(view.y, bounds.y) };
  }
  return result;
}
