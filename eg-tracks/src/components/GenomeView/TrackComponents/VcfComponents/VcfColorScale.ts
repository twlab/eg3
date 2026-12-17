import { scaleLinear } from "d3-scale";
import { VcfColorScaleKeys } from "../../../../trackConfigs/config-menu-models.tsx/DisplayModes";
import { getVariant } from "./Vcf";

interface VcfColorOptions {
  colorScaleKey?: string;
  lowValueColor?: string;
  highValueColor?: string;
}

/** Use the same field to determine the visible range and to color each variant. */
export function makeVcfColorScale(
  placements: ReadonlyArray<{ feature: unknown }> = [],
  { colorScaleKey, lowValueColor = "red", highValueColor = "blue" }: VcfColorOptions,
) {
  function score(feature: unknown): number {
    const variant = getVariant(feature);
    const value = colorScaleKey === VcfColorScaleKeys.AF
      ? variant.INFO?.AF?.[0]
      : variant.QUAL;
    return Number.isFinite(value) ? value : 0;
  }

  const max = placements.reduce(
    (highest, { feature }) => Math.max(highest, score(feature)),
    0,
  );
  const scale = scaleLinear<string>()
    .domain([0, max || 1])
    .range([lowValueColor, highValueColor])
    .clamp(true);
  return (feature: unknown) => scale(score(feature));
}
