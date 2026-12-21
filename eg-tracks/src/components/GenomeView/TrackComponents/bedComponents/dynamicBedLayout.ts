import max from "lodash/max";
import { getFeatureName } from "../../../../models/Feature";

export const TOP_PADDING = 2;
export const ROW_VERTICAL_PADDING = 2;

export const getBedPadding = (bed: any, rowHeight: number) =>
  getFeatureName(bed).length * rowHeight + 2;

export const getHeight = (
  results: any[],
  rowHeight: number,
  maxRows: number,
) => {
  // `_.max([])` is undefined (empty/initial data), which would make rowsToDraw
  // NaN and propagate an invalid `maxHeight` into the legend — clamp to 0 first.
  const maxRow = max(results.map((r) => r.numRowsAssigned ?? 0)) ?? 0;
  let rowsToDraw = Math.min(maxRow, maxRows);
  if (!(rowsToDraw >= 1)) {
    rowsToDraw = 1;
  }
  return rowsToDraw * (rowHeight + ROW_VERTICAL_PADDING) + TOP_PADDING;
};
