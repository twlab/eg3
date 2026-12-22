import { ascending, bisectLeft, bisectRight, extent, max, pathRound, type ScaleLinear } from "d3";
import type { GenePlotData, PlotProps } from "./plotData";

export type Pair = [number, number];
export type View = { x: Pair; y: Pair };
export type Scale = ScaleLinear<number, number>;

export function isMeasured(value: number | null | undefined): value is number {
  return Number.isFinite(value);
}

// Use one path per region, including dots for isolated measurements. A lone
// move-to in an SVG line can disappear when the chart is exported.
export function linePath(values: (number | null)[], x: Scale, y: Scale) {
  const path = pathRound(3);
  values.forEach((value, i) => {
    if (!isMeasured(value)) return;
    const px = x(i + 1), py = y(value);
    if (isMeasured(values[i - 1])) path.lineTo(px, py);
    else if (isMeasured(values[i + 1])) path.moveTo(px, py);
    else {
      path.moveTo(px + 1, py);
      path.arc(px, py, 1, 0, 2 * Math.PI);
    }
  });
  return path.toString();
}

// Preserve the original Gene Plot's linear quantiles (Hyndman–Fan type 5).
// d3.quantileSorted uses type 7, which gives different boxes for small sets.
export function boxSummary(values: (number | null | undefined)[]) {
  const sorted = values.filter(isMeasured).sort(ascending);
  if (!sorted.length) return null;
  function quantile(p: number) {
    const index = Math.max(0, Math.min(sorted.length - 1, sorted.length * p - 0.5));
    const fraction = index % 1;
    return sorted[Math.floor(index)] * (1 - fraction) + sorted[Math.ceil(index)] * fraction;
  }

  const q1 = quantile(0.25);
  const q3 = quantile(0.75);
  const fence = 1.5 * (q3 - q1);
  const first = bisectLeft(sorted, q1 - fence);
  const last = bisectRight(sorted, q3 + fence) - 1;
  return {
    count: sorted.length,
    low: Math.min(q1, sorted[first]),
    q1,
    median: quantile(0.5),
    q3,
    high: Math.max(q3, sorted[last]),
    outliers: sorted.slice(0, first).concat(sorted.slice(last + 1)),
  };
}

export function summarizeBins(rows: GenePlotData["rows"]) {
  const count = max(rows, (row) => row.values.length) ?? 0;
  return Array.from({ length: count }, (_, i) => boxSummary(rows.map((row) => row.values[i])));
}

function padded(values: Iterable<number | null>): Pair {
  const [min, max] = extent(values, v => isMeasured(v) ? v : undefined);
  if (min === undefined || max === undefined) return [0, 1];
  const margin = (max - min || Math.abs(max) || 1) * 0.07;
  return [min - margin, max + margin];
}

export function plotExtent(data: PlotProps): View {
  if (data.kind === "scatter") {
    return { x: padded(data.points.map((p) => p.x)), y: padded(data.points.map((p) => p.y)) };
  }
  const bins = max(data.rows, (row) => row.values.length) ?? 0;
  return {
    x: [0.5, bins + 0.5],
    y: data.kind === "heatmap" ? [-0.5, data.rows.length - 0.5] : padded(data.rows.flatMap((row) => row.values)),
  };
}

// Keep both axes inside the initial domain when zooming or panning.
export function constrain([start, stop]: Pair, [min, max]: Pair): Pair {
  const span = Math.min(max - min, Math.max((max - min) / 1000, stop - start));
  const lo = Math.max(min, Math.min(max - span, start));
  return [lo, lo + span];
}

export function zoomAxis([lo, hi]: Pair, factor: number, bounds: Pair): Pair {
  const delta = ((hi - lo) * (factor - 1)) / 2;
  return constrain([lo - delta, hi + delta], bounds);
}
