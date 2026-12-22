import meanBy from "lodash/meanBy";
import range from "lodash/range";
import sortedIndex from "lodash/sortedIndex";
import type { Feature, NumericalFeature } from "wuepgg3-track";
import { pcorr } from "wuepgg3-track/src/models/util";

export type GenePlotData = {
  rows: { name: string; values: (number | null)[]; coveredBases?: number[] }[];
};

export type ScatterPlotData = {
  points: { name: string; x: number; y: number; xBases?: number; yBases?: number }[];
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

export class PlotSignalError extends Error {}

// The bins partition the region in increasing genomic order. Walk records and
// bin ends together, with storage proportional to the bin count, not the span.
function weightedBins(region: Feature, records: NumericalFeature[], rights: number[]) {
  const { chr, start, end } = region.locus;
  const totals = rights.map(() => 0);
  const coveredBases = rights.map(() => 0);
  // Most readers already return sorted records. Keep shared input arrays intact.
  const unsorted = records.some((item, i) => i > 0 && item.locus.start < records[i - 1].locus.start);
  const ordered = unsorted ? [...records].sort((a, b) => a.locus.start - b.locus.start) : records;
  let lastEnd = start;
  let bin = 0;
  for (const { locus, value } of ordered) {
    if (locus.end <= start || locus.start >= end) continue;
    if (locus.chr !== chr || !Number.isSafeInteger(locus.start) || !Number.isSafeInteger(locus.end) ||
        locus.start < 0 || locus.start >= locus.end || value === undefined || !Number.isFinite(value)) {
      throw new PlotSignalError(`Invalid signal in ${region.getName()}. Check the chromosome, interval and score.`);
    }
    let left = Math.max(start, locus.start);
    const right = Math.min(end, locus.end);
    if (left < lastEnd) {
      throw new PlotSignalError(`Overlapping signal records in ${region.getName()}. Use one score per base.`);
    }
    lastEnd = right;
    while (left < right) {
      while (rights[bin] <= left) bin++;
      const stop = Math.min(right, rights[bin]);
      totals[bin] += value * (stop - left);
      coveredBases[bin] += stop - left;
      left = stop;
    }
  }
  const values = totals.map((total, i) => {
    if (!Number.isFinite(total)) throw new PlotSignalError(`Signal in ${region.getName()} is too large to average.`);
    return coveredBases[i] ? total / coveredBases[i] : null;
  });
  return { values, coveredBases };
}

export function weightedGenePlotRows(regions: Feature[], signals: NumericalFeature[][], dataPoints: number) {
  const rows = regions.map((region, i) => {
    const { start, end } = region.locus;
    const { rights } = genePlotBins(start, end, dataPoints);
    const { values, coveredBases } = weightedBins(region, signals[i] ?? [], rights);
    if (region.getIsReverseStrand()) {
      values.reverse();
      coveredBases.reverse();
    }
    return { name: region.getName(), values, coveredBases };
  });
  return rows.some(row => row.coveredBases.some(n => n > 0)) ? rows : [];
}

export type ScatterMean = { x: number | null; y: number | null; xBases?: number; yBases?: number };

export function weightedScatterMeans(
  regions: Feature[],
  xValues: NumericalFeature[][],
  yValues: NumericalFeature[][],
) {
  return regions.map((region, i) => {
    const rights = [region.locus.end];
    const x = weightedBins(region, xValues[i] ?? [], rights);
    const y = weightedBins(region, yValues[i] ?? [], rights);
    return { x: x.values[0], y: y.values[0], xBases: x.coveredBases[0], yBases: y.coveredBases[0] };
  });
}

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
    isPair(mean) ? [{ name: regions[i].name, ...mean }] : [],
  );
  // Pearson R is invariant to offsets. Subtract a reference before computing
  // sums of squares so small differences on a large baseline survive.
  const xs = points.map(point => point.x - points[0].x);
  const ys = points.map(point => point.y - points[0].y);
  const r = xs.some(Boolean) && ys.some(Boolean) ? pcorr(xs, ys) : NaN;
  return { points, correlation: Number.isFinite(r) ? Math.max(-1, Math.min(1, r)) : NaN };
}

export function scatterPlotPoints(
  regions: Feature[],
  xValues: NumericalFeature[][],
  yValues: NumericalFeature[][],
) {
  return scatterFromMeans(regions.map(region => ({ name: region.getName() })), scatterMeans(regions, xValues, yValues));
}
