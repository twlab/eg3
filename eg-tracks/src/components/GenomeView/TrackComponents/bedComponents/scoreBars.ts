import { scaleLinear, type ScaleLinear } from "d3-scale";
import { ScaleChoices } from "../../../../models/ScaleChoices";

const TOP_PADDING = 2;
type ScoreReader = (feature: any, index?: number) => number | undefined;

export interface BarScale {
  /** score -> y pixel, max at the top (same orientation as numerical tracks) */
  scale: ScaleLinear<number, number>;
  /** An auto-scaled row with no nonzero scores needs no numeric axis. */
  isFlat: boolean;
}

/**
 * Builds the y scale of a score barplot, which also drives the legend axis.
 * With an auto scale the domain covers the scores of the items inside the view
 * window (all drawn items when no view window is given).
 *
 * @param getScore Reader for the selected score on each raw feature
 * @param {PlacedFeatureGroup[]} placements - arranged items of the track
 * @param {object} options - track options (yScale, yMax, yMin, scoreIndex)
 * @param {number} height - height of the track in pixels
 * @param {OpenInterval} [viewWindow] - visible x range of the drawn region
 */
export function computeBarScale(
  getScore: ScoreReader,
  placements: any[],
  options: any,
  height: number,
  viewWindow?: { start: number; end: number },
): BarScale {
  let min = 0;
  let max = 0;
  let isFlat = false;
  if (options.yScale === ScaleChoices.FIXED) {
    max = Number(options.yMax);
    min = Number(options.yMin) || 0;
  } else {
    let maxInView = -Infinity;
    let minInView = Infinity;
    let maxOverall = -Infinity;
    let minOverall = Infinity;
    for (const group of placements || []) {
      for (const placement of group.placedFeatures || []) {
        const score = getScore(placement.feature, options.scoreIndex);
        if (score === undefined || !Number.isFinite(score)) {
          continue;
        }
        maxOverall = Math.max(maxOverall, score);
        minOverall = Math.min(minOverall, score);
        const xSpan = placement.xSpan;
        if (
          !viewWindow ||
          (xSpan.end > viewWindow.start && xSpan.start < viewWindow.end)
        ) {
          maxInView = Math.max(maxInView, score);
          minInView = Math.min(minInView, score);
        }
      }
    }
    // No scored item inside the view window: fall back to everything drawn.
    const hasInView = Number.isFinite(maxInView);
    max = hasInView ? maxInView : maxOverall;
    min = hasInView ? minInView : minOverall;
    max = Number.isFinite(max) ? Math.max(max, 0) : 0;
    min = Number.isFinite(min) ? Math.min(min, 0) : 0;
    isFlat = max === 0 && min === 0;
  }
  if (!Number.isFinite(max) || !Number.isFinite(min) || max <= min) {
    min = Number.isFinite(min) ? min : 0;
    max = min + 1; // keep the scale usable whatever the options say
  }
  const scale = scaleLinear()
    .domain([max, min])
    .range([TOP_PADDING, height])
    .clamp(true);
  return { scale, isFlat };
}

/**
 * Reduces the items of a barplot to what can actually be seen. Zoomed out, a
 * dense file puts many sub-pixel items on the same pixel column, where only
 * the tallest bar shows; drawing just that one keeps the number of SVG
 * elements bounded by the track's width instead of the file's size. Items at
 * least a pixel wide are all kept.
 *
 * @param getScore Reader for the selected score on each raw feature
 * @param {PlacedFeatureGroup[]} placements - arranged items of the track
 * @param {number} scoreIndex - which score the bars show
 * @return {PlacedFeatureGroup[]} a single group holding the items to draw
 */
export function thinBars(getScore: ScoreReader, placements: any[], scoreIndex: number = 0) {
  const kept: any[] = [];
  const tallestByColumn = new Map<number, { placement: any; size: number }>();
  for (const group of placements || []) {
    for (const placement of group.placedFeatures || []) {
      const { xSpan } = placement;
      if (xSpan.end - xSpan.start >= 1) {
        kept.push(placement);
        continue;
      }
      const column = Math.floor(xSpan.start);
      const size = Math.abs(
        getScore(placement.feature, scoreIndex) ?? 0,
      );
      const tallest = tallestByColumn.get(column);
      if (!tallest || size > tallest.size) {
        tallestByColumn.set(column, { placement, size });
      }
    }
  }
  tallestByColumn.forEach(({ placement }) => kept.push(placement));
  return [{ row: 0, placedFeatures: kept }];
}
