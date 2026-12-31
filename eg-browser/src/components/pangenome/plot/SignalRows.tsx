import { Fragment, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import IntervalTrack from "./IntervalTrack";
import { binSignal } from "./signalProjection";
import { baseSite } from "./sequence";
import { donorPosition, signalAt, type PlotLayer, type SignalPlotData } from "./signalData";
import type { SignalTracks } from "./useSignalTracks";
import "./SignalRows.css";

type Row = SignalPlotData["rows"][number];
const format = (value: number) => Number(value.toPrecision(4)).toString();

function shape({ intervals, axis, kind }: Row, max: number, pixels: number, signed: boolean) {
  const width = axis.end - axis.start;
  const base = signed ? 24 : 44;
  const height = signed ? 21 : 40;
  const x = (pos: number) => (1000 * (pos - axis.start) / width).toFixed(3);
  let path = "";
  for (const bin of binSignal(intervals, axis, pixels)) {
    const direction = kind === "minus" || (kind === "custom" && bin.value < 0) ? 1 : -1;
    const size = Math.max(1.4, height * Math.abs(bin.value) / max);
    path += "M" + x(bin.start) + " " + base + "V" + (base + direction * size).toFixed(2) + "H" + x(bin.end) + "V" + base + "Z";
  }
  return path;
}

export type SignalHover = { layer: PlotLayer; fraction: number };
export type Linked = {
  hover?: SignalHover;
  point: (hover?: SignalHover) => void;
  inspect: (site: number) => void;
};

function Track({ rows, max, signed, linked, retry }: {
  rows: Row[]; max: number; signed: boolean; linked?: Linked; retry: SignalTracks["retry"];
}) {
  const element = useRef<HTMLDivElement>(null);
  const [pixels, setPixels] = useState(1000);
  const [local, setLocal] = useState<number>();
  const { layer, item, axis } = rows[0];
  const rna = layer === "rna";
  const base = signed ? 24 : 44;
  const paths = useMemo(() => rows.map(row => shape(row, max, pixels, signed)), [rows, max, pixels, signed]);
  useLayoutEffect(() => {
    const observer = new ResizeObserver(([entry]) => setPixels(Math.ceil(entry.contentRect.width)));
    observer.observe(element.current!);
    return () => observer.disconnect();
  }, []);
  const width = axis.end - axis.start;
  const hover = linked ? linked.hover?.layer === layer ? linked.hover.fraction : undefined : local;
  const at = (fraction: number) => Math.min(axis.end - 1, Math.floor(axis.start + fraction * width));
  const pos = at(hover ?? 0);
  const coord = linked ? donorPosition(item.map, pos - axis.start) :
    item.map.reverse ? item.map.range.end - pos - 1 : item.map.range.start + pos;
  const location = (x: number) => {
    const rect = element.current!.getBoundingClientRect();
    return Math.max(0, Math.min(1, (x - rect.left) / rect.width));
  };
  function point(fraction?: number) {
    if (linked) linked.point(fraction === undefined ? undefined : { layer, fraction });
    else setLocal(fraction);
  }
  const loading = rows.some(row => !row.file);
  const empty = rows.every(row => !row.intervals.length);
  const status = rows.filter(row => row.file && row.file.status !== "ok");
  return <div ref={element} className="eg-sig-track" role="group"
    aria-label={item.donor.label + " " + rows[0].name} data-layer={layer}
    data-missing-strand={rna && status.length === 1 ? (status[0].kind === "plus" ? "+" : "−") : undefined}
    data-figure-row="track" data-failed={status.some(row => row.file?.status === "error") || undefined}
    data-state={loading ? "loading" : status.length ? "incomplete" : empty ? "empty" : "ready"}
    onPointerLeave={() => point()}
    onPointerMove={event => point(event.buttons ? undefined : location(event.clientX))}>
    <svg viewBox="0 0 1000 48" preserveAspectRatio="none" aria-hidden
      onClick={linked && (event => linked.inspect(baseSite(at(location(event.clientX)))))}>
      <path d={"M0 " + base + "H1000"} stroke="var(--panel-border)" />
      {rows.map(({ kind }, i) => <path key={kind} className={"eg-sig-" + kind} d={paths[i]} />)}
    </svg>
    {loading ? <span className="eg-sig-status">Loading…</span> : status.length ?
      <span className="eg-sig-status">{status.map(({ key, kind, file }) => <span key={key}>
        {rna && (kind === "plus" ? "+ " : "− ")}{file?.status === "error" ?
          <>{file.message && <span>{file.message} </span>}<button type="button" onClick={() => retry(key)}>
            {file.message ? "Retry" : "Read failed · Retry"}</button></> : "Unavailable"}
      </span>)}</span> : empty && <span className="eg-sig-status">
        {rows.some(row => row.file?.records.length) ? "Only on donor axis" : "No records here"}</span>}
    {hover !== undefined && !empty && !loading && <>
      {!linked && <i style={{ left: hover * 100 + "%" }} />}
      <span className="eg-sig-tip" style={hover < .5 ? { right: 4 } : { left: 4 }}>
        {coord === undefined ? "No aligned base" : "Donor " + (coord + 1).toLocaleString("en-US")}
        {coord !== undefined && rows.map(({ kind, intervals, file }) => {
          const value = signalAt(intervals, pos);
          return <span key={kind}> · {rna && (kind === "plus" ? "+ strand " : "− strand ")}
            {value !== undefined ? format(value) + (rna || kind === "custom" ? "" : "%")
              : !file ? "Loading" : file.status !== "ok" ? "Unavailable" : "No data"}</span>;
        })}
      </span>
    </>}
  </div>;
}

export function SignalRows({ signals, label, name, linked }: {
  signals: SignalTracks; label: string; name?: ReactNode; linked?: Linked;
}) {
  const { data, retry, intervals, retryIntervals } = signals;
  const tracks = intervals.filter(row => row.item.donor.label === label);
  const groups = useMemo(() => {
    const byLayer = new Map<PlotLayer, Row[]>();
    for (const row of data.rows) {
      if (row.item.donor.label !== label) continue;
      const group = byLayer.get(row.layer);
      if (group) group.push(row);
      else byLayer.set(row.layer, [row]);
    }
    return Array.from(byLayer.values());
  }, [data, label]);
  // A single-file comparison still needs the other donor's label in Tube.
  if (!groups.length && !tracks.length && name) return <><div className="eg-sig-label">{name}</div>
    <div className="eg-sig-absent" data-figure-row="unassigned">No track assigned to this path</div></>;
  return <>{groups.map((rows, index) => {
    const { layer, kind, name: title } = rows[0];
    const max = data.maxima[layer];
    const signed = data.signed.has(layer);
    return <Fragment key={layer}>
      <div className="eg-sig-label">
        {index === 0 && name}
        <div title={title}>{title}</div>
        {layer === "rna" ? <span title="Plus strand above the baseline, minus strand below, on the native contig">
            Native <b>+{format(max)}</b><b>−{format(max)}</b></span> :
          kind === "custom" ? <span>{signed ? "±" : "0–"}{format(max)}</span> :
          <span>Accessible 0–{format(max)}%</span>}
      </div>
      <Track {...{ rows, max, signed, linked, retry }} />
    </Fragment>;
  })}{tracks.map((row, index) => <IntervalTrack key={row.layer} row={row}
    name={!groups.length && index === 0 ? name : undefined} linked={linked} retry={retryIntervals} />)}</>;
}
