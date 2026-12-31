import { memo, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { IntervalRow } from "./intervalData";
import { layoutIntervals, type IntervalFeature } from "./intervalProjection";
import type { Span } from "./projection";
import { baseSite } from "./sequence";
import { donorPosition } from "./signalData";
import type { Linked } from "./SignalRows";
import "./IntervalTrack.css";

const pitch = 22;
const number = (n: number) => n.toLocaleString("en-US");
type Layout = ReturnType<typeof layoutIntervals>;

// Draw one path per direction per lane. Keep labels inside their widest
// fragment, and separate adjacent parts at a donor-only insertion.
const Annotation = memo(function Annotation({ layout, axis, width, inspect }: {
  layout: Layout; axis: Span; width: number; inspect?: (site: number) => void;
}) {
  const x = (base: number) => width * (base - axis.start) / (axis.end - axis.start);
  const height = layout.rows.length * pitch;
  return <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" aria-hidden="true"
    onClick={inspect && (event => {
      const box = event.currentTarget.getBoundingClientRect();
      const pos = Math.floor((event.clientX - box.left) * (axis.end - axis.start) / box.width);
      inspect(baseSite(axis.start + Math.max(0, Math.min(axis.end - axis.start - 1, pos))));
    })}>
    {layout.rows.map((features, i) => {
      const shapes = { plus: "", minus: "", neutral: "" };
      const labels: ReactNode[] = [];
      for (const { record, parts, strand } of features) {
        const direction = strand === "+" ? "plus" : strand === "-" ? "minus" : "neutral";
        let widest = 0, center = 0;
        parts.forEach((part, index) => {
          const from = x(part.start);
          const length = x(part.end) - from;
          const seam = index > 0 && parts[index - 1].end === part.start ? Math.min(1.5, length / 2) : 0;
          const left = from + seam, span = Math.max(1, length - seam);
          const tip = span >= 8 ? Math.min(6, span / 3) : 0;
          const l = strand === "-" && index === 0 ? tip : 0;
          const r = strand === "+" && index === parts.length - 1 ? tip : 0;
          shapes[direction] += `M${left} 11l${l} -8h${span-l-r}l${r} 8l${-r} 8h${l+r-span}Z`;
          if (span > widest) {
            widest = span;
            center = left + (span + l - r) / 2;
          }
        });
        if (record.name && record.name.length * 8 + 16 < widest) {
          labels.push(<text key={labels.length} x={center} y={14.5} textAnchor="middle">{record.name}</text>);
        }
      }
      return <g key={i} transform={`translate(0,${pitch * i})`}>
        {Object.entries(shapes).map(([dir, d]) => d && <path key={dir} d={d} className={"eg-interval-" + dir} />)}
        {labels}
      </g>;
    })}
  </svg>;
});

function covering(lane: IntervalFeature[], pos: number) {
  // Within a packed lane the feature envelopes never overlap.
  let lo = 0, hi = lane.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if (lane[mid].parts[0].start <= pos) lo = mid + 1;
    else hi = mid;
  }
  const feature = lane[lo - 1];
  return feature?.parts.some(part => part.start <= pos && pos < part.end) ? feature : undefined;
}

export default function IntervalTrack({ row, name, linked, retry }: {
  row: IntervalRow; name?: ReactNode; linked?: Linked; retry: (key: string) => void;
}) {
  const { item: { donor, map }, file, layer, axis, features } = row;
  const element = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(1000);
  const [local, setLocal] = useState<number>();
  const [lane, setLane] = useState<number>();
  const layout = useMemo(() => layoutIntervals(features, axis, width, 6), [features, axis, width]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setWidth(Math.max(1, entry.contentRect.width)));
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  const hover = linked ? linked.hover?.layer === layer ? linked.hover.fraction : undefined : local;
  const pos = axis.start + Math.min(axis.end - axis.start - 1, Math.floor((hover ?? 0) * (axis.end - axis.start)));
  const coord = linked ? donorPosition(map, pos - axis.start) : map.reverse ? map.range.end - pos - 1 : map.range.start + pos;
  const hits = hover === undefined ? [] : layout.rows.map(r => covering(r, pos));
  const record = ((lane === undefined ? undefined : hits[lane]) ?? hits.find(Boolean))?.record;
  const count = hits.filter(Boolean).length;
  function point(fraction?: number, index?: number) {
    setLane(index);
    if (linked) linked.point(fraction === undefined ? undefined : { layer, fraction });
    else setLocal(fraction);
  }
  const problem = linked && row.problem;
  const status = !file ? "Loading…" : file.status === "error" ?
    <>{file.message ?? "Read failed"} <button type="button" onClick={() => retry(row.key)}>Retry</button></> :
    file.status === "unavailable" ? "Unavailable" : problem || (!features.length &&
      (file.records.length ? "Only on donor axis" : "No intervals here"));
  return <>
    <div className="eg-sig-label">{name}<div title={row.name}>{row.name}</div>
      <span>{row.kind === "bed" ? "BED" : "BigBed"}{file?.status === "ok" && !problem && " · " + number(features.length)}</span>
      {layout.hidden > 0 && <div className="eg-interval-hidden">{number(layout.hidden)} hidden · Zoom in</div>}
    </div>
    <div ref={element} className="eg-sig-track eg-interval-track" role="group" aria-label={donor.label + " " + row.name}
      data-figure-row="track" data-failed={file?.status === "error" || !!problem || undefined}
      data-state={!file ? "loading" : problem || file.status !== "ok" ? "incomplete" : features.length ? "ready" : "empty"}
      onPointerLeave={() => point()} onPointerMove={event => {
        if (event.buttons) return point();
        const rect = event.currentTarget.getBoundingClientRect();
        const y = event.clientY - rect.top - (rect.height - layout.rows.length * pitch) / 2;
        point(Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width)), Math.floor(y / pitch));
      }}>
      {status ? <div className="eg-interval-status">{status}</div> :
        <Annotation layout={layout} axis={axis} width={width} inspect={linked?.inspect} />}
      {hover !== undefined && !status && <>
        {!linked && <i style={{ left: hover * 100 + "%" }} />}
        <span className="eg-sig-tip" style={hover < .5 ? { right: 3 } : { left: 3 }}>
          {record ? <>
            <strong>{record.name || "Interval"}</strong>
            <span>{donor.contig}:{number(record.start + 1)}–{number(record.end)}</span>
            {record.strand && <span>Strand {record.strand}</span>}
            {record.score !== undefined && <span>Score {record.score}</span>}
            {count > 1 && <span>+{count - 1} overlapping</span>}
          </> : coord === undefined ? "No aligned base" : "Donor " + number(coord + 1) + " · No displayed interval"}
        </span>
      </>}
    </div>
  </>;
}
