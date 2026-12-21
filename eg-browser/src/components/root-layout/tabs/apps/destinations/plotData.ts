import meanBy from "lodash/meanBy";
import range from "lodash/range";
import sortedIndex from "lodash/sortedIndex";
import type { Feature, NumericalFeature } from "wuepgg3-track";
import { pcorr } from "wuepgg3-track/src/models/util";

export type GenePlotData = {
  rows: { name: string; values: number[] }[];
};

export type ScatterPlotData = {
  points: { name: string; x: number; y: number }[];
  correlation: number;
  xLabel: string;
  yLabel: string;
  xColor: string;
  yColor: string;
};

export type PlotProps =
  | (GenePlotData & { kind: "box" | "line" | "heatmap"; color: string })
  | (ScatterPlotData & { kind: "scatter"; color: string; size: number });

// Keep the genomic bounds in ascending order for the record-end lookup.
// The chart and table both use genomicIndex to put bins in display order.
export function genePlotBins(start: number, end: number, dataPoints: number, forward = true) {
  // Retain the original rounded bin width and final partial bin. Short
  // intervals need a minimum step of one base and may have fewer bins.
  const step = Math.max(1, Math.round((end - start) / dataPoints));
  const lefts = range(start, end - step / 2, step);
  const rights = lefts.map((left, i) => (i === lefts.length - 1 ? end : left + step));
  const genomicIndex = (index: number) => forward ? index : lefts.length - 1 - index;
  return { lefts, rights, genomicIndex };
}

export function genePlotRows(regions: Feature[], signals: NumericalFeature[][], dataPoints: number) {
  let hasSignal = false;
  const rows = regions.map((region, index) => {
    const { start, end } = region.locus;
    const { lefts, rights, genomicIndex } = genePlotBins(start, end, dataPoints, region.getIsForwardStrand());
    const totals = lefts.map(() => 0);
    for (const item of signals[index] ?? []) {
      if (!totals.length || !Number.isFinite(item.value)) continue;
      hasSignal = true;
      // As in the original Gene Plot, each record contributes its whole
      // length-weighted value to the bin containing its end coordinate.
      const bin = Math.min(sortedIndex(rights, item.locus.end), totals.length - 1);
      totals[bin] += item.locus.getLength() * Number(item.value);
    }
    const values = totals.map((_, position) => {
      const i = genomicIndex(position);
      return totals[i] / (rights[i] - lefts[i]);
    });
    return { name: region.getName(), values };
  });
  return hasSignal ? rows : [];
}

export type ScatterMean = { x: number | null; y: number | null };

function recordMean(records: NumericalFeature[]) {
  const value = meanBy(records, item => Number(item.value));
  return Number.isFinite(value) ? value : null;
}

// Keep the mean for each axis independently, including regions with only
// one measurement. Only complete pairs enter the chart and correlation.
export function scatterMeans(
  regions: Feature[],
  xValues: NumericalFeature[][],
  yValues: NumericalFeature[][],
): ScatterMean[] {
  return regions.map((_, i) => ({ x: recordMean(xValues[i]), y: recordMean(yValues[i]) }));
}

export function isPair(mean: ScatterMean): mean is { x: number; y: number } {
  return Number.isFinite(mean.x) && Number.isFinite(mean.y);
}

export function scatterFromMeans(regions: { name: string }[], means: ScatterMean[]) {
  const points = means.flatMap((mean, i) =>
    isPair(mean) ? [{ name: regions[i].name, x: mean.x, y: mean.y }] : [],
  );
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const correlation = xs.some((x) => x !== xs[0]) && ys.some((y) => y !== ys[0]) ? pcorr(xs, ys) : NaN;
  return { points, correlation: Number.isFinite(correlation) ? correlation : NaN };
}

export function scatterPlotPoints(
  regions: Feature[],
  xValues: NumericalFeature[][],
  yValues: NumericalFeature[][],
) {
  return scatterFromMeans(regions.map(region => ({ name: region.getName() })), scatterMeans(regions, xValues, yValues));
}
