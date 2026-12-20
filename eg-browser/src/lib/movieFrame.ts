import type { MovieSource } from "wuepgg3-track/src/lib/MovieFrames";

export const MAX_MOVIE_FRAMES = 1000;

export function movieLocus(primary?: string, assembly?: string, region?: string | null) {
  const name = primary && assembly && assembly !== primary ? assembly + " aligned to " + primary : primary || assembly;
  return [name, region].filter(Boolean).join(" · ");
}

// Track canvases can contain several windows of preloaded data. Use the
// actual viewport, including the sticky legend, and convert CSS to device px.
export function plotCrop(
  canvas: { left: number; width: number; height: number },
  pixels: number,
  viewLeft: number,
  viewRight: number,
) {
  if (canvas.height <= 0 || canvas.width <= 0 || pixels <= 0 || viewRight <= viewLeft ||
      canvas.left > viewLeft + 1 || canvas.left + canvas.width < viewRight - 1) return null;
  const ratio = pixels / canvas.width;
  const x = Math.max(0, Math.round((viewLeft - canvas.left) * ratio));
  const end = Math.min(pixels, Math.round((viewRight - canvas.left) * ratio));
  return end > x ? { x, width: end - x } : null;
}

export function visiblePlot({ canvas, id }: MovieSource) {
  const row = canvas.closest<HTMLElement>("[data-eg-track-row]");
  const viewport = canvas.closest<HTMLElement>("[data-eg-scroll-root]");
  if (!canvas.isConnected || !viewport?.offsetWidth || !row || row.dataset.egTrackRow !== id ||
      row.getAttribute("aria-busy") === "true") return null;
  const rect = viewport.getBoundingClientRect();
  const legend = Number(row.dataset.egLegendWidth) * rect.width / viewport.offsetWidth;
  const crop = plotCrop(canvas.getBoundingClientRect(), canvas.width, rect.left + legend, rect.right);
  if (!crop || !canvas.height) return null;
  return {
    ...crop,
    height: canvas.height,
    flipped: !!canvas.closest("[data-track-flipped], [data-track-flipped-row]"),
  };
}

export type Plot = NonNullable<ReturnType<typeof visiblePlot>>;

export function movieSize(plot: Plot, labeled: boolean) {
  // Preserve the plot aspect ratio and pad odd dimensions for AVC.
  const scale = Math.min(1, 1920 / plot.width, 1080 / plot.height);
  const width = Math.max(1, Math.round(plot.width * scale));
  const height = Math.max(1, Math.round(plot.height * scale));
  const header = labeled ? (width < 480 ? 52 : width < 1280 ? 36 : 48) : 0;
  return {
    width: 2 * Math.ceil(Math.max(32, width) / 2),
    height: 2 * Math.ceil(Math.max(32, height + header) / 2),
    plotWidth: width, plotHeight: height, header,
  };
}

function fit(ctx: CanvasRenderingContext2D, text: string, max: number) {
  if (ctx.measureText(text).width <= max) return text;
  let lo = 0, hi = text.length;
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (ctx.measureText(text.slice(0, mid) + "…").width <= max) lo = mid;
    else hi = mid - 1;
  }
  return text.slice(0, lo) + "…";
}

export function moviePainter(canvas: HTMLCanvasElement, source: MovieSource, plot: Plot,
  labels: boolean, title: string, locus: string) {
  const { width, height, header, plotWidth, plotHeight } = movieSize(plot, labels);
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d", { alpha: false, willReadFrequently: true });
  if (!ctx) throw new Error("Could not create a movie canvas.");
  return (index: number) => {
    const frame = index % source.count;
    const current = visiblePlot(source);
    if (!current || current.width !== plot.width || current.height !== plot.height ||
        current.x !== plot.x || current.flipped !== plot.flipped) {
      throw new Error("The view changed. Wait for the track to load and try again.");
    }
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, width, height);
    ctx.save();
    try {
      if (plot.flipped) {
        ctx.translate(0, header + plotHeight);
        ctx.scale(1, -1);
      }
      source.draw(frame, ctx, plot.x, 0, plot.width, plot.height,
        0, plot.flipped ? 0 : header, plotWidth, plotHeight);
    } finally {
      ctx.restore();
    }
    if (!header) return;
    const font = width >= 1280 ? 20 : 14;
    const compact = width < 480;
    const y = compact ? 15 : header / 2;
    ctx.fillStyle = "#edf3f9";
    ctx.fillRect(0, 0, width, header);
    ctx.textBaseline = "middle";
    ctx.font = "600 " + font + "px system-ui, sans-serif";
    ctx.fillStyle = "#145b99";
    const counter = (frame + 1) + " / " + source.count;
    ctx.fillText(counter, 10, y);
    const left = 24 + ctx.measureText(counter).width;
    ctx.font = (font - 1) + "px system-ui, sans-serif";
    const region = fit(ctx, locus, compact ? width - 20 : width * 0.47);
    const right = compact ? width : width - ctx.measureText(region).width;
    ctx.fillStyle = "#50657a";
    ctx.fillText(region, compact ? 10 : right - 10, compact ? 37 : y);
    ctx.font = "600 " + font + "px system-ui, sans-serif";
    ctx.fillStyle = "#202832";
    ctx.fillText(fit(ctx, source.label(frame) || title, right - left - 20), left, y);
  };
}
