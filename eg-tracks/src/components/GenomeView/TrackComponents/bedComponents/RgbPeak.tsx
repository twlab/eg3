import type { rgbPeak } from "../../../../models/RgbPeak";
import { getContrastingColor } from "../../../../models/util";
import type { BarScale } from "./scoreBars";
import AnnotationArrows from "../commonComponents/annotation/AnnotationArrows";

type Peak = ReturnType<typeof rgbPeak>;

export const peakScore = (peak: Peak) => peak.score;

interface Props {
  placement: {
    feature: Peak;
    xSpan: { start: number; end: number };
    isReverse: boolean;
  };
  scale: BarScale["scale"];
  onClick?: (event: React.MouseEvent<SVGGElement>, peak: Peak) => void;
}

export default function RgbPeak({ placement, scale, onClick }: Props) {
  const { feature, xSpan, isReverse } = placement;
  if (xSpan.end <= xSpan.start) return null;

  const { color, name, score, strand } = feature;
  const width = Math.max(1, xSpan.end - xSpan.start);
  const baseline = scale(0);
  // A zero score still has a location and can be inspected.
  const height = Math.max(1, baseline - scale(score));
  const arrows = (strand === "+" || strand === "-") && height >= 10 && width >= 10;
  const labelRoom = height - (arrows ? 10 : 0);
  const label = name && name !== "." && name.length * 7 + 8 <= width && labelRoom >= 15;
  const ink = label || arrows ? getContrastingColor(color) : undefined;

  return (
    <g className="eg-rgbpeak" onClick={event => onClick?.(event, feature)}>
      <rect x={xSpan.start} y={baseline - height} width={width} height={height}
        fill={color} fillOpacity={0.9} />
      {arrows && (
        <AnnotationArrows startX={xSpan.start + 3} endX={xSpan.end - 3}
          y={baseline - 10} height={8} isToRight={Boolean(isReverse) === (strand === "-")}
          color={ink} opacity={0.8} />
      )}
      {label && (
        <text x={xSpan.start + width / 2} y={baseline - height + labelRoom / 2}
          fontSize={11} fontWeight={500} textAnchor="middle" dominantBaseline="central" fill={ink}>
          {name}
        </text>
      )}
    </g>
  );
}
