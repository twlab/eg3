import type { SegmentFeature } from "../../../../models/SegmentFeature";
import type { FourDnFeature } from "../../../../models/FourDnFeature";
import { getContrastingColor } from "../../../../models/util";

type Span = { start: number; end: number };
type Item = SegmentFeature | FourDnFeature;
interface Props {
  placement: { feature: Item; xSpan: Span };
  y: number;
  options: {
    color: string;
    rowHeight: number;
    segmentColors?: Parameters<SegmentFeature["getColor"]>[0];
  };
  viewWindow?: Span;
  onClick?: (event: React.MouseEvent<SVGGElement>, item: Item) => void;
}

export function imageCount(count: number) {
  return count === 1 ? "1 image" : count + " images";
}

/** Use the same SVG for the interactive track and exported figures. */
export default function IndexedAnnotation({ placement, y, options, viewWindow, onClick }: Props) {
  const { feature, xSpan } = placement;
  if (xSpan.end <= xSpan.start) return null;
  const width = Math.max(2, xSpan.end - xSpan.start);
  const height = options.rowHeight;
  const isImage = "images" in feature;
  const color = isImage ? options.color : feature.getColor(options.segmentColors);
  const title = isImage ? imageCount(feature.images.length)
    : feature.segmentValue ? feature.category + ": " + feature.segmentValue : feature.category;
  const left = Math.max(xSpan.start, viewWindow?.start ?? xSpan.start);
  const right = Math.min(xSpan.end, viewWindow?.end ?? xSpan.end);
  const short = isImage ? String(feature.images.length) : feature.segmentValue;
  const label = title.length * 7 + 10 <= right - left ? title : short;

  return (
    <g className={isImage ? "eg-4dn-region" : "eg-segment"}
      style={{ cursor: "pointer" }} onClick={event => onClick?.(event, feature)}>
      <rect x={xSpan.start} y={y} width={width} height={height}
        rx={isImage ? 3 : 0} fill={color} />
      {label && height >= 14 && label.length * 7 + 6 <= right - left && (
        <text x={(left + right) / 2} y={y + height / 2}
          textAnchor="middle" dominantBaseline="central" fontSize={11}
          fontWeight={500} fill={getContrastingColor(color)}>
          {label}
        </text>
      )}
    </g>
  );
}
