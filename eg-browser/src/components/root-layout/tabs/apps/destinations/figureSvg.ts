import { verticalFlipTransform, type DisplayedRegionModel, type ITrackModel, type OpenInterval } from "wuepgg3-track";
import { layoutLabels } from "@/lib/figureLabels";
import { needsUnicodeFont, type Figure } from "@/lib/figureDownload";

export interface Snapshot {
  capturedAt: string;
  intervals: { chromosome: string; start: number; end: number; strand: "+" | "-" }[];
  tracks: ITrackModel[];
  trackData: Record<string, {
    trackModel: ITrackModel;
    configOptions: Record<string, unknown>;
    trackState: { groupScale?: unknown };
    visData?: {
      visRegion: DisplayedRegionModel;
      viewWindowRegion: DisplayedRegionModel;
      viewWindow: OpenInterval;
    };
    metadataCells?: MetadataCell[];
  }>;
  skipped: string[];
  genome: string;
  region: string;
  windowWidth: number;
  legendWidth: number;
  viewWindow: { start: number; end: number };
  xOffset: number;
  selectedRegionSet?: boolean;
  highlights: { display: boolean; color: string; xPos: number; width: number }[];
}

export interface Styling {
  title: string;
  background: "White" | "Dark" | "Transparent";
  fontSize: number;
  labelWidth: number;
  coordinates: boolean;
  dividers: boolean;
  highlights: boolean;
  metadata: boolean;
  colorKey: boolean;
}

interface Layer {
  svg: SVGSVGElement;
  width: number;
  height: number;
}

// Measure the renderer's SVG while mounted. No live viewer nodes or HTML
// legends are needed after this pass, even when the user changes the layout.
function layer(source: SVGSVGElement, flipped: boolean): Layer {
  const svg = source.cloneNode(true) as SVGSVGElement;
  if (flipped) {
    const labels = source.querySelectorAll("text");
    svg.querySelectorAll("text").forEach((text, i) => {
      const { y, height } = labels[i].getBBox();
      const transform = text.getAttribute("transform") || "";
      text.setAttribute("transform", (transform + " " + verticalFlipTransform(y, height)).trim());
    });
  }
  return { svg, width: source.clientWidth, height: source.clientHeight };
}

interface MetadataCell {
  term: string;
  value: string;
  color: string;
}

export function readRow(root: HTMLElement, track: ITrackModel, dividers: number[], metadata: MetadataCell[] = []) {
  const legends = Array.from(root.querySelectorAll(".TrackLegend-wrap"), node => node.parentElement);
  const axes: Layer[] = [];
  const plots: Layer[] = [];
  for (const svg of root.querySelectorAll("svg")) {
    if (svg.ownerSVGElement || !svg.clientHeight) continue;
    if (legends.some(legend => legend?.contains(svg))) axes.push(layer(svg, false));
    else plots.push(layer(svg, !!track.flip));
  }
  if (!plots.length || root.querySelector("canvas, foreignObject")) return null;
  // Do not embed a remote resource in a downloaded figure or its preview.
  for (const image of root.querySelectorAll("image")) {
    const href = image.getAttribute("href") || image.getAttribute("xlink:href") || "";
    if (!/^data:image\/(png|jpe?g|webp|gif);base64,/i.test(href)) return null;
  }
  const subLabels = Array.from(root.querySelectorAll<HTMLElement>(".TrackLegend-subLabels > *"),
    child => ({ text: child.textContent || "", color: child.style.color }));
  return {
    id: String(track.id), selected: track.isSelected, flipped: track.flip,
    label: root.querySelector(".TrackLegend-label")?.textContent || track.options?.label || track.name || track.type || "Untitled track",
    color: track.options?.legendFontColor,
    background: track.options?.backgroundColor,
    chromosome: root.querySelector(".TrackLegend-chrLabel")?.textContent || "",
    subLabels, axes, plots, dividers, metadata,
    height: Math.max(root.clientHeight, plots.reduce((h, plot) => h + plot.height, 0)),
  };
}

export type Row = NonNullable<ReturnType<typeof readRow>>;

// Record the geometry actually drawn, including extra room for wrapped labels.
export interface ComposedFigure extends Figure {
  labelWidth: number;
  layout: { row: Row; top: number; height: number }[];
  highlights: { x: number; width: number; color: string }[];
}

function element<K extends keyof SVGElementTagNameMap>(
  tag: K, attributes: Record<string, string | number> = {},
) {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, String(value));
  return node;
}

function label(text: string, x: number, y: number, size: number, fill: string) {
  const node = element("text", { x, y, "font-size": size, fill });
  node.textContent = text;
  return node;
}

