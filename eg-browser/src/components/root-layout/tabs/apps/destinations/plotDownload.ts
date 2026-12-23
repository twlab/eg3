import { downloadBlob, downloadFigure, figureName, pngBlob, type Figure } from "@/lib/figureDownload";
import { analysisJSON, type PlotAnalysis } from "./plotAnalysis";
import { scatterFromMeans } from "./plotData";
import { plotTables } from "./plotTables";

export type PlotFormat = "svg" | "png" | "tsv" | "csv" | "json" | "zip";

// Freeze one frame before waiting for PNG decoding or loading the ZIP writer.
// Keep the axes, clipping paths, legend, selection opacity and heatmap raster.
function staticPlot(svg: SVGSVGElement, analysis: PlotAnalysis) {
  const copy = svg.cloneNode(true) as SVGSVGElement;
  copy.removeAttribute("class");
  copy.setAttribute("role", "img");
  copy.querySelectorAll('[data-overlay], rect[fill="transparent"]').forEach(el => el.remove());
  copy.querySelectorAll("[data-mode]").forEach(el => el.removeAttribute("data-mode"));
  copy.querySelectorAll('[role="button"]').forEach(el => {
    for (const attr of ["role", "tabindex", "aria-pressed"]) el.removeAttribute(attr);
  });
  if (analysis.kind === "heatmap" && copy.querySelectorAll('image[href^="data:image/png"]').length !== analysis.tracks.length) {
    throw new Error("The heatmap could not be drawn. Download the values or try fewer regions.");
  }
  // Set intrinsic dimensions before decoding the SVG so PNG text and marks
  // render at the requested resolution. The original viewBox stays fixed.
  const { width, height } = svg.viewBox.baseVal;
  return (scale: number): Figure => {
    const w = Math.round(width * scale);
    const h = Math.round(height * scale);
    copy.setAttribute("width", String(w));
    copy.setAttribute("height", String(h));
    return { svg: new XMLSerializer().serializeToString(copy), width: w, height: h };
  };
}

function method(a: PlotAnalysis) {
  const weighted = [
    "Method: covered-bases. Clip records to each interval and weight scores by the number of overlapping bases.",
    "Divide by covered bases only. A measured zero counts. No coverage leaves a blank value.",
  ];
  if (a.kind === "scatter") {
    const { points, correlation } = scatterFromMeans(a.regions, a.means);
    return [
      ...(a.version === 2
        ? [...weighted, "x_covered_bp and y_covered_bp count bases separately for each track in the region."]
        : ["Each coordinate is the unweighted mean of the track records in a region."]),
      "Blank cells indicate missing means. Only rows with paired=true appear in the plot.",
      "Pearson R = " + (Number.isFinite(correlation) ? correlation : "unavailable") +
        " across " + points.length + " complete pairs.",
      "The selected flag marks highlighted points. Selection and zoom do not change R.",
    ];
  }
  const lines = [
    "Requested bins per region = " + a.dataPoints + ". Bin numbers start at 1 in strand order.",
    "Bin widths round to whole bases (minimum 1). The last genomic bin ends at the region boundary.",
    ...(a.version === 2 ? [
      ...weighted, "covered_bp counts measured bases in each bin. Uncovered bins are omitted from box statistics.",
    ] : [
      "In genomic order, assign each record to the first bin ending at or beyond its end,",
      "or to the last bin if the record extends farther. Sum value × record length in each bin.",
      "Divide by the bin width. Empty bins contribute zero.",
    ]),
    "Shorter rows may have fewer bins. The table omits positions beyond the end of a row.",
  ];
  if (a.kind === "box") lines.push(
    "summary.tsv describes the boxes across regions at each bin using type 5 sample quantiles.",
    "Whiskers extend to the outermost values within 1.5 interquartile ranges of the box.",
  );
  if (a.kind === "line") lines.push("The hidden flag marks lines switched off in the legend.");
  if (a.kind === "heatmap") {
    if (!a.layout) {
      lines.push("The SVG embeds the heatmap as one raster image. The first row is at the bottom.");
    } else {
      const { order, k, shared } = a.layout;
      const description = {
        original: "input order",
        high: "highest mean first",
        low: "lowest mean first",
        peak: "position of the first maximum from 5′ to 3′",
        cluster: "clustered profiles",
      }[order];
      lines.push(
        "The SVG embeds one raster per track. Color scales are " + (shared ? "shared." : "independent."),
        "display_row starts at 1 at the top. track_id starts at 1 in the track list above.",
        "All tracks follow the first track's row order (" + description + ").",
      );
      if (order === "high" || order === "low") lines.push(a.version === 2
        ? "Each mean weights bins by their covered bases, with missing rows last."
        : "Each mean gives every bin equal weight.");
      if (order === "cluster") lines.push(
        "Deterministic k-means uses the first track's unscaled scores and requests " + k + " clusters.",
        "Only complete rows with the most common bin count among complete rows participate. Ties favor more bins.",
        "No gaps are imputed. Cluster 0 means unassigned. Clusters are ordered by decreasing mean signal.",
      );
    }
  }
  return lines;
}

