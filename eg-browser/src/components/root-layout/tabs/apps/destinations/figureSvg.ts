import { verticalFlipTransform, type ITrackModel } from "wuepgg3-track";
import { layoutLabels } from "@/lib/figureLabels";
import { needsUnicodeFont, type Figure } from "@/lib/figureDownload";

export interface Snapshot {
  tracks: ITrackModel[];
  trackData: Record<string, any>;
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

export function readRow(root: HTMLElement, track: ITrackModel, dividers: number[]) {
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
    subLabels, axes, plots, dividers,
    height: Math.max(root.clientHeight, plots.reduce((h, plot) => h + plot.height, 0)),
  };
}

export type Row = NonNullable<ReturnType<typeof readRow>>;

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

// Build one self-contained source for the fit preview, SVG, PDF and PNG.
// All x positions remain in browser pixels, independent of preview zoom.
export function composeFigure(snapshot: Snapshot, rows: Row[], style: Styling): Figure {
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
  const width = left + snapshot.windowWidth;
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
    const header = layoutLabels({ label: text, subLabels: [], width: width - 12,
      height: 0, fontSize: size, color: fg }, measure);
    for (const line of header.lines) root.append(label(line.text, 5, y + line.y, line.size, line.color));
    y += header.height + 5;
  }
  const top = y;
  rows.forEach((row, index) => {
    const axisWidth = Math.max(0, ...row.axes.map(axis => axis.width));
    const legend = layoutLabels({
      label: row.label, chromosome: row.chromosome, subLabels: row.subLabels,
      width: left - axisWidth - 12, height: row.height, fontSize: style.fontSize,
      color: row.color || fg,
    }, measure);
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
    root.append(group);
    y += legend.height;
    if (style.dividers && index < rows.length - 1) {
      root.append(element("line", { x1: 0, x2: width, y1: y + 2, y2: y + 2, stroke: rule }));
    }
    if (index < rows.length - 1) y += 5;
  });
  const height = y + 5;
  root.setAttribute("height", String(height));
  root.setAttribute("viewBox", [0, 0, width, height].join(" "));
  clip.append(element("rect", { x: left, y: top, width: snapshot.windowWidth, height: y - top }));
  if (style.background !== "Transparent") root.prepend(element("rect", { width, height, fill: bg }));
  if (style.highlights) {
    for (const item of snapshot.highlights) {
      if (item.display === false) continue;
      const start = left + item.xPos - snapshot.xOffset;
      const x = Math.max(left, start);
      const end = Math.min(width, start + item.width);
      if (end > x) root.append(element("rect", { x, y: top, width: end - x, height: y - top, fill: item.color }));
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
  return { svg, width, height, unsupportedPdfText };
}
