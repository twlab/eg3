import React, { useState, useRef, useLayoutEffect, FC } from "react";
import ReactDOM from "react-dom";
import TrackModel from "../../../../models/TrackModel";

import "./HoverToolTips/Tooltip.css";

import { metadataValue } from "../../ToolComponents/metadataValue";

export const COLORS = [
  // From https://stackoverflow.com/questions/1168260/algorithm-for-generating-unique-colors
  "#000000",
  "#00FF00",
  "#0000FF",
  "#FF0000",
  "#01FFFE",
  "#FFA6FE",
  "#FFDB66",
  "#006401",
  "#010067",
  "#95003A",
  "#007DB5",
  "#FF00F6",
  "#FFEEE8",
  "#774D00",
  "#90FB92",
  "#0076FF",
  "#D5FF00",
  "#FF937E",
  "#6A826C",
  "#FF029D",
  "#FE8900",
  "#7A4782",
  "#7E2DD2",
  "#85A900",
  "#FF0056",
  "#A42400",
  "#00AE7E",
  "#683D3B",
  "#BDC6FF",
  "#263400",
  "#BDD393",
  "#00B917",
  "#9E008E",
  "#001544",
  "#C28C9F",
  "#FF74A3",
  "#01D0FF",
  "#004754",
  "#E56FFE",
  "#788231",
  "#0E4CA1",
  "#91D0CB",
  "#BE9970",
  "#968AE8",
  "#BB8800",
  "#43002C",
  "#DEFF74",
  "#00FFC6",
  "#FFE502",
  "#620E00",
  "#008F9C",
  "#98FF52",
  "#7544B1",
  "#B500FF",
  "#00FF78",
  "#FF6E41",
  "#005F39",
  "#6B6882",
  "#5FAD4E",
  "#A75740",
  "#A5FFD2",
  "#FFB167",
  "#009BFF",
  "#E85EBE",
];

const ARROW_SIZE = 16;
const VIEWPORT_MARGIN = 4;

/**
 * Port of Java's String `hashCode()` function. Consistently returns the same integer for equal strings.
 *
 * @param str string to hash
 * @returns integer hash code value of the string
 */
function hashCode(str: string): number {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    const char = str.charCodeAt(i);
    hash = (hash << 5) - hash + char;
    hash = hash & hash; // Convert to 32-bit integer
  }
  return hash;
}

interface MetadataIndicatorProps {
  track: TrackModel; // The track for which to indicate metadata
  terms?: string[]; // Metadata terms to indicate
  // Called when the component is clicked. Signature: (event: React.MouseEvent, term: string)
  onClick?: (event: string, term: string) => void;
  height: number | "100%";
}

const MetadataIndicator: FC<MetadataIndicatorProps> = ({
  track,
  terms = [],
  onClick = () => undefined,
  height,
}) => {
  const getColorForTermValue = (termValue?: string): string => {
    if (!termValue) {
      return "white";
    }
    const colorIndex = Math.abs(hashCode(termValue)) % COLORS.length;
    return COLORS[colorIndex];
  };

  const renderBoxForTerm = (term: string) => {
    const { name, color } = metadataValue(track.getMetadataAsis(term));
    return (
      <ColoredBox
        key={term}
        color={color || getColorForTermValue(name)}
        term={term}
        termValue={name}
        onClick={() => onClick(term, name)}
      />
    );
  };

  return (
    <div style={{ display: "flex", height: height }}>
      {terms.map((term) => renderBoxForTerm(term))}
    </div>
  );
};

interface ColoredBoxProps {
  color: string; // The color of the box
  term: string; // The metadata term to indicate
  termValue?: string; // The value of the metadata term
  onClick?: React.MouseEventHandler<HTMLDivElement>; // Callback for when the element is clicked
}

const ColoredBox: FC<ColoredBoxProps> = ({
  color,
  term,
  termValue,
  onClick,
}) => {
  const [dark, setDark] = useState(false);
  const [isShowingTooltip, setIsShowingTooltip] = useState(false);
  const [mousePosition, setMousePosition] = useState({ x: 0, y: 0 });
  const [position, setPosition] = useState({ left: 0, top: 0 });
  const tooltipRef = useRef<HTMLDivElement | null>(null);

  // Show instantly on hover and follow the pointer.
  const showTooltip = (event: React.MouseEvent) => {
    setDark(event.currentTarget.closest("[data-theme]")?.getAttribute("data-theme") === "dark");
    setMousePosition({ x: event.clientX, y: event.clientY });
    setIsShowingTooltip(true);
  };

  const hideTooltip = () => setIsShowingTooltip(false);

  // After the tooltip renders, measure it and nudge it back inside the
  // viewport (flip above the cursor / clamp horizontally) if it overflows.
  // useLayoutEffect runs before paint, so the corrected position is used
  // for the first frame and there is no visible jump.
  useLayoutEffect(() => {
    if (!isShowingTooltip || !tooltipRef.current) {
      return;
    }
    const { offsetWidth: width, offsetHeight: height } = tooltipRef.current;
    const { x, y } = mousePosition;

    let left = x;
    let top = y + ARROW_SIZE;

    const maxLeft =
      window.innerWidth - VIEWPORT_MARGIN - width;
    if (left > maxLeft) {
      left = maxLeft;
    }
    if (left < VIEWPORT_MARGIN) {
      left = VIEWPORT_MARGIN;
    }

    if (top + height > window.innerHeight - VIEWPORT_MARGIN) {
      top = y - height - ARROW_SIZE; // flip above the cursor
    }
    if (top < VIEWPORT_MARGIN) {
      top = VIEWPORT_MARGIN;
    }

    setPosition((prev) =>
      prev.left === left && prev.top === top ? prev : { left, top },
    );
  }, [isShowingTooltip, mousePosition]);

  const boxStyle = {
    backgroundColor: color,
    width: 15,
    height: "100%",
    borderLeft: "1px solid lightgrey",
  };

  const renderTooltip = () => {
    if (!isShowingTooltip) return null;

    return ReactDOM.createPortal(
      <div
        ref={tooltipRef}
        className="eg-track-hover"
        role="tooltip"
        data-dark={dark || undefined}
        style={position}
      >
        <div className="eg-signal">
          <div className="eg-signal-title">
            <span className="eg-signal-swatch" style={{ backgroundColor: color }} />
            {term}
          </div>
          <div className="eg-signal-row">{termValue || "(no value)"}</div>
        </div>
      </div>,
      document.body,
    );
  };

  return (
    <div
      data-metadata-term={term}
      data-metadata-value={termValue}
      onPointerDown={event => event.stopPropagation()}
      style={boxStyle}
      onClick={onClick}
      onMouseEnter={showTooltip}
      onMouseMove={showTooltip}
      onMouseLeave={hideTooltip}
    >
      {renderTooltip()}
    </div>
  );
};

export default MetadataIndicator;
