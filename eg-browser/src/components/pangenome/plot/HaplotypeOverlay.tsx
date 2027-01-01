import { Fragment, useMemo, useState, type MouseEvent, type ReactNode } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import { SignalRows, type SignalHover } from "./SignalRows";
import type { SignalTracks } from "./useSignalTracks";
import type { NativeProfile } from "./nativeProfile";
import { methylationDifference } from "./linkedCpGs";
import { closestMark, overlayData, type Mark } from "./overlayData";
import { useNativeProfile, type Eligible, type ProfileCache } from "./useNativeProfiles";
import type { Lane, Span } from "./projection";
import "./HaplotypeOverlay.css";

interface Props extends Span {
  entries: (Eligible | undefined)[];
  signals: SignalTracks;
  overlay: boolean;
  haplotypes: string[];
  profiles: ProfileCache;
  save: (key: string, value: NativeProfile) => void;
  inspect: (site: number) => void;
  native: () => void;
  lanes: Lane[];
  chartRows: ReactNode[];
  tube: ReactNode;
  navigation: (snap?: number) => ReactNode;
}

const num = (n: number) => n.toLocaleString("en-US", { maximumFractionDigits: 2 });

function describeCall(mark: Mark, profile?: NativeProfile) {
  if (mark.c === undefined) return "CpG loss";
  const score = mark.score !== undefined ? num(mark.score) + "%"
    : profile?.ont.status === "ok" ? "No score" : "ONT unavailable";
  return (mark.kind === "gain" ? "CpG gain · " : "") + "C " + num(mark.c + 1) + " · " + score;
}

// All rows share reference coordinates. A CG mark sits halfway between
// the two bases, even when the native cytosine is on the reverse path.
function geometry(item: Eligible, profile: NativeProfile | undefined, start: number, width: number) {
  const { marks, measured, pins, nativeOnly, transcript } = overlayData(item.map, profile);
  const x = (offset: number) => (offset * 1000 / width).toFixed(3);
  const lines = { values: "", zero: "", missing: "", loss: "", gain: "", pins: "" };
  for (const { ref, score, kind } of marks) {
    const left = "M" + x(ref + 1 - start) + " ";
    if (kind === "loss") lines.loss += left + "40l-3 -5h6Z";
    else if (score === undefined) lines.missing += left + "44v3";
    else if (score === 0) lines.zero += left + "40v2";
    else lines.values += left + "42V" + (41 - .34 * score).toFixed(2);
    if (kind === "gain") lines.gain += left + "1l-3 5h6Z";
  }
  for (const pin of pins) lines.pins += "M" + x(pin.boundary) + " 4v39";
  let body = "", exons = "";
  if (transcript) {
    for (const span of transcript.body) {
      body += "M" + x(span.start) + " 55H" + x(span.end);
      for (let at = Number(x(span.start)) + 10; at < Number(x(span.end)) - 4; at += 36) {
        const step = transcript.reverse ? -3 : 3;
        body += "M" + at + " 53l" + step + " 2l" + -step + " 2";
      }
    }
    for (const exon of transcript.exons) exons += "M" + x(exon.start) + " 55H" + x(exon.end);
  }
  return { marks, measured, nativeOnly, transcript, pins, lines, body, exons };
}

type TrackProps = Pick<Props, "start" | "end" | "save" | "inspect" | "native"> & {
  item: Eligible; profile?: NativeProfile;
  plot: ReturnType<typeof geometry>; selected?: Mark; difference?: string;
  cursor?: number; point: (ref?: number) => void;
};

