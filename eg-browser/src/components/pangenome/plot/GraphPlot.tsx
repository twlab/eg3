import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { CSSProperties } from "react";
import type { SubgraphJson } from "../gbz/subgraph";
import { project } from "./projection";
import type { Change, Lane, Span } from "./projection";
import type { Locus, Mode } from "../comparison";
import { baseSite, changeSite } from "./sequence";
import { cpgExample } from "../hprc";
import Epigenome, { type CpGSelection, type ProfileCache } from "./Epigenome";
import type { NativeProfile } from "./nativeProfile";
import { useProfileProjection } from "./useNativeProfiles";
import { useSignalTracks } from "./useSignalTracks";
import type { CustomSignal } from "./customSignal";
import type { SignalLayer } from "./signalData";
import HaplotypeOverlay from "./HaplotypeOverlay";
import GraphNavigation from "./GraphNavigation";
import SequenceView from "./SequenceView";
import { figureName } from "@/lib/figureDownload";
import ExportFigure from "./ExportFigure";
import { comparisonFigure } from "./comparisonFigure";
import "./GraphPlot.css";

interface GraphPlotProps {
  graph: SubgraphJson;
  start: number;
  end: number;
  fragment: Span;
  reference: string;
  haplotypes: string[];
  mode: Mode;
  onInspect: () => void;
  overlay: boolean;
  layers: SignalLayer[];
  custom: CustomSignal[];
  onNative: () => void;
  selection: CpGSelection;
  site?: number;
  setSite: (site: number) => void;
  hprc: boolean;
  sourceHash?: string;
  jump: (locus: Locus) => void;
}

const axisWidth = 1000;
const number = (bp: number) => bp.toLocaleString("en-US");
const bases = (s: string) => s.length > 14 ? number(s.length) + " bp" : s;
const colors = ["reference", "teal", "blue"];
const laneColor = (index: number) => "var(--pg-" + colors[index % colors.length] + ")";
const kinds = ["substitution", "insertion", "deletion", "replacement"] as const;

function describe(event: Change) {
  const { start, end, ref, alt, kind } = event;
  const coordinate = start === end ? "After " + number(start)
    : start + 1 === end ? number(end) : number(start + 1) + "–" + number(end);
  return coordinate + "  ·  " + kind + "  ·  " + (bases(ref) || "–") + " → " + (bases(alt) || "–");
}

function LaneName({ lane }: { lane: Lane }) {
  const { range, blocks, label } = lane;
  const strands = new Set(blocks.map(block => block.reverse));
  const orientation = strands.size > 1 ? "Mixed" : strands.has(true) ? "Reverse" : "Forward";
  const location = lane.partial ? lane.contig + " · Partial mapping"
    : range ? lane.contig + ":" + number(range.start + 1) + "–" + number(range.end)
      : !blocks.length ? "No mapped segment" : "No aligned bases";
  const strand = lane.color ? orientation : "Reference";
  return <div className="eg-pg-name">
    <div>
      <i style={{ background: laneColor(lane.color) }} />
      <strong title={label}>{label}</strong>
      {blocks.length > 0 && <span title={strand} aria-label={strand}>
        {lane.color ? strands.size > 1 ? "±" : strands.has(true) ? "−" : "+" : "Ref"}
      </span>}
    </div>
    <div title={location}>{range && !lane.partial ? <>
      <span>{lane.contig}:</span><span>{range.start + 1}–{range.end}</span>
    </> : location}</div>
  </div>;
}

interface Drawing {
  lane: Lane;
  x: (position: number) => number;
  inspect: (change: Change) => void;
  select: (change: Change) => void;
}

