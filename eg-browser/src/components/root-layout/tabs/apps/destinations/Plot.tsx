import { useEffect, useId, useMemo, useRef, useState } from "react";
import { format, scaleLinear } from "d3";
import {
  ArrowDownTrayIcon,
  ChevronDownIcon,
  ArrowPathIcon,
  HandRaisedIcon,
  MagnifyingGlassIcon,
  MinusIcon,
  PlusIcon,
  StopIcon,
} from "@heroicons/react/24/outline";
import { chartData, type PlotAnalysis } from "./plotAnalysis";
import { downloadPlot, type PlotFormat } from "./plotDownload";
import PlotExport from "./PlotExport";
import { plotExtent, summarizeBins, type View } from "./plotGeometry";
import { Heatmap, PlotMarks } from "./PlotMarks";
import { hoverLabel, ink, lineColor } from "./plotLabels";
import { usePlotGestures } from "./usePlotGestures";
import "./Plot.css";

const width = 900,
  height = 600;
const title = { box: "Box plot", line: "Line plot", heatmap: "Heatmap", scatter: "Scatter plot" };
const tick = format(".4~s");
const truncate = (label: string, n: number) => (label.length > n ? label.slice(0, n - 1) + "…" : label);

export default function Plot({ analysis }: { analysis: PlotAnalysis }) {
  const data = useMemo(() => chartData(analysis), [analysis]);
  const svg = useRef<SVGSVGElement>(null);
  const clip = useId().replace(/:/g, "");
  const [font, setFont] = useState(15);
  const [exporting, setExporting] = useState(false);
  const [hidden, setHidden] = useState(() => new Set(analysis.hidden));
  const [page, setPage] = useState(analysis.page);
  const [view, setView] = useState<View | undefined>(analysis.view);
  const scatter = data.kind === "scatter";
  const heat = data.kind === "heatmap";
  const source = scatter ? data.points : data.rows;
  const count = source.length;
  const bounds = useMemo(() => plotExtent(data), [data]);
  const boxRows = data.kind === "box" ? data.rows : null;
  const boxes = useMemo(() => (boxRows ? summarizeBins(boxRows) : []), [boxRows]);
  const left = (heat ? 9 : 5.9) * font;
  const right = width - (data.kind === "line" ? 10.5 : heat ? 6.5 : 2.6) * font;
  const top = Math.max(52, 2.7 * font),
    bottom = height - font * 3.2;
  const x = useMemo(() => scaleLinear((view ?? bounds).x, [left, right]), [view, bounds, left, right]);
  const y = useMemo(() => scaleLinear((view ?? bounds).y, [bottom, top]), [view, bounds, bottom, top]);
  const { handlers, hover, mode, setMode, zoom, reset, selected, drag } = usePlotGestures(
    data,
    bounds,
    x,
    y,
    setView,
    analysis.selected,
  );
  const marks = { data, x, y, boxes, hidden, selected };
  const tooltip = hover && hoverLabel(marks, hover);
  const [start, end] = drag ?? [];
  const perPage = Math.floor((bottom - top) / (font * 1.62));
  const pages = Math.ceil(source.length / perPage);
  const first = Math.min(page, pages - 1) * perPage;
  const xTicks = x.ticks(Math.floor((right - left) / (font * (scatter ? 4.4 : 3))));
  const capacity = Math.floor((bottom - top) / (font * 1.45));
  const yTicks =
    heat && y.domain()[1] - y.domain()[0] <= capacity
      ? Array.from({ length: count }, (_, i) => i).filter((i) => y(i) >= top && y(i) <= bottom)
      : y.ticks(heat ? Math.floor(capacity * 0.85) : Math.floor((bottom - top) / (font * 3.3)));
  const heading = analysis.setName + " · " + analysis.genome + " · n = " + count;
  const headingWidth = (right - left) / font - (scatter ? 9 : heat ? 8 : 0);
  const label = `${title[data.kind]} · ${count} ${count === 1 ? "region" : "regions"}`;
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      setFont(Math.max(15, Math.min(27, Math.round((11 * width) / entry.contentRect.width))));
    });
    observer.observe(svg.current!);
    return () => observer.disconnect();
  }, []);

  const toggle = (i: number) => {
    const next = new Set(hidden);
    if (hidden.has(i)) next.delete(i);
    else next.add(i);
    setHidden(next);
  };

  const save = async (format: PlotFormat, scale: number) => {
    if (!svg.current) return;
    await downloadPlot(svg.current, {
      ...analysis, hidden: [...hidden], selected: [...selected], view, page: Math.floor(first / perPage),
    }, format, scale);
  };

  return (
    <div className="eg-region-plot" data-kind={data.kind}>
      <div className="eg-plot-tools" role="group" aria-label="Plot controls">
        <strong>
          {label}
          {selected.size > 0 && ` · ${selected.size} selected`}
        </strong>
        <button
          type="button"
          title="Box zoom"
          aria-label="Box zoom"
          aria-pressed={mode === "zoom"}
          onClick={() => setMode("zoom")}
        >
          <MagnifyingGlassIcon />
        </button>
        <button
          type="button"
          title="Pan"
          aria-label="Pan"
          aria-pressed={mode === "pan"}
          onClick={() => setMode("pan")}
        >
          <HandRaisedIcon />
        </button>
        {scatter && (
          <>
            <button
              type="button"
              title="Box select"
              aria-label="Box select"
              aria-pressed={mode === "select"}
              onClick={() => setMode("select")}
            >
              <StopIcon />
            </button>
            <button
              type="button"
              title="Lasso select"
              aria-label="Lasso select"
              aria-pressed={mode === "lasso"}
              onClick={() => setMode("lasso")}
            >
              <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7">
                <ellipse cx="12" cy="10" rx="9" ry="6.5" />
                <path d="M6 15q-4 0-3 3t5-2q-1 6 9 5" />
              </svg>
            </button>
          </>
        )}
        <button type="button" title="Zoom in" aria-label="Zoom in" onClick={() => zoom(0.5)}>
          <PlusIcon />
        </button>
        <button type="button" title="Zoom out" aria-label="Zoom out" onClick={() => zoom(2)}>
          <MinusIcon />
        </button>
        <button type="button" title="Reset axes" aria-label="Reset axes" onClick={reset}>
          <ArrowPathIcon />
        </button>
        <button type="button" className="eg-plot-save" aria-expanded={exporting} onClick={() => setExporting(!exporting)}>
          <ArrowDownTrayIcon aria-hidden />
          Export
          <ChevronDownIcon aria-hidden />
        </button>
      </div>
      {exporting && <PlotExport box={data.kind === "box"} save={save} />}
      <div className="eg-plot-frame">
        <svg
          ref={svg}
          className="eg-plot-svg"
          width={width}
          height={height}
          viewBox="0 0 900 600"
          fontFamily="Arial, Helvetica, sans-serif"
          fontSize={font}
          fill="#24384b"
          role="group"
          aria-label={label}
        >
          <desc>{analysis.version === 2
            ? "Mean over covered bases. Gaps excluded, measured zeros included."
            : scatter ? "Legacy record mean." : "Legacy record-end binning."}</desc>
          <defs>
            <clipPath id={clip}>
              <rect x={left} y={top} width={right - left} height={bottom - top} />
            </clipPath>
          </defs>
          <rect width={width} height={height} fill="white" />
          <text x={left} y={Math.max(32, font * 1.5)} fontWeight="bold">
            {truncate(heading, Math.max(4, Math.floor(headingWidth * 1.45)))}
            <title>{heading}</title>
          </text>
          {heat && (
            <text x={right + 14} y={Math.max(32, font * 1.5)} textAnchor="end" fontWeight="bold">
              {truncate(analysis.tracks[0].label, 12)}
              <title>{analysis.tracks[0].label}</title>
            </text>
          )}
          {xTicks
            .filter((v) => scatter || (Number.isInteger(v) && v >= 1))
            .map((v) => (
              <g key={v}>
                <line x1={x(v)} x2={x(v)} y1={top} y2={bottom} stroke={v === 0 ? "#9dafc0" : "#e6edf3"} />
                <text x={x(v)} y={bottom + font * 1.35} textAnchor="middle">
                  {scatter ? tick(v) : v}
                </text>
              </g>
            ))}
          {yTicks
            .filter((v) => !heat || (Number.isInteger(v) && v >= 0 && v < count))
            .map((v) => {
              const name = heat ? data.rows[v].name : tick(v);
              return (
                <g key={v}>
                  <line x1={left} x2={right} y1={y(v)} y2={y(v)} stroke={v === 0 ? "#9dafc0" : "#e1e9f0"} />
                  <text x={left - 10} y={y(v) + font * 0.32} textAnchor="end">
                    {heat ? truncate(name, 14) : name}
                    <title>{name}</title>
                  </text>
                </g>
              );
            })}
          <path d={`M${left} ${top}V${bottom}H${right}`} stroke="#90a2b4" fill="none" />
          <text
            x={(left + right) / 2}
            y={height - 9}
            textAnchor="middle"
            fontWeight="bold"
            fill={scatter ? ink(data.xColor) : "#354e65"}
          >
            {scatter ? truncate(data.xLabel, Math.floor(((right - left) / font) * 1.6)) : "Bin (5′ → 3′)"}
            {scatter && <title>{data.xLabel}</title>}
          </text>
          {!heat && (
            <text
              textAnchor="middle"
              transform={`translate(${font + 4} ${(top + bottom) / 2}) rotate(-90)`}
              fill={scatter ? ink(data.yColor) : "#354e65"}
              fontWeight="bold"
            >
              {truncate(analysis.tracks[scatter ? 1 : 0].label, Math.floor(((bottom - top) / font) * 1.6))}
              <title>{analysis.tracks[scatter ? 1 : 0].label}</title>
            </text>
          )}
          {scatter && (
            <text
              x={right}
              y={Math.max(32, font * 1.5)}
              textAnchor="end"
              fill={ink(data.color)}
              fontSize={font * 1.16}
              fontWeight="bold"
            >
              {Number.isFinite(data.correlation) ? `R = ${data.correlation.toFixed(4)}` : "R unavailable"}
            </text>
          )}
          {data.kind === "line" && (
            <g className="eg-plot-legend">
              {data.rows.slice(first, first + perPage).map(({ name }, j) => {
                const i = first + j;
                return (
                  <g
                    key={i}
                    transform={`translate(${right + 18},${top + font * (j * 1.62 + 0.88)})`}
                    role="button"
                    tabIndex={0}
                    aria-label={name}
                    aria-pressed={!hidden.has(i)}
                    opacity={hidden.has(i) ? 0.35 : 1}
                    onClick={() => toggle(i)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        e.preventDefault();
                        toggle(i);
                      }
                    }}
                  >
                    <title>{name}</title>
                    <rect y={-font} width={width - right - 18} height={1.5 * font} fill="transparent" />
                    <line x2="23" y1={-font * 0.32} y2={-font * 0.32} stroke={lineColor(i)} strokeWidth="3" />
                    <text x="30">{truncate(name, 12)}</text>
                  </g>
                );
              })}
            </g>
          )}
          <g className="eg-plot-area" data-mode={mode} {...handlers}>
            <rect x={left} y={top} width={right - left} height={bottom - top} fill="transparent" />
            {heat ? (
              <Heatmap rows={data.rows} x={x} y={y} font={font} />
            ) : (
              <g clipPath={`url(#${clip})`}>
                <PlotMarks {...marks} />
              </g>
            )}
            {start && end && (
              <g data-overlay="" stroke="#18649a" fill="#267fc9" fillOpacity={0.15}>
                {mode === "lasso" ? (
                  <polygon points={drag?.join(" ")} />
                ) : (
                  <rect
                    x={Math.min(start[0], end[0])}
                    y={Math.min(start[1], end[1])}
                    width={Math.abs(start[0] - end[0])}
                    height={Math.abs(start[1] - end[1])}
                  />
                )}
              </g>
            )}
          </g>
        </svg>
        {hover && tooltip && (
          <div
            className="eg-plot-tooltip"
            role="tooltip"
            style={{
              left: `${(hover[0] * 100) / width}%`,
              top: `${(hover[1] * 100) / height}%`,
              transform: `translate(${hover[0] > width / 2 ? "calc(-100% - 10px)" : "10px"}, ${hover[1] > height / 2 ? "-100%" : "0"})`,
            }}
          >
            {tooltip}
          </div>
        )}
      </div>
      {data.kind === "line" && pages > 1 && (
        <div className="eg-plot-tools">
          <button type="button" disabled={!first} onClick={() => setPage(Math.floor(first / perPage) - 1)}>
            Previous
          </button>
          <span>
            Legend {Math.floor(first / perPage) + 1} / {pages}
          </span>
          <button type="button" disabled={first + perPage >= count} onClick={() => setPage(page + 1)}>
            Next
          </button>
        </div>
      )}
    </div>
  );
}
