import { useState } from "react";
import "./loading.css";

interface HiddenIndicatorProps {
  numHidden: number;
  height: number;
  xOffset: number;
  width: number;
  compact: boolean;
}

export default function HiddenIndicator({
  numHidden, height, xOffset, width, compact,
}: HiddenIndicatorProps) {
  const [expanded, setExpanded] = useState(false);
  const message = `${numHidden} ${numHidden === 1 ? "item" : "items"} hidden`;
  const top = Math.max(0, height - 16);
  const summary = width < 110 || numHidden >= 100000 ? `${numHidden} hidden` : message;

  return expanded ? (
    <div className="TrackLegend-hidden-detail" style={{ top, left: xOffset }}>
      {message} – zoom in to view {numHidden === 1 ? "it" : "them"}
      <button type="button" onClick={() => setExpanded(false)}>Dismiss</button>
    </div>
  ) : (
    <button
      type="button"
      className="popover-btn TrackLegend-hidden"
      style={{ top, width, height: Math.min(16, height) }}
      onClick={() => setExpanded(true)}
      title={message}
      aria-label={message}
    >
      <span>{compact ? `+${numHidden}` : summary}</span>
      {!compact && <span className="popover-arrow" />}
    </button>
  );
}