// Preserve the reference distance between sites. Zero-width insertions and
// short events have a minimum visible marker width, centered at the locus.
function Signal({ lane, x, inspect, select, variants }: Drawing & { variants: boolean }) {
  const eventStyle = variants && lane.color !== 0;
  const color = laneColor(lane.color);
  return <svg viewBox="0 0 1000 46" preserveAspectRatio="none" aria-label={lane.label}>
    {lane.blocks.map(({ start, end, reverse }, i) => {
      const from = x(start), to = x(end);
      const length = to - from;
      let arrows = "";
      for (let at = from + 18; at < to - 5; at += 38) {
        arrows += "M" + at + " 19l" + (reverse ? -4 : 4) + " 4 " + (reverse ? 4 : -4) + " 4";
      }
      return eventStyle ? <path key={i} d={`M${from} 23H${to}`} stroke={color} strokeWidth="2" opacity=".6" />
        : <g key={i} fill={color}>
          <rect x={from} y="15" width={length} height="16" rx="2" opacity=".25" />
          <path d={`M${from} 15H${to}M${from} 31H${to}`} stroke={color} />
          <path d={arrows} stroke={color} strokeWidth="1.7" fill="none" />
        </g>;
    })}
    {lane.changes.map((event, i) => {
      const left = x(event.start), right = x(event.end);
      const mid = (left + right) / 2;
      const w = Math.max(eventStyle ? 13 : 3, right - left);
      const stroke = "var(--pg-" + event.kind + ")";
      return <g key={i} onPointerEnter={() => inspect(event)} onClick={e => { e.stopPropagation(); select(event); }}>
        <title>{describe(event)}</title>
        {eventStyle ? <>
          <path d={`M${mid - w / 2} 23Q${mid} 1 ${mid + w / 2} 23`} stroke={stroke} strokeWidth="2.4" fill="none" />
          <circle cx={mid} cy="12" r="3" fill={stroke} />
        </> : <>
          {event.kind === "deletion" && <rect x={mid - w / 2} width={w} height="18" y="14" fill="var(--panel-bg)" />}
          <rect x={mid - w / 2} width={w} y={event.kind === "deletion" ? 21 : 14}
            height={event.kind === "deletion" ? 4 : 18} fill={stroke} rx="1" />
          {event.kind === "insertion" && <path d={`M${mid} 15l-5 -6h10Z`} fill={stroke} />}
        </>}
        <rect x={mid - Math.max(w, 9) / 2} width={Math.max(w, 9)} y="6" height="32" fill="transparent" />
      </g>;
    })}
  </svg>;
}

// Each colored path follows the common axis until a closed bubble. Never
// join two fragments through uncovered reference or conflate alternate rows.
function Tube({ lane, x, inspect, select, y, reverse }: Drawing & { y: number; reverse: boolean }) {
  const color = laneColor(lane.color);
  const excursion = reverse ? -19 : 19;
  // A projected pass is ordered. Walk its change list only once, even when
  // the fragment contains many short inversions.
  let next = 0;
  return <g stroke={color} strokeWidth="3" fill="none">
    {lane.blocks.map((block, i) => {
      const from = x(block.start), to = x(block.end);
      const first = next;
      while (next < lane.changes.length && lane.changes[next].start < block.end) next++;
      const marks = lane.changes.slice(first, next);
      let path = `M${from} ${y}`;
      let last = from;
      for (const [k, change] of marks.entries()) {
        const left = Math.max(last, x(change.start) - 5);
        const right = Math.min(to, x(change.end) + 5, marks[k + 1] ? x(marks[k + 1].start) : to);
        const bend = (right - left) / 3;
        path += `H${left}c${bend} 0 0 ${excursion} ${bend} ${excursion}h${bend}c${bend} 0 0 ${-excursion} ${bend} ${-excursion}`;
        last = right;
      }
      path += "H" + to;
      return <path key={i} d={path} />;
    })}
    {lane.changes.map((change, i) => <rect key={i} x={x(change.start) - 5}
      width={x(change.end) - x(change.start) + 10} y={reverse ? y - 24 : y}
      height="24" fill="transparent" stroke="none" onPointerEnter={() => inspect(change)}
      onClick={e => { e.stopPropagation(); select(change); }}>
      <title>{lane.label + " · " + describe(change)}</title>
    </rect>)}
  </g>;
}

