import React from "react";
import type { BarScale } from "./scoreBars";
import { TranslatableG } from "../geneAnnotationTrackComponents/TranslatableG";
import { getFeatureIsReverseStrand } from "../../../../models/Feature";
import { getHammockScore } from "../../../../models/Hammock";
import OpenInterval from "../../../../models/OpenInterval";

const MIN_BAR_HEIGHT = 1; // keeps zero-score items visible on the baseline

interface HammockBarProps {
  feature: any; // raw hammock record
  xSpan: OpenInterval;
  barScale: BarScale;
  scoreIndex?: number;
  color?: string;
  reverseStrandColor?: string;
  onClick?: (event: React.MouseEvent<SVGGElement, MouseEvent>, feature: any) => void;
}

/**
 * One item of a hammock track in barplot mode: a bar spanning the item, as tall
 * as its score.
 */
function HammockBar({
  feature,
  xSpan,
  barScale,
  scoreIndex = 0,
  color = "blue",
  reverseStrandColor = "red",
  onClick = () => undefined,
}: HammockBarProps) {
  const width = Math.max(xSpan.end - xSpan.start, 1);
  const { scale, isFlat } = barScale;
  const score = getHammockScore(feature, scoreIndex) ?? 0;
  let y: number;
  let barHeight: number;
  if (isFlat) {
    const [top, bottom] = scale.range();
    y = top;
    barHeight = bottom - top;
  } else {
    const zeroY = scale(0);
    barHeight = Math.max(Math.abs(zeroY - scale(score)), MIN_BAR_HEIGHT);
    // Bars grow up from the zero line for positive scores, down for negative.
    y = score >= 0 ? zeroY - barHeight : zeroY;
  }
  const fill = getFeatureIsReverseStrand(feature, "hammock")
    ? reverseStrandColor
    : color;

  return (
    <TranslatableG onClick={(event: any) => onClick(event, feature)}>
      <rect
        x={xSpan.start}
        y={y}
        width={width}
        height={barHeight}
        fill={fill}
        fillOpacity={0.85}
      />
    </TranslatableG>
  );
}

export default HammockBar;
