import { scaleLinear } from "d3-scale";
import type { IOpenInterval } from "../../../../../models/OpenInterval";
import { ScaleChoices } from "../../../../../models/ScaleChoices";

export interface GroupScale {
  scale: ScaleChoices;
  min: Record<string, number>;
  max: Record<string, number>;
}

type Bins = readonly (number | null)[];
type Bounds = { min: number; max: number };

// The cached region includes a full screen on each side for smooth panning.
// Only pixels intersecting the current view should affect the axis.
export function visibleBounds(
  forward: Bins,
  reverse: Bins,
  view: IOpenInterval,
): Bounds {
  let min = 0;
  let max = 0;
  const end = Math.min(Math.ceil(view.end), Math.max(forward.length, reverse.length));
  for (let x = Math.max(0, Math.floor(view.start)); x < end; x++) {
    const positive = forward[x];
    const negative = reverse[x];
    if (positive != null && positive > max && Number.isFinite(positive)) max = positive;
    if (negative != null && negative < min && Number.isFinite(negative)) min = negative;
  }
  return { min, max };
}

export function numericalBounds(
  forward: Bins,
  reverse: Bins,
  view: IOpenInterval,
  options: { yScale?: string; yMin?: number; yMax?: number },
  group?: GroupScale,
): Bounds {
  if (group?.min && group.max) {
    const min = Math.min(...Object.values(group.min));
    const max = Math.max(...Object.values(group.max));
    if (Number.isFinite(min) && Number.isFinite(max) && min < max) return { min, max };
  }
  if (options.yScale === ScaleChoices.FIXED) {
    const min = Number(options.yMin);
    const max = Number(options.yMax);
    if (Number.isFinite(min) && Number.isFinite(max) && min < max) return { min, max };
  }
  const { min, max } = visibleBounds(forward, reverse, view);
  // Preserve the centered zero for ungrouped, two-sided signals.
  if (min < 0 && max > 0) {
    const extent = Math.max(max, -min);
    return { min: -extent, max: extent };
  }
  return { min, max: min === 0 && max === 0 ? 1 : max };
}

export function numericalAxis(min: number, max: number, height: number) {
  const padding = Math.min(2, height / 4);
  // Padding belongs at the outer ends of the signal. For a one-sided
  // domain the baseline sits flush with the opposite edge of the row.
  return scaleLinear()
    .domain([max, min])
    .range([max > 0 ? padding : 0, min < 0 ? height - padding : height])
    .clamp(true);
}
