import { useCallback, useEffect, useMemo, useState } from "react";
import type { GraphReader, GraphSummary } from "./gbz/client";
import { displayRegion, graphChoices, initialLanes, modes, type Mode, type Example, type Locus } from "./comparison";
import { cpgExamples } from "./hprc";
import type { CpGPin } from "./plot/linkedCpGs";
import Walks from "./plot/Walks";
import { initialWalkInterval, walkFields, walkSelection } from "./plot/walkData";
import GraphOverview from "./GraphOverview";
import type { SignalLayer } from "./plot/signalData";
import { activeSignals, type CustomSignal } from "./plot/customSignal";
import SignalControls from "./plot/SignalControls";
import LinkedPlot from "./LinkedPlot";
import type { DensityView, SharedComparison } from "./sharedView";
import { ShareView, ReviewTracks } from "./ShareView";

export type OpenGraph = {
  reader: GraphReader;
  summary: GraphSummary;
  shared?: SharedComparison;
  preset?: { kind: "example"; reference: string } | { kind: "hprc"; reference: string; lanes: string[] };
};

interface Props {
  graph: OpenGraph;
  sharing: boolean;
  closeShare: () => void;
  assembly: string;
  lengths: Map<string, number>;
  locus?: Locus;
  jump: (locus: Locus) => void;
  jumpExample?: (name: Example) => void;
}

