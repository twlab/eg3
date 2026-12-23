import { format, rgb, scaleLinear } from "d3";
import { memo, useId, useMemo } from "react";
import type { GenePlotData } from "./plotData";
import { isMeasured, linePath, type Scale } from "./plotGeometry";
import { ink, lineColor, valueText, type Chart } from "./plotLabels";

const missing = rgb("#acbac7");
const missingPixel = [missing.r, missing.g, missing.b, 255];

// Encode one pixel per bin, keeping large sets out of the DOM. The raster is
// embedded in the SVG so downloaded heatmaps never need an external resource.
function heatmap(rows: GenePlotData["rows"], domain?: [number, number]) {
  let cols = 0,
    low = 0,
    high = 0;
  let hasValues = false, hasMissing = false;
  for (const { values } of rows) {
    cols = Math.max(cols, values.length);
    for (const v of values) {
      if (!isMeasured(v)) {
        hasMissing = true;
        continue;
      }
      hasValues = true;
      low = Math.min(low, v);
      high = Math.max(high, v);
    }
  }
  if (!hasValues) return { error: "No signal values to display." };

  if (domain) [low, high] = domain;
  const middle = low < 0 && high > 0 ? 0 : (low + high) / 2;
  const neutral = rgb("#fff9eb");
  const blue = low === high ? neutral : rgb("#18479b");
  const red = low === high ? neutral : rgb("#b31f31");
  const unavailable = { error: "Couldn’t draw the heatmap. Try fewer regions or a different browser." };
  try {
    const canvas = document.createElement("canvas");
    canvas.width = cols;
    canvas.height = rows.length;
    const ctx = canvas.getContext("2d");
    if (!ctx) return unavailable;
    const image = ctx.createImageData(cols, rows.length);
    const pixels = image.data;
    // A gap in coverage gets its own color. Only the space beyond the end
    // of a shorter row stays transparent. The first region is at the bottom.
    rows.forEach(({ values }, i) => {
      const offset = 4 * (rows.length - 1 - i) * cols;
      values.forEach((v, j) => {
        const p = offset + 4 * j;
        if (!isMeasured(v)) {
          pixels.set(missingPixel, p);
          return;
        }
        const end = v < middle ? blue : red;
        const t = v === middle ? 0 : (v - middle) / ((v < middle ? low : high) - middle);
        pixels[p] = neutral.r + (end.r - neutral.r) * t;
        pixels[p + 1] = neutral.g + (end.g - neutral.g) * t;
        pixels[p + 2] = neutral.b + (end.b - neutral.b) * t;
        pixels[p + 3] = 255;
      });
    });
    ctx.putImageData(image, 0, 0);
    const url = canvas.toDataURL();
    if (!url.startsWith("data:image/png")) return unavailable;
    return { url, cols, low, high, middle, blue, neutral, red, hasMissing };
  } catch {
    return unavailable;
  }
}