function readme(a: PlotAnalysis, png: Figure) {
  const scatter = a.kind === "scatter";
  const app = scatter ? "Scatter Plot" : "Gene Plot";
  const { type, upstream, downstream } = a.flanking;
  const anchor = ["whole region", "transcription start", "transcription end"][type];
  return [
    "WashU Epigenome Browser v" + a.browserVersion + " · " + app + " (" + a.kind + ")",
    "Assembly  " + a.genome,
    "Region set  " + a.setName + " (" + a.regions.length + " regions)",
    "Flanks  " + anchor + ", " + upstream + " bp upstream and " + downstream + " bp downstream",
    ...a.tracks.map((track, i) => (scatter ? ["X", "Y"][i] : "Track") + "  " + track.label + " (" + track.type + ")"),
    "",
    "Reopen this analysis",
    "In the same assembly, choose Apps → " + app + " → Open analysis and select analysis.json.",
    "This restores the saved plot and values. To recompute, select the source tracks and click Plot.",
    "The archive does not include track files. Updated files may produce different values.",
    "",
    "Read the results",
    "figure.svg and figure.png (" + png.width + " × " + png.height + " px) show the current view.",
    a.layout ? "values.tsv follows display order, even after zooming. region_id starts at 1 in input order."
      : "values.tsv contains all regions in input order, even after zooming. Region IDs start at 1.",
    "Coordinates include flanks and use zero-based starts and exclusive ends.",
    "Text that could be a spreadsheet formula is prefixed with an apostrophe.",
    ...(a.version === 1 && a.tracks.some(t => t.type === "bedgraph")
      ? ["Indexed bedGraph reads may subsample intervals with more than 100,000 records."] : []),
    ...method(a),
    "",
    "Before sharing, review labels, source addresses and values outside the current view.",
    "The SVG can contain marks clipped by the axes. Use PNG to share only the visible pixels.",
    "",
  ].join("\n");
}

export async function plotArchive(analysis: PlotAnalysis, svg: string, raster: Figure) {
  const [png, { strToU8, zipSync }] = await Promise.all([pngBlob(raster, 1), import("fflate")]);
  const tables = plotTables(analysis, "\t");
  const bytes = zipSync({
    "figure.svg": strToU8(svg),
    "figure.png": [new Uint8Array(await png.arrayBuffer()), { level: 0 }],
    "analysis.json": strToU8(analysisJSON(analysis)),
    "README.txt": strToU8(readme(analysis, raster)),
    ...Object.fromEntries(Object.entries(tables).map(([name, text]) => [name, strToU8(text)])),
  }, { level: 1 });
  return new Blob([bytes], { type: "application/zip" });
}

export async function downloadPlot(
  svg: SVGSVGElement, analysis: PlotAnalysis, format: PlotFormat, scale: number,
): Promise<void> {
  const base = figureName("", "", [analysis.kind, analysis.genome, analysis.setName].join("-"));
  const filename = base + "." + format;
  if (format === "json") {
    return downloadBlob(new Blob([analysisJSON(analysis)], { type: "application/json;charset=utf-8" }), filename);
  }
  if (format === "csv" || format === "tsv") {
    const mime = format === "csv" ? "text/csv" : "text/tab-separated-values";
    const tables = plotTables(analysis, format === "csv" ? "," : "\t");
    return downloadBlob(new Blob([tables["values." + format]], { type: mime + ";charset=utf-8" }), filename);
  }
  const frame = staticPlot(svg, analysis);
  if (format === "svg") return downloadFigure(frame(1), "svg", base, 1);
  if (format === "png") return downloadFigure(frame(scale), "png", base, 1);
  downloadBlob(await plotArchive(analysis, frame(1).svg, frame(scale)), filename);
}