export function locationText(snapshot: Snapshot) {
  return [snapshot.genome, snapshot.region].filter(Boolean).join("  ·  ");
}

// Only include values belonging to rows in this figure. The same value
// can have a different color in a second data hub, so preserve both pairs.
function appendColorKey(
  root: SVGSVGElement, rows: Row[], columns: MetadataCell[], width: number, y: number,
  size: number, fg: string, rule: string, measure: (text: string, size: number) => number,
) {
  const key = element("g", { id: "metadata-key" });
  root.append(key);
  const lineHeight = Math.ceil(size * 1.3);
  const labelWidth = Math.min(width / 3, Math.max(...columns.map(c => measure(c.term, size))) + 12);
  columns.forEach(({ term }, i) => {
    const values = rows.map(row => row.metadata[i]).filter(cell => cell?.value);
    if (!values.length) return;
    if (!key.hasChildNodes()) y += 6;
    const seen = new Set<string>();
    let x = 5;
    const write = (text: string, color?: string) => {
      const pad = color ? size + 5 : 0;
      if (x > 5 && x + pad + measure(text, size) > width - 5) {
        x = 5;
        y += lineHeight;
      }
      if (color) key.append(element("rect", { x, y: y + 1, width: size, height: size,
        fill: color, stroke: rule, "stroke-width": 0.5 }));
      const entry = layoutLabels({ label: text, subLabels: [], width: width - x - pad - 5,
        height: 0, fontSize: size, color: fg }, measure);
      for (const line of entry.lines) {
        const node = label(line.text, x + pad, y + line.y, size, fg);
        if (!color) node.setAttribute("font-weight", "bold");
        key.append(node);
      }
      x += pad + measure(text, size) + 16;
      y += Math.max(0, entry.height - lineHeight);
    };
    write(term);
    x = Math.max(x, 5 + labelWidth + 10);
    for (const { color, value } of values) {
      const pair = JSON.stringify([color, value]);
      if (seen.has(pair)) continue;
      seen.add(pair);
      write(value, color);
    }
    y += lineHeight + 4;
  });
  return y;
}