// Use the same horizontal interval as the tracks, including their legend
// and any metadata columns. Measure the viewport, never the scrolling band.
function useGraphAxis(visible: boolean) {
  const chart = useRef<HTMLDivElement>(null);
  const [divisions, setDivisions] = useState(1);
  useLayoutEffect(() => {
    const node = chart.current;
    if (!node || !visible) return;
    const tracks = node.closest(".eg-workspace")?.querySelector<HTMLElement>(".eg-main [data-eg-scroll-root]");
    const label = tracks?.querySelector<HTMLElement>("[data-eg-legend-width]");
    const measure = () => {
      const rect = node.getBoundingClientRect();
      if (!rect.width) return;
      const view = tracks?.getBoundingClientRect();
      const legend = Number(label?.dataset.egLegendWidth);
      const left = view ? view.left - rect.left + legend : 0;
      const right = view ? Math.max(0, rect.right - view.right) : 0;
      const align = left >= 128 && rect.width - left - right >= 175;
      const offset = align ? left : 144;
      const inset = align ? right : 6;
      node.style.setProperty("--pg-left", offset + "px");
      node.style.setProperty("--pg-right", inset + "px");
      const width = rect.width - offset - inset;
      setDivisions(width >= 560 ? 4 : width >= 300 ? 2 : 1);
    };
    const observer = new ResizeObserver(measure);
    observer.observe(node);
    if (tracks) observer.observe(tracks);
    if (label) observer.observe(label);
    measure();
    return () => observer.disconnect();
  }, [visible]);
  return { chart, divisions };
}