export default function GraphComparison({ graph, lengths, assembly, locus, jump, jumpExample, sharing, closeShare }: Props) {
  const { refs, all } = useMemo(() => graphChoices(graph.summary.haplotypes, lengths), [graph, lengths]);
  const { preset, shared } = graph;
  const initial = shared?.view;
  const [walk, setWalk] = useState(() => initial?.walk
    ? { position: initial.position, fields: walkFields(initial.walk) } : undefined);
  const [review, setReview] = useState(!!shared?.custom.length);
  const [density, setDensity] = useState<DensityView>(initial?.density ?? { metric: "branches" });
  const [focus, setFocus] = useState(() => initial?.site !== undefined && locus
    ? { contig: locus.contig, site: initial.site } : undefined);
  // A shared key must resolve in its source row before it can be shared again.
  const position = locus && displayRegion(locus);
  const [selection, setSelection] = useState(() => initial?.cpg
    ? { position: initial.position, pin: initial.cpg, pending: true } : undefined);
  const pin = selection?.position === position ? selection : undefined;
  useEffect(() => {
    if (selection && !pin) setSelection(undefined);
  }, [selection, pin]);
  const setPin = useCallback((next?: CpGPin) => {
    setSelection(next && position ? { position, pin: next, pending: false } : undefined);
  }, [position]);
  const [chosen, setChosen] = useState(preset?.reference ?? "");
  const [reference, setReference] = useState<string | undefined>(preset?.reference);
  const [overlay, setOverlay] = useState(initial?.overlay);
  const [signals, setSignals] = useState<SignalLayer[]>(initial?.layers ?? []);
  const [custom, setCustom] = useState<CustomSignal[]>([]);
  const [nextId, setNextId] = useState(1);
  const [showSignals, setShowSignals] = useState(false);
  const [overview, setOverview] = useState(!!initial?.density);
  const [mode, setMode] = useState<Mode>(initial?.mode ?? "linear");
  const [selected, setSelected] = useState<string[] | undefined>(initial?.lanes ?? (preset?.kind === "hprc" ? preset.lanes : undefined));
  const options = useMemo(() => {
    // A second indexed path can itself be a comparison lane, e.g. CHM13
    // in an hg38 view. Keep diploid samples first in the initial selection.
    return [...all.filter(key => !refs.has(key)), ...all.filter(key => key !== reference && refs.has(key))];
  }, [all, reference, refs]);
  const defaults = useMemo(() => initialLanes(options), [options]);
  const lanes = selected ?? defaults;
  const active = useMemo(() => activeSignals(custom, lanes), [custom, lanes]);
  const count = signals.length + active.length;
  const hprc = preset?.kind === "hprc";
  const wide = hprc && (!locus || locus.end - locus.start > 150000);
  const map = hprc && (overview || wide);
  useEffect(() => {
    if (!map) setDensity(previous => previous.pin === undefined ? previous : { metric: previous.metric });
  }, [map]);
  const paths = reference && refs.get(reference);
  if (!refs.size) return <p role="alert">No indexed reference shares a contig with {assembly}. Check the assembly or open another graph.</p>;
  // A shared contig name does not establish assembly identity.
  if (!reference || !paths) return <div className="eg-graph-start">
    <div><strong>Match the graph to {assembly}</strong>
      <p>Choose the path built from this exact assembly. Other paths can use different coordinates.</p></div>
    <select aria-label="Graph reference" value={chosen} onChange={e => setChosen(e.target.value)}>
      <option value="">Choose a reference</option>
      {Array.from(refs.keys(), key => <option key={key}>{key}</option>)}
    </select>
    <button type="button" className="eg-graph-button primary" disabled={!chosen}
      onClick={() => setReference(chosen)}>Link to {assembly}</button>
  </div>;

  const canShowSignals = hprc && !map && mode !== "walks" && mode !== "sequence";
  const displays: Mode[] = hprc ? [...modes, "epigenome", "walks"] : [...modes];
  const path = (locus && paths.get(locus.contig)) || paths.values().next().value;
  const fields = mode === "walks" && !map && locus
    ? walk?.position === displayRegion(locus) ? walk.fields : walkFields(initialWalkInterval(locus)) : undefined;
  const site = focus && locus && focus.contig === locus.contig && focus.site >= 2 * locus.start &&
    focus.site < 2 * locus.end ? focus.site : undefined;
  const controls = (index: number) => <select aria-label={"Haplotype " + (index + 1)}
    value={lanes[index] ?? ""} onChange={e => {
      const next = [...lanes];
      if (e.target.value) next[index] = e.target.value;
      else next.splice(index, 1);
      setPin();
      setSelected(next);
    }}>
    {index === 1 && <option value="">One haplotype</option>}
    {options.map(key => <option key={key} value={key} disabled={lanes[1 - index] === key}>{key}{refs.has(key) ? " (reference)" : ""}</option>)}
  </select>;
  return <>
    {sharing && locus && <ShareView close={closeShare} active={canShowSignals ? active : []}
      view={{ graph: hprc ? "hprc-2.1" : "example-1", assembly, position: displayRegion(locus), lanes,
        cpg: mode === "epigenome" && !map && !pin?.pending ? pin?.pin : undefined,
        walk: fields ? walkSelection(fields, locus) : undefined,
        mode, overlay, layers: signals, site: mode === "sequence" ? site : undefined, density: map ? density : undefined }} />}
    {review && shared && <ReviewTracks tracks={shared.custom} lanes={lanes} finish={load => {
      if (load) {
        setCustom(shared.custom);
        setNextId(shared.custom.length + 1);
      }
      setReview(false);
    }} />}
    <div className="eg-graph-controls">
      {preset?.kind === "hprc"
        ? <button type="button" className="eg-graph-button" disabled={!jumpExample}
            onClick={() => { setOverview(false); jumpExample?.("MICB"); }}>Go to MICB</button>
        : preset?.kind === "example"
        ? <div className="eg-graph-group" role="group" aria-label="Example region">
          {(["MICB", "KIR3DL1"] as const).map(gene => <button key={gene} type="button"
            aria-pressed={locus?.contig === (gene === "MICB" ? "chr6" : "chr19")}
            disabled={!jumpExample} onClick={() => jumpExample?.(gene)}>{gene}</button>)}
        </div>
        : <button type="button" className="eg-graph-button" title="Change reference"
          onClick={() => { setReference(undefined); setSelected(undefined); setFocus(undefined); }}>{reference} · Change</button>}
      {hprc && <button type="button" className="eg-graph-button" aria-pressed={map}
        title="Explore HPRC graph density across chromosomes" onClick={() => setOverview(true)}>Overview</button>}
      {hprc && <select aria-label="HPRC example" value="" disabled={!jumpExample} onChange={e => {
        const example = e.target.value;
        setPin();
        if (example === "ptprn2" || example === "aluya5") {
          const target = cpgExamples[example];
          if (lanes.length !== target.lanes.length || lanes.some((lane, i) => lane !== target.lanes[i])) {
            setSelected(target.lanes);
          }
          setMode(target.mode);
          setOverlay(true);
          // Epigenome already includes ONT 5mC. The "ont" layer is Fiber-seq.
          setSignals([]);
          setShowSignals(false);
          setOverview(false);
          jump(target.locus);
          return;
        }
        if (example === "signals") {
          setSelected(preset.lanes);
          setMode("tube");
          setSignals(["ont", "rna"]);
          setOverlay(false);
          setShowSignals(false);
          setOverview(false);
          jump({ contig: "chr6", start: 31493000, end: 31513000 });
          return;
        }
        if (example === "chr17") {
          setSelected(["HG01496#1", "NA18522#1"]);
          setMode("tube");
          setOverlay(true);
          setOverview(false);
          jump({ contig: "chr17", start: 249488, end: 250512 });
          return;
        }
        setSelected(preset.lanes);
        if (example !== "repeat") setOverlay(value => value ?? true);
        setOverview(false);
        setMode(example === "repeat" ? "walks" : "epigenome");
        if (example === "repeat") jumpExample?.("MICB");
        else jump(example === "gene" ? { contig: "chr6", start: 31493000, end: 31513000 }
          : { contig: "chr6", start: 31498400, end: 31498900 });
      }}>
        <option value="" disabled>Examples</option>
        <option value="signals">MICB signals</option>
        <option value="gene">MICB gene</option>
        <option value="insertion">MICB insertion</option>
        <option value="repeat">MICB repeat</option>
        <option value="chr17">chr17 shared path</option>
        {Object.entries(cpgExamples).map(([id, item]) => <option key={id} value={id}>{item.label}</option>)}
      </select>}
      {!map && options.length > 0 && <div className="eg-graph-pair">
        {controls(0)}{options.length > 1 && <><span>vs</span>{controls(1)}</>}
      </div>}
      {hprc && !map && (mode === "linear" || mode === "tube" || mode === "variants") &&
        <label className="eg-graph-overlay" title="Align donor ONT methylation and CAT genes to GRCh38">
          <input type="checkbox" checked={!!overlay} onChange={e => setOverlay(e.target.checked)} />5mC + genes
        </label>}
      {canShowSignals && <button type="button" className="eg-graph-button eg-sig-toggle"
        aria-expanded={showSignals} aria-label="Signals" title="Fiber-seq, Kinnex RNA and custom BigWig, BED or BigBed tracks"
        onClick={() => setShowSignals(!showSignals)}>
        Signals{count > 0 && <b>{count}</b>} {showSignals ? "▴" : "▾"}
      </button>}
      {!wide && <div className="eg-graph-group" role="group" aria-label="Graph display">
        {displays.map(name => <button key={name} type="button" aria-pressed={!map && mode === name}
          onClick={() => {
            if (name === "epigenome") setOverlay(value => value ?? true);
            setMode(name);
            setOverview(false);
          }}>{name[0].toUpperCase() + name.slice(1)}</button>)}
      </div>}
    </div>
    {canShowSignals && showSignals && <SignalControls lanes={lanes} layers={signals} setLayers={setSignals}
      tracks={custom} nextId={nextId} setTracks={tracks => {
        if (tracks.length > custom.length) setNextId(nextId + 1);
        setCustom(tracks);
      }} />}
    {map ? <GraphOverview density={density} onDensity={setDensity} sourceHash={graph.summary.sourceHash} locus={locus} lengths={lengths}
        jump={target => { setOverview(false); setMode("linear"); jump(target); }} />
      : !locus ? <p role="status">Choose a single chromosome interval in the main browser to follow it here.</p>
      : !path || !lanes.length ? <p role="status">This graph has no other haplotype to compare.</p>
      : fields ? <Walks fields={fields} change={fields => setWalk({ position: displayRegion(locus), fields })} key={locus.contig + ":" + locus.start + "-" + locus.end}
        reader={graph.reader} locus={locus} lanes={lanes} sourceHash={graph.summary.sourceHash} />
      : <LinkedPlot reader={graph.reader} path={path} length={lengths.get(path.contig)!} locus={locus}
        selection={{ pin: pin?.pin, pending: pin?.pending, setPin }}
        site={site} setSite={site => setFocus({ contig: locus.contig, site })}
        jump={jump} mode={mode} lanes={lanes} onInspect={() => setMode("sequence")}
        layers={signals} custom={active} overlay={hprc && !!overlay} onNative={() => setMode("epigenome")}
        hprc={hprc} sourceHash={graph.summary.sourceHash} />}
  </>;
}