export const Heatmap = memo(function Heatmap({
  rows,
  x,
  y,
  font,
  domain,
  compact,
}: GenePlotData & { x: Scale; y: Scale; font: number; domain?: [number, number]; compact?: boolean }) {
  const id = `eg-heatmap-${useId().replace(/:/g, "")}`;
  const image = useMemo(() => heatmap(rows, domain), [rows, domain]);
  const [left, right] = x.range();
  const [bottom, top] = y.range();
  if (!image.url)
    return (
      <text x={(left + right) / 2} y={(top + bottom) / 2} fontSize={font} textAnchor="middle">
        {image.error}
      </text>
    );
  const { url, cols, low, high, middle, blue, neutral, red, hasMissing } = image;
  const legendBottom = hasMissing ? bottom - 2.3 * font : bottom;
  const legend = scaleLinear().domain([low, high]).range([legendBottom, top]);
  const ticks = low === high ? [low] : legend.ticks(5);
  const tickText = format(".3~s");
  return (
    <>
      <svg x={left} y={top} width={right - left} height={bottom - top} overflow="hidden">
        <image
          href={url}
          preserveAspectRatio="none"
          style={{ imageRendering: "pixelated" }}
          x={x(0.5) - left}
          y={y(rows.length - 0.5) - top}
          width={x(cols + 0.5) - x(0.5)}
          height={y(-0.5) - y(rows.length - 0.5)}
        />
      </svg>
      <defs>
        <linearGradient id={id} x1="0%" x2={compact ? "100%" : "0%"} y1={compact ? "0%" : "100%"} y2="0%" colorInterpolation="sRGB">
          <stop offset={0} stopColor={blue.formatHex()} />
          <stop offset={low === high ? 0.5 : (middle - low) / (high - low)} stopColor={neutral.formatHex()} />
          <stop offset={1} stopColor={red.formatHex()} />
        </linearGradient>
      </defs>
      {compact ? <g fontSize={font * 0.86}>
        <rect x={left} y={top - 15} width={right - left} height={7} fill={`url(#${id})`} />
        <text x={left} y={top - 20}>{tickText(low)}</text>
        {low < 0 && high > 0 && Math.abs(low / (high - low)) > 0.3 && Math.abs(high / (high - low)) > 0.3 &&
          <text x={left + (right - left) * (-low / (high - low))} y={top - 20} textAnchor="middle">0</text>}
        {low !== high && <text x={right} y={top - 20} textAnchor="end">{tickText(high)}</text>}
      </g> : <g transform={`translate(${right + 16},0)`}>
        <rect y={top} width="14" height={legendBottom - top} fill={`url(#${id})`} />
        {hasMissing && (
          <g transform={`translate(0,${bottom - 7})`}>
            <rect y="-7" width="14" height="14" fill={missing.formatHex()} />
            <text x="22" dy="0.32em" fontSize={font * 0.84}>No data</text>
          </g>
        )}
        {ticks.map((tick) => (
          <g key={tick} transform={`translate(0,${legend(tick)})`}>
            <line x1="14" x2="18" stroke="currentColor" />
            <text x="22" dy="0.32em" fontSize={font * 0.9}>
              {tickText(tick)}
            </text>
          </g>
        ))}
      </g>}
    </>
  );
});

export const PlotMarks = memo(function PlotMarks({ data, x, y, boxes, hidden, selected }: Chart) {
  const fill = ink(data.color);
  if (data.kind === "scatter")
    return (
      <>
        {data.points.map((p, i) => (
          <circle
            className="eg-plot-point"
            key={i}
            cx={x(p.x)}
            cy={y(p.y)}
            r={data.size / 2}
            aria-label={`${p.name}, X ${valueText(p.x)}, Y ${valueText(p.y)}`}
            fill={fill}
            opacity={selected.size && !selected.has(i) ? 0.17 : 1}
          />
        ))}
      </>
    );
  if (data.kind === "line") {
    return (
      <>
        {data.rows.map(
          (row, i) =>
            !hidden.has(i) && (
              <path
                key={i}
                className="eg-plot-line"
                d={linePath(row.values, x, y)}
                fill="none"
                stroke={lineColor(i)}
                strokeWidth="2.25"
                strokeLinecap="round"
              >
                <title>{row.name}</title>
              </path>
            ),
        )}
      </>
    );
  }

  const half = (x(2) - x(1)) * 0.31;
  return (
    <>
      {boxes.map(
        (s, i) =>
          s && (
            <g
              className="eg-plot-box"
              key={i}
              transform={`translate(${x(i + 1)},0)`}
              stroke={fill}
              fill={fill}
              strokeWidth="1.5"
            >
              <path d={`M0 ${y(s.high)}V${y(s.q3)} M0 ${y(s.q1)}V${y(s.low)}`} />
              {[s.low, s.high].map((v, j) => (
                <line key={j} x1={-half / 2} x2={half / 2} y1={y(v)} y2={y(v)} />
              ))}
              <rect x={-half} width={2 * half} y={y(s.q3)} height={y(s.q1) - y(s.q3)} fillOpacity={0.34} />
              <line x1={-half} x2={half} y1={y(s.median)} y2={y(s.median)} strokeWidth="2" />
              {s.outliers.map((v, j) => (
                <circle key={j} cy={y(v)} r={2.7} stroke="none" />
              ))}
            </g>
          ),
      )}
    </>
  );
});
