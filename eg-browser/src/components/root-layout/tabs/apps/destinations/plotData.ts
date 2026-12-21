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

export function genePlotRows(regions: Feature[], signals: NumericalFeature[][], dataPoints: number) {
  let hasSignal = false;
  const rows = regions.map((region, index) => {
    const { start, end } = region.locus;
    // Retain the original rounded bin width and final partial bin. Short
    // intervals need a minimum step of one base and may have fewer bins.
    const step = Math.max(1, Math.round((end - start) / dataPoints));
    const lefts = range(start, end - step / 2, step);
    const rights = lefts.map((left, i) => (i === lefts.length - 1 ? end : left + step));
    const totals = lefts.map(() => 0);
    for (const item of signals[index] ?? []) {
      if (!totals.length || !Number.isFinite(item.value)) continue;
      hasSignal = true;
      // As in the original Gene Plot, each record contributes its whole
      // length-weighted value to the bin containing its end coordinate.
      const bin = Math.min(sortedIndex(rights, item.locus.end), totals.length - 1);
      totals[bin] += item.locus.getLength() * Number(item.value);
    }
    const values = totals.map((sum, i) => sum / (rights[i] - lefts[i]));
    if (!region.getIsForwardStrand()) values.reverse();
    return { name: region.getName(), values };
  });
  return hasSignal ? rows : [];
}

export function scatterPlotPoints(
  regions: Feature[],
  xValues: NumericalFeature[][],
  yValues: NumericalFeature[][],
) {
  const points = regions.flatMap((region, index) => {
    // Average records, not bases. Drop incomplete pairs together so region
    // labels and both coordinates always refer to the same interval.
    const x = meanBy(xValues[index], (item) => Number(item.value));
    const y = meanBy(yValues[index], (item) => Number(item.value));
    return Number.isFinite(x) && Number.isFinite(y) ? [{ name: region.getName(), x, y }] : [];
  });
  const xs = points.map((point) => point.x);
  const ys = points.map((point) => point.y);
  const correlation = xs.some((x) => x !== xs[0]) && ys.some((y) => y !== ys[0]) ? pcorr(xs, ys) : NaN;
  return { points, correlation: Number.isFinite(correlation) ? correlation : NaN };
}
