import type { ITrackModel } from "wuepgg3-track";
import { savedPublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { BASIC } from "wuepgg3-track/src/lib/browserFeatures";
import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import { version } from "../../../../../../package.json";
import { figureName } from "@/lib/figureDownload";
import { trackAccession } from "../../tracks/destinations/publicHubSearch";
import type { ComposedFigure, Row, Snapshot, Styling } from "./figureSvg";

// A display label can itself be a file address. Do not copy it into the record.
function text(value: string, fallback = "[omitted]") {
  return /(?:\w+:\/\/|blob:|data:|file:|[?&][\w.-]+=|(?:^|\s)(?:[A-Z]:[\\/]|\/\S|~\/|\\\\))/i.test(value)
    ? fallback : value;
}

export function recordName(snapshot: Snapshot, title: string) {
  const region = snapshot.selectedRegionSet ? "region-set" : text(snapshot.region, "");
  return figureName(text(snapshot.genome, ""), region, text(title, ""));
}

// Renderer options can include callbacks, authentication, file contents and
// references to other tracks. Record only known scalar display settings.
const displayKeys = [
  "displayMode", "height", "color", "color2", "backgroundColor", "legendFontColor",
  "aggregateMethod", "smooth", "yScale", "yMin", "yMax", "colorAboveMax", "color2BelowMin",
  "lineWidth", "maxRows", "rowHeight", "hiddenPixels", "hideMinimalItems", "alwaysDrawLabel",
  "sortItems", "scoreScale", "scoreMin", "scoreMax", "scalePercentile", "binSize",
  "normalization", "ensemblStyle",
];

function scalar(value: unknown) {
  if (typeof value === "boolean" || (typeof value === "number" && Number.isFinite(value))) return value;
  if (typeof value === "string" && /^(?:[#\w .-]{1,64}|(?:rgb|hsl)a?\([\d,.% /-]+\))$/i.test(value)) return value;
}

function display(options: Record<string, unknown>) {
  const result: Record<string, string | number | boolean> = {};
  for (const key of displayKeys) {
    if ((key === "yMin" || key === "yMax") && options.yScale !== "fixed") continue;
    const value = scalar(options[key]);
    if (value !== undefined) result[key] = value;
  }
  return result;
}

function fileLinks(track: ITrackModel) {
  if (!track.url || track.tracks?.length || track.type === "geneannotation" || !isPortableTrack(track)) return;
  const url = savedPublicFasta({ url: track.url })?.url;
  if (!url) return;
  return {
    url,
    indexUrl: savedPublicFasta({ url: track.indexUrl })?.url,
    searchIndex: savedPublicFasta({ url: track.options?.searchIndex })?.url,
  };
}

// Review only eligible addresses from rows and series present in this export.
export function figureLinks(snapshot: Snapshot, figure: ComposedFigure) {
  const links = new Set<string>();
  for (const { row } of figure.layout) {
    const track = snapshot.trackData[row.id].trackModel;
    for (const item of [track, ...row.subLabels.map((_, i) => track.tracks?.[i])]) {
      if (!item) continue;
      for (const url of Object.values(fileLinks(item) ?? {})) if (url) links.add(url);
    }
  }
  return [...links];
}

function source(track: ITrackModel, approved: string[]) {
  if (track.tracks?.length) return { kind: "composite" };
  if (!isPortableTrack(track) || /^(blob|data|file):/i.test(track.url)) return { kind: "local" };
  if (track.type === "geneannotation") {
    return { kind: "service", collection: scalar(track.name) };
  }
  if (!track.url) return { kind: "browser" };
  const id = trackAccession(track);
  const files = approved.length ? fileLinks(track) : undefined;
  return {
    kind: "remote",
    accession: /^(?:ENCFF[A-Z0-9]{6}|4DNFI[A-Z0-9]{7}|GSM\d+)$/.test(id) ? id : undefined,
    ...(files && Object.fromEntries(Object.entries(files).filter(([, url]) => url && approved.includes(url)))),
  };
}

// Use the scale captured in the legend. Recomputing from a subset of tracks
// would give incorrect limits for autoscaled groups.
function domains(row: Row) {
  return row.axes.flatMap(({ svg }) => {
    const range = svg.querySelector(":scope > title")?.textContent?.split(" to ");
    if (!range || range.length < 2 || range.some(v => !v.trim() || !Number.isFinite(Number(v)))) return [];
    return [range.map(Number)];
  });
}

export function buildFigureRecord(
  snapshot: Snapshot, figure: ComposedFigure, style: Styling, stem: string,
  format: "svg" | "png" | "pdf", pngScale: number, approved: string[] = [],
) {
  const scale = format === "png" ? pngScale : 1;
  const columns = style.metadata ? figure.layout[0].row.metadata : [];
  // Preserve grouping without exposing custom group names or omitted members.
  const groups = new Map<string, number>();
  const tracks = figure.layout.map(({ row, top, height }, i) => {
    const { trackModel: track, configOptions } = snapshot.trackData[row.id];
    const group = configOptions.group ?? track.options?.group;
    const axisDomains = domains(row);
    const groupId = axisDomains.length && group && ["string", "number"].includes(typeof group)
      ? String(group) : undefined;
    if (groupId && !groups.has(groupId)) groups.set(groupId, groups.size + 1);
    const metadata = columns.flatMap(({ term }, index) => {
      const cell = row.metadata[index];
      return cell?.term === term ? [{ term: text(term), value: text(cell.value), color: scalar(cell.color) }] : [];
    });
    return {
      row: i + 1, label: text(row.label), type: scalar(track.type), source: source(track, approved),
      top, height, plotHeight: row.height, flip: !!row.flipped, options: display(configOptions),
      scaleGroup: groupId ? groups.get(groupId) : undefined, axisDomains,
      metadata: columns.length ? metadata : undefined,
      series: row.subLabels.length ? row.subLabels.map(({ text: label, color }, j) => {
        const member = track.tracks?.[j];
        return { label: text(label), color: scalar(color), type: scalar(member?.type), source: member && source(member, approved) };
      }) : undefined,
    };
  });
  return {
    format: "eg3-figure", version: 1, browserVersion: version, edition: BASIC ? "Basic" : "Full",
    build: typeof __BUILD_VERSION__ === "string" ? __BUILD_VERSION__ : undefined,
    capturedAt: snapshot.capturedAt,
    view: {
      assembly: text(snapshot.genome), regionSet: !!snapshot.selectedRegionSet,
      browserRegion: snapshot.selectedRegionSet ? undefined : text(snapshot.region),
      intervalCoordinateSystem: "0-based, half-open",
      intervals: snapshot.intervals.map(({ chromosome, start, end, strand }) =>
        ({ chromosome: text(chromosome), start, end, strand })),
    },
    figure: {
      file: stem + "." + format, format, scale,
      widthPx: Math.round(figure.width * scale), heightPx: Math.round(figure.height * scale),
    },
    layout: {
      width: figure.width, height: figure.height, plotWidth: snapshot.windowWidth, labelWidth: figure.labelWidth,
      title: text(style.title.trim()), fontSize: style.fontSize, background: style.background,
      coordinates: style.coordinates, dividers: style.dividers,
      metadata: !!columns.length, colorKey: style.colorKey && tracks.some(t => t.metadata?.some(cell => cell.value)),
      highlights: figure.highlights.map(({ x, width, color }) => ({ x, width, color: scalar(color) })),
    },
    tracks,
  };
}