// Build one self-contained source for the fit preview, SVG, PDF and PNG.
// All x positions remain in browser pixels, independent of preview zoom.
export function composeFigure(snapshot: Snapshot, rows: Row[], style: Styling): ComposedFigure {
  const layout: ComposedFigure["layout"] = [];
  const highlights: ComposedFigure["highlights"] = [];
  const dark = style.background === "Dark";
  const fg = dark ? "#f5f7fa" : "#202832";
  const bg = dark ? "#222222" : "#ffffff";
  const rule = dark ? "#667480" : "#a7b2bd";
  const font = "Arial, Helvetica, sans-serif";
  const context = document.createElement("canvas").getContext("2d")!;
  const measure = (text: string, size: number) => {
    context.font = size + "px " + font;
    return context.measureText(text).width;
  };
  const left = Math.max(80, Math.round(style.labelWidth || snapshot.legendWidth)) + 1;
  const plotRight = left + snapshot.windowWidth;
  const columns = style.metadata ? rows[0]?.metadata ?? [] : [];
  const cellWidth = Math.max(15, Math.ceil(style.fontSize * 1.25));
  const width = plotRight + columns.length * cellWidth;
  const root = element("svg", { width, "font-family": font });
  const defs = element("defs");
  const clip = element("clipPath", { id: "eg-plot" });
  defs.append(clip);
  root.append(defs);
  let y = 5;

  for (const [text, size] of [
    [style.title.trim(), style.fontSize + 6],
    [style.coordinates ? locationText(snapshot) : "", style.fontSize + 1],
  ] as const) {
    if (!text) continue;
    const header = layoutLabels({ label: text, subLabels: [], width: plotRight - 12,
      height: 0, fontSize: size, color: fg }, measure);
    for (const line of header.lines) root.append(label(line.text, 5, y + line.y, line.size, line.color));
    y += header.height + 5;
  }
  // Use the space beside the title and coordinates. Keep the plot at its
  // original scale, even if a tall heading needs more room above the rows.
  for (const { term } of columns) y = Math.max(y, Math.ceil(measure(term, style.fontSize)) + 10);
  const top = y;
  columns.forEach(({ term }, i) => {
    const x = plotRight + (i + 0.5) * cellWidth + style.fontSize * 0.35;
    const heading = label(term, 0, 0, style.fontSize, fg);
    heading.setAttribute("transform", `translate(${x} ${top - 5}) rotate(-90)`);
    root.append(heading);
  });
  rows.forEach((row, index) => {
    const axisWidth = Math.max(0, ...row.axes.map(axis => axis.width));
    const legend = layoutLabels({
      label: row.label, chromosome: row.chromosome, subLabels: row.subLabels,
      width: left - axisWidth - 12, height: row.height, fontSize: style.fontSize,
      color: row.color || fg,
    }, measure);
    layout.push({ row, top: y, height: legend.height });
    const group = element("g", { id: "track-" + (index + 1) });
    const name = element("title");
    name.textContent = row.label;
    group.append(name);
    for (const line of legend.lines) group.append(label(line.text, 4, y + line.y, line.size, line.color));
    const plotTop = y + Math.floor((legend.height - row.height) / 2);
    const addLayers = (parent: SVGElement, layers: Layer[], x: number) => {
      let offset = plotTop;
      for (const layer of layers) {
        const svg = layer.svg.cloneNode(true) as SVGSVGElement;
        svg.setAttribute("x", String(x));
        svg.setAttribute("y", String(offset));
        parent.append(svg);
        offset += layer.height;
      }
    };
    addLayers(group, row.axes, left - axisWidth);
    const clipped = element("g", { "clip-path": "url(#eg-plot)" });
    if (row.background && !row.background.includes("var(--bg-color")) {
      clipped.append(element("rect", { x: left, y: plotTop, width: snapshot.windowWidth,
        height: row.height, fill: row.background }));
    }
    const dx = -snapshot.viewWindow.start;
    const plot = element("g", { transform: row.flipped
      ? verticalFlipTransform(plotTop, row.height, dx) : "translate(" + dx + " 0)" });
    addLayers(plot, row.plots, left);
    for (const divider of row.dividers) {
      plot.append(element("line", { x1: left + divider, x2: left + divider,
        y1: plotTop, y2: plotTop + row.height, stroke: "gray" }));
    }
    clipped.append(plot);
    group.append(clipped);
    columns.forEach(({ term }, i) => {
      const cellData = row.metadata[i];
      if (!cellData || cellData.term !== term) return;
      const { color, value } = cellData;
      const cell = element("rect", {
        x: plotRight + i * cellWidth + 0.5, y: y + 0.5,
        width: cellWidth - 1, height: legend.height - 1,
        fill: color, stroke: rule, "stroke-width": 0.5,
      });
      const info = element("title");
      info.textContent = term + ": " + (value || "(no value)");
      cell.append(info);
      group.append(cell);
    });
    root.append(group);
    y += legend.height;
    if (style.dividers && index < rows.length - 1) {
      root.append(element("line", { x1: 0, x2: width, y1: y + 2, y2: y + 2, stroke: rule }));
    }
    if (index < rows.length - 1) y += 5;
  });
  const plotBottom = y;
  if (columns.length && style.colorKey) {
    y = appendColorKey(root, rows, columns, width, y, style.fontSize, fg, rule, measure);
  }
  const height = y + 5;
  root.setAttribute("height", String(height));
  root.setAttribute("viewBox", [0, 0, width, height].join(" "));
  clip.append(element("rect", { x: left, y: top, width: snapshot.windowWidth, height: plotBottom - top }));
  if (style.background !== "Transparent") root.prepend(element("rect", { width, height, fill: bg }));
  if (style.highlights) {
    for (const item of snapshot.highlights) {
      if (item.display === false) continue;
      const start = left + item.xPos - snapshot.xOffset;
      const x = Math.max(left, start);
      const end = Math.min(plotRight, start + item.width);
      if (!(end > x)) continue;
      highlights.push({ x: x - left, width: end - x, color: item.color });
      root.append(element("rect", { x, y: top, width: end - x, height: plotBottom - top, fill: item.color }));
    }
  }
  // Vector editors and svg2pdf cannot rely on the browser's stylesheet.
  root.querySelectorAll(".svg-text-bg").forEach(node => node.setAttribute("fill", fg));
  root.querySelectorAll(".svg-line-bg").forEach(node => node.setAttribute("stroke", fg));
  const svg = new XMLSerializer().serializeToString(root)
    .replace(/var\(--font-color(?:,[^)]*)?\)/g, fg)
    .replace(/var\(--bg-color(?:,[^)]*)?\)/g, style.background === "Transparent" ? "transparent" : bg);
  const unsupportedPdfText = Array.from(root.querySelectorAll("text"))
    .some(node => needsUnicodeFont(node.textContent || ""));
  return { svg, width, height, unsupportedPdfText, labelWidth: left - 1, layout, highlights };
}