function Track({ item, profile, start, end, save, inspect, native, cursor, point, plot, selected, difference }: TrackProps) {
  const { loading, error, retry } = useNativeProfile(item, profile, save);
  const width = end - start;
  const { marks, measured, nativeOnly, transcript, pins, lines, body, exons } = plot;
  const at = cursor === undefined ? undefined : 100 * (cursor + 1 - start) / width;
  const { label, contig } = item.donor;
  const available = profile?.ont.status === "ok";
  const pin = pins.length === 1 ? pins[0] : undefined;
  function near(e: MouseEvent<SVGRectElement>) {
    const rect = e.currentTarget.getBoundingClientRect();
    return closestMark(marks, start - 1 + width * (e.clientX - rect.left) / rect.width, 6 * width / rect.width);
  }
  return <div className="eg-oh-track" role="group" aria-label={label + " aligned methylation"}
    data-figure-row="methylation" aria-busy={loading} data-failed={error || undefined}
    data-measured={measured} data-native-only={nativeOnly}>
    <svg viewBox="0 0 1000 64" preserveAspectRatio="none">
      <path className="eg-oh-guides" d="M0 7H1000M0 24H1000M0 42H1000" />
      {Object.entries(lines).map(([kind, d]) => d && <path key={kind} className={"eg-oh-" + kind} d={d}
        vectorEffect="non-scaling-stroke" />)}
      {transcript && <g className="eg-oh-gene">
        <title>{transcript.gene.name + " · " + transcript.gene.id + " · " + contig + ":" +
          num(transcript.gene.start + 1) + "–" + num(transcript.gene.end) + " (" + transcript.gene.strand + ")"}</title>
        <path d={body} /><path d={exons} strokeWidth="6" strokeLinecap="square" />
      </g>}
      <rect width="1000" height="48" fill="transparent" style={{ cursor: "crosshair" }}
        onMouseMove={e => point(near(e)?.ref)} onMouseLeave={() => point()}
        onClick={e => { const site = near(e)?.site; if (site !== undefined) inspect(site); }} />
    </svg>
    <div className="eg-oh-info">
      {loading ? "Reading tracks…" : <>
        <span>{available ? num(measured) + " scores" : "ONT unavailable"}</span>
        {error && <button type="button" onClick={retry}>Retry</button>}
        {nativeOnly > 0 && <button type="button" className="eg-oh-native" onClick={native}
          title="Show these CpGs on the native donor axis">{num(nativeOnly)} native only ›</button>}
      </>}
      <span>{transcript ? "CAT · " + transcript.gene.name : !loading &&
        (profile?.genes.status === "ok" ? "No mapped CAT" : "CAT unavailable")}</span>
    </div>
    {pin && at === undefined && <button className="eg-oh-pin" type="button" onClick={native}
      style={pin.boundary < width / 2 ? { left: (100 * pin.boundary / width) + "%" }
        : { right: (100 * (width - pin.boundary) / width) + "%" }}
      title={num(pin.length) + " bp insertion after " + num(start + pin.boundary) + " · Open on donor axis"}>
      {num(pin.count)} inserted CpG{pin.count === 1 ? "" : "s"} ›</button>}
    {at !== undefined && <span className="eg-oh-readout" style={at < 50 ? { right: 6 } : { left: 6 }}>
      Ref {num(cursor! + 1)} · {selected ? describeCall(selected, profile) : "No mapped pair"}
      {difference && <b title="Difference in percentage points">{difference}</b>}
    </span>}
  </div>;
}

export default function HaplotypeOverlay(props: Props) {
  const { entries, signals, overlay } = props;
  const [cursor, point] = useState<number>();
  const [hover, setHover] = useState<SignalHover>();
  const { lanes, chartRows, tube, profiles, start, end, native, inspect, save } = props;
  const plots = useMemo(() => overlay ? entries.map(item => item &&
    geometry(item, profiles[item.donor.label], start, end - start)) : [], [overlay, entries, profiles, start, end]);
  const calls = plots.map(plot => plot && cursor !== undefined ? closestMark(plot.marks, cursor, 0) : undefined);
  const delta = calls.length === 2 ? methylationDifference(calls[0]?.score, calls[1]?.score) : undefined;
  function strip(i: number, name?: ReactNode) {
    const lane = lanes[i];
    const row = lane.color - 1;
    const item = entries[row];
    return <div key={"assay-" + i} className="eg-oh-row" data-figure-row={name ? "donor" : undefined} data-index={i} data-lane={lane.color}>
      {(overlay || !item) && <>
        <div className="eg-oh-label">{name}
          {overlay && <><strong>5mC</strong><span>100%</span><span>0%</span></>}
        </div>
        {item ? <Track {...{ start, end, inspect, native, save, point, cursor, item }} profile={profiles[lane.label]}
          plot={plots[row]!} selected={calls[row]}
          difference={row === 0 && delta ? props.haplotypes.join(" − ") + "   " + delta : undefined} />
          : <div className="eg-oh-unavailable" data-figure-row="unavailable">{siteCatalog?.hprc
            ? "No unique, complete donor interval with a matching assembly."
            : "HPRC release 2 genome catalog unavailable."}</div>}
      </>}
      {item && <SignalRows signals={signals} label={lane.label} name={overlay ? undefined : name}
        linked={{ hover, point: setHover, inspect }} />}
    </div>;
  }
  // Flank the tube with its matching upper and lower donors. If a path
  // repeats, retain all original labels and the unmerged graph drawing.
  const paired = tube && lanes.length === entries.length + 1;
  return <>
    {paired ? <>
      {strip(1, chartRows[1])}
      {chartRows[0]}{tube}
      {lanes[2] && strip(2, chartRows[2])}
    </> : tube ? <>
      {chartRows}{tube}
      {entries.map((_, i) => strip(lanes.findIndex(l => l.color === i + 1), <b className="eg-oh-path">{props.haplotypes[i]}</b>))}
    </> : lanes.map((lane, i) => <Fragment key={i}>
      {chartRows[i]}{lane.color > 0 && strip(i)}
    </Fragment>)}
    {props.navigation(cursor)}
  </>;
}
