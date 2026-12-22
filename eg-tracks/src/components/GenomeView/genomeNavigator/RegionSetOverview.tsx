import React, { memo } from "react";
import type DisplayedRegionModel from "../../../models/DisplayedRegionModel";

interface OverviewProps {
  viewRegion: DisplayedRegionModel;
  width: number;
  height: number;
}

// This is the draggable navigator, not the figure ruler. Use the same
// cumulative lengths as the tracks, including repeated and reversed loci.
export default memo(function RegionSetOverview({ viewRegion, width, height }: OverviewProps) {
  const segments = viewRegion.getFeatureSegments();
  const scale = width / viewRegion.getWidth();
  let bases = 0;
  let lastTick = -Infinity;
  let ticks = "";
  const labels: React.ReactNode[] = [];
  for (const segment of segments) {
    const left = bases * scale;
    bases += segment.getLength();
    const span = bases * scale - left;
    // Coalesce close boundaries into one path. Thousands of short regions
    // shouldn't require thousands of DOM nodes at overview scale.
    if (left > 0 && left - lastTick >= 3) {
      ticks += `M${left} 0v${span < 30 ? 6 : height}`;
      lastTick = left;
    }
    if (span < 30) continue;
    const name = segment.getName();
    const { chr, start, end } = segment.getLocus();
    const locus = `${chr}:${start + 1}-${end}`;
    const reverse = segment.feature.getIsReverseStrand();
    const direction = reverse ? "←" : "→";
    labels.push(
      <div
        key={name}
        className="eg-set-window"
        style={{ left, width: span }}
        title={`${name} · ${locus} · ${reverse ? "Reverse" : "Forward"} display`}
      >
        <strong>{name}</strong>
        <span>{direction} {span > 36 + locus.length * 7 && locus !== name ? locus : chr}</span>
      </div>
    );
  }
  return (
    <>
      <path d={ticks} stroke="var(--panel-border, #aebac7)" />
      <foreignObject width={width} height={height}>
        {labels.length ? labels : (
          <div className="eg-set-hint">Zoom in here to see region names</div>
        )}
      </foreignObject>
    </>
  );
});