export default function GraphPlot({ graph, start, end, reference, haplotypes, mode, onInspect, overlay, layers, custom, onNative, site, setSite, selection, ...display }: GraphPlotProps) {
  const rows = useMemo(() => project(graph, { start, end }, reference, haplotypes),
    [graph, start, end, reference, haplotypes]);
  const [detail, setDetail] = useState<{ rows: Lane[]; text: string }>();
  // GraphQuery keys this component by window, assembly and selected paths.
  const [profiles, setProfiles] = useState<ProfileCache>({});
  const save = useCallback((key: string, profile: NativeProfile) =>
    setProfiles(previous => ({ ...previous, [key]: profile })), []);
  const { chart, divisions: count } = useGraphAxis(!!rows.length && mode !== "sequence" && mode !== "epigenome");
  const showTracks = overlay || layers.length > 0 || custom.length > 0;
  const native = mode === "epigenome";
  const { entries, cpg } = useProfileProjection({ graph, reference, haplotypes, start, end },
    mode !== "sequence" && (native || showTracks));
  const signals = useSignalTracks(entries, layers, custom, native, start, end, reference, display.sourceHash);
  if (!rows.length) return <p role="status">The graph has no reference segment here.</p>;
  const exportFigure = <ExportFigure
    filename={figureName(rows[0].label, rows[0].contig + "-" + (start + 1) + "-" + end + "-" + mode, "")}
    capture={trigger => comparisonFigure(trigger, { rows, start, end, reference, mode,
      sourceHash: display.sourceHash })} />;
  if (mode === "epigenome" && display.hprc) return <Epigenome graph={graph}
    selection={selection} example={cpgExample({ start, end, contig: rows[0].contig! }, mode, haplotypes)}
    exportFigure={exportFigure} entries={entries} cpg={cpg} signals={signals} start={start} end={end} reference={reference}
    haplotypes={haplotypes} sourceHash={display.sourceHash} inspect={choose} profiles={profiles} save={save} />;
  if (mode === "sequence") return <SequenceView {...display} profiles={profiles} graph={graph} start={start} end={end}
    reference={reference} haplotypes={haplotypes} selected={site} select={setSite} />;
  function choose(at: number) {
    setSite(at);
    setDetail(undefined);
    onInspect();
  }
  const select = (event: Change) => choose(changeSite(event, start));
  function atPointer(e: React.MouseEvent<Element>) {
    const rect = e.currentTarget.getBoundingClientRect();
    const base = Math.floor(start + (end - start) * (e.clientX - rect.left) / rect.width);
    choose(baseSite(Math.max(start, Math.min(end - 1, base))));
  }
  const x = (bp: number) => axisWidth * Math.max(0, Math.min(1, (bp - start) / (end - start)));
  const inspect = (lane: Lane) => (event: Change) => setDetail({ rows, text: lane.label + "  ·  " + describe(event) });
  const paired = showTracks && mode === "tube" && rows.length === haplotypes.length + 1;
  const tubeHeight = paired ? 70 : rows.length * 46;
  const divisions = Math.min(count, end - start - 1);
  const tick = 100 / (divisions || 1);
  const chartRows = rows.map((lane, i) => <div key={i} className="eg-pg-row">
    <LaneName lane={lane} />
    {mode !== "tube" && <div className="eg-pg-signal" data-figure-row="lane" data-index={i} onClick={atPointer}>
      <Signal lane={lane} x={x} variants={mode === "variants"} select={select} inspect={inspect(lane)} />
    </div>}
  </div>);
  const navigation = (snap?: number) => <GraphNavigation key={mode} start={start} end={end}
    contig={rows[0].contig!} fragment={display.fragment} jump={display.jump} snap={snap} />;
  const tube = mode === "tube" && <svg className="eg-pg-tube" data-figure-row="tube" onClick={atPointer}
    viewBox={`0 0 1000 ${tubeHeight}`} preserveAspectRatio="none"
    style={paired ? undefined : { gridRow: "2 / span " + rows.length }} aria-label="Selected graph paths">
    {rows.map((lane, i) => <Tube key={i} lane={lane} x={x} select={select} inspect={inspect(lane)}
      y={tubeHeight / 2 + 5 * (i - (rows.length - 1) / 2)} reverse={paired ? i === 1 : i < rows.length / 2} />)}
  </svg>;
  return <div className="eg-pg-plot" data-overlay={showTracks || undefined} data-paired={paired || undefined} onPointerLeave={() => setDetail(undefined)}>
    <div ref={chart} className="eg-pg-chart" style={{ "--pg-grid": tick + "%" } as CSSProperties}>
      <div className="eg-pg-axis-label">{rows[0].contig}</div>
      <div className="eg-pg-axis">
        {Array.from({ length: divisions + 1 }, (_, i) =>
          <span key={i} style={{ left: tick * i + "%" }}>
            {number(start + 1 + Math.round(i * (end - start - 1) / (divisions || 1)))}
          </span>)}
      </div>
      {showTracks ? <HaplotypeOverlay {...{ entries, signals, overlay, haplotypes, profiles, save, start, end, chartRows, tube, navigation }}
        lanes={rows} inspect={choose} native={onNative} /> : <>{chartRows}{tube}{navigation()}</>}
    </div>
    <div className="eg-pg-key">
      {detail?.rows === rows ? detail.text : (mode === "tube" ? "Curves mark differences from the reference."
        : kinds.map(kind => <span key={kind}><i style={{ background: "var(--pg-" + kind + ")" }} />{kind}</span>))}
      {overlay && <><span>ONT 5mC · 0–100%</span><span><i className="eg-oh-gain" />CpG gain</span><span><i className="eg-oh-loss" />CpG loss</span>
        <span><i className="eg-oh-missing" />No score</span></>}
      {signals.actions}
      {exportFigure}
      <span className="eg-pg-hint">Drag to pan · Scroll to zoom · Click to inspect</span>
    </div>
  </div>;
}
