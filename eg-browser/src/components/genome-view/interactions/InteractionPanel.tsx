import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/16/solid";
import type { InteractionRequest, InteractionSource } from "wuepgg3-track/src/lib/InteractionViews";
import { chromosomePairs, selectContacts, visibleSegments, type Contact, type Pair, type Segment } from "@/lib/interactionData";
import ResizablePanel from "../../ui/panel/ResizablePanel";
import { chordDiagram, circletDiagram } from "./layout";
import { InteractionPlot, download, number, rangeText } from "./InteractionPlot";
import "./InteractionPanel.css";

const palettes = {
  Coast: ["#187a94", "#e09b43", "#6862ad", "#32a27d", "#cc6a85", "#5587ca", "#a7764e", "#809c46"],
  Classic: ["#286fad", "#ef8633", "#349050", "#c9454b", "#9467bd", "#8c564b", "#e377c2", "#748392"],
  Indigo: ["#49388a", "#556bb3", "#408cc1", "#2ca6ae", "#5eb98a", "#abbd6d"],
};
const scopes = {
  both: "Both anchors in view",
  either: "Either anchor in view",
  chromosomes: "Chromosomes in view",
  all: "Whole genome",
};
type Scope = keyof typeof scopes;
type Overview = { file: Blob | string; contacts?: Contact[]; bin?: number; error?: string };

function chromosomeLayout(source: InteractionSource, pairs: Pair[], whole: boolean): Segment[] {
  const included = new Set(pairs.flatMap(p => [p.a, p.b]));
  return source.genome.navContext.getFeatures()
    .filter(f => whole || included.has(f.getName()))
    .map(f => ({ chr: f.getName(), start: 0, end: f.getLength() }));
}

export default function InteractionPanel({ request, source, onClose }: {
  request: InteractionRequest; source?: InteractionSource; onClose: () => void;
}) {
  const [mode, setMode] = useState(request.mode);
  const [scope, setScope] = useState<Scope>("both");
  const [overview, setOverview] = useState<Overview>();
  const [metric, setMetric] = useState<"count" | "score">("count");
  const [palette, setPalette] = useState<keyof typeof palettes>("Coast");
  const [color, setColor] = useState("#227aaf");
  const [limit, setLimit] = useState(500);
  const [ribbons, setRibbons] = useState(false);
  const [flank, setFlank] = useState(0);
  const [min, setMin] = useState("");
  const [max, setMax] = useState("");
  const [between, setBetween] = useState(false);
  const [hide, setHide] = useState(false);
  const [layout, setLayout] = useState("auto");
  const [selected, setSelected] = useState<Pair>();
  const svg = useRef<SVGSVGElement>(null);
  const container = useRef<HTMLDivElement>(null);
  const isChord = mode === "chord";
  const isOverview = scope === "all" || scope === "chromosomes";
  const model = source?.model;
  const colored = model?.type === "longrangecolor";
  const genome = source?.genome.genome.getName();
  const file: Blob | string = model?.fileObj || model?.url || "";
  const canOverview = model?.type === "hic" && file && (!model.genome || model.genome === genome);
  const current = overview?.file === file ? overview : undefined;

  useEffect(() => {
    setMode(request.mode);
    container.current?.focus({ preventScroll: true });
  }, [request]);
  useEffect(() => {
    const close = (e: KeyboardEvent) => {
      const host = container.current?.closest(".eg-browser");
      if (e.key === "Escape" && host && (host.hasAttribute("data-standalone") || e.composedPath().includes(host))) onClose();
    };
    window.addEventListener("keydown", close, true);
    return () => window.removeEventListener("keydown", close, true);
  }, [onClose]);

  // The very coarse, unnormalized All matrix is an explicit opt-in. Share
  // one read between both views. Never substitute it for regional data.
  async function chooseScope(next: Scope) {
    setScope(next);
    setLayout("auto");
    setBetween(false);
    setMin("");
    setMax("");
    if (!source || !canOverview || next === "both" || next === "either" || (current && !current.error)) return;
    setOverview({ file });
    try {
      const { HicSource } = await import("wuepgg3-track/src/getRemoteData/hicSource");
      const hic = new HicSource(file);
      const data = await hic.getDataAll(source.genome.navContext);
      setOverview(prev => prev?.file === file
        ? { file, contacts: data as unknown as Contact[], bin: hic.wholeGenomeBinSize } : prev);
    } catch {
      setOverview(prev => prev?.file === file
        ? { file, error: "Could not read the genome overview. This file may lack a whole-genome map." } : prev);
    }
  }

  const segments = useMemo(() => source ? visibleSegments(source.region, source.width, source.window) : [], [source]);
  const raw = isOverview ? current?.contacts : source?.data;
  const inRange = useMemo(() => selectContacts((raw ?? []) as readonly Contact[], model?.type ?? "", segments, scope),
    [raw, model?.type, segments, scope]);
  const contacts = useMemo(() => inRange.filter(d => (!between || d.locus1.chr !== d.locus2.chr)
    && (!hide || !(d.locus1.chr.includes("_") || d.locus2.chr.includes("_")))
    && (!min || d.score >= Number(min)) && (!max || d.score <= Number(max))), [inRange, between, hide, min, max]);
  const pairs = useMemo(() => chromosomePairs(contacts), [contacts]);
  const ring = useMemo(() => {
    if (!source || isChord) return [];
    if (scope === "both" && layout === "auto") return segments;
    return chromosomeLayout(source, pairs, layout === "genome" || (layout === "auto" && scope === "all"))
      .filter(s => !hide || !s.chr.includes("_"));
  }, [source, isChord, scope, layout, segments, pairs, hide]);
  const tooMany = useMemo(() => isChord
    ? pairs.length > 20000 || new Set(pairs.flatMap(p => [p.a, p.b])).size > 500
    : ring.length > 500, [isChord, pairs, ring]);
  const diagram = useMemo(() => tooMany ? { sectors: [], bands: [] } : isChord ? chordDiagram(pairs, metric) : circletDiagram(contacts, ring, ribbons ? flank : 0, limit),
    [tooMany, isChord, contacts, ring, pairs, metric, flank, ribbons, limit]);
  const colors = useMemo(() => {
    const list = palettes[palette];
    return new Map(diagram.sectors.map((sector, i) => [sector.chr, list[i % list.length]]));
  }, [diagram, palette]);
  const column = isChord ? metric : "count";
  const sorted = useMemo(() => [...pairs].sort((a, b) => Math.abs(b[column]) - Math.abs(a[column])), [pairs, column]);
  const focus = selected && pairs.includes(selected) ? selected : undefined;
  const region = segments.length === 1 ? rangeText(segments[0]) : segments.length + " regions";
  const title = model?.options?.label || model?.label || model?.name || "Interaction track";
  const total = number(contacts.length) + (model?.type === "hic" ? " bin pairs" : " contacts");
  const location = scope === "all" ? scopes.all : scope === "chromosomes"
    ? Array.from(new Set(segments.map(s => s.chr))).join(", ") : region;
  const subtitle = [genome, location, total].join(" · ");
  const error = isOverview && current?.error;
  const status = !source ? "Waiting for the track. Check the row for loading errors."
    : isOverview && !current?.contacts ? error || "Loading the Hi-C overview…"
    : min && max && Number(min) > Number(max) ? "Minimum score must be at most the maximum score."
    : !contacts.length ? inRange.length ? "No contacts match these filters." : scope === "both"
      ? "No pairs have both anchors here. Try either anchor or zoom out." : "No contacts in this range."
    : tooMany ? "Too many chromosomes or pairs to draw. Choose a narrower range or hide contigs."
    : !diagram.bands.length ? isChord ? "All score totals are zero. Choose contact count."
      : "No contacts could be placed on these chromosomes." : "";
  const details = isChord ? (metric === "count" ? "Contact count" : "Total score")
    : number(diagram.bands.length) + " of " + number(contacts.length) + " links";
  const caption = isOverview ? "Unnormalized · " + number(current?.bin ?? 0) + " bp bins" : scopes[scope];

  return <div className="eg-interaction-host" ref={container} tabIndex={-1}>
    <ResizablePanel header title="Interaction views" initialWidth={794} initialHeight={590} minWidth={342} minHeight={360}
      onClose={onClose} navigationPath={[]}>
      <div className="eg-interactions">
        <div className="eg-interaction-header">
          <div><strong title={title}>{title}</strong><small>{subtitle}</small></div>
          <div className="eg-interaction-tabs">
            <button type="button" aria-pressed={!isChord} onClick={() => setMode("circlet")}>Circlet</button>
            <button type="button" aria-pressed={isChord} onClick={() => setMode("chord")}>Chord</button>
          </div>
          <button type="button" className="eg-action" disabled={!!status} onClick={() => svg.current &&
            download(svg.current, title + "-" + mode, title + " · " + (isChord ? "Chord" : "Circlet"), subtitle + " · " + details, caption + (between ? " · Between chromosomes only" : ""))}>
            <ArrowDownTrayIcon width={15} /> Download SVG
          </button>
        </div>
        <div className="eg-interaction-body">
          <div className="eg-interaction-figure">
            {status ? <div role="status">{status}
              {error && <button type="button" className="eg-action eg-outline" onClick={() => chooseScope(scope)}>Retry</button>}
            </div> : <>
              <InteractionPlot diagram={diagram} colors={colors} color={color} count={contacts.length} svg={svg}
                focus={focus} ribbons={ribbons} title={title + " · " + subtitle} metric={metric} />
              <div className="eg-interaction-caption">
                <strong>{details}</strong><span>{caption}</span>
              </div>
            </>}
          </div>
          <div className="eg-interaction-controls">
            <label>Data range
              <select aria-label="Data range" value={scope} onChange={e => chooseScope(e.target.value as Scope)}>
                <optgroup label="Loaded track">
                  <option value="both">{scopes.both}</option>
                  <option value="either">{scopes.either}</option>
                </optgroup>
                {canOverview && <optgroup label="Load Hi-C overview">
                  <option value="chromosomes">{scopes.chromosomes}</option>
                  <option value="all">{scopes.all}</option>
                </optgroup>}
              </select>
            </label>
            {isOverview && <small>Approximate positions from the file’s unnormalized overview.</small>}
            {isChord ? <label>Ribbon width
              <select value={metric} onChange={e => setMetric(e.target.value as "count" | "score")}>
                <option value="count">Contact count</option>
                <option value="score">Total score (magnitude)</option>
              </select>
            </label> : <>
              <label>Ring layout
                <select value={layout} onChange={e => setLayout(e.target.value)}>
                  <option value="auto">{scope === "both" ? "Visible regions" : scope === "all" ? "Whole genome" : "Linked chromosomes"}</option>
                  {(scope === "both" || scope === "all") && <option value="linked">Linked chromosomes</option>}
                  {scope !== "all" && <option value="genome">Whole genome</option>}
                </select>
              </label>
              <div className="eg-interaction-fields">
                <label>Top links
                  <select value={limit} onChange={e => setLimit(Number(e.target.value))}>
                    {[100, 500, 1000, 5000].map(n => <option key={n} value={n}>{number(n)}</option>)}
                  </select>
                </label>
                <label>Shape
                  <select aria-label="Link shape" value={ribbons ? "ribbon" : "curve"} onChange={e => setRibbons(e.target.value === "ribbon")}>
                    <option value="curve">Curves</option>
                    <option value="ribbon">Ribbons</option>
                  </select>
                </label>
              </div>
              {ribbons && <label>Flank (bp)
                <input type="number" min="0" value={flank} onChange={e => setFlank(Math.max(0, Math.floor(Number(e.target.value))))} />
              </label>}
            </>}
            <div className="eg-interaction-fields">
              <label>Min score<input type="number" step="any" placeholder="Auto" value={min} onChange={e => setMin(e.target.value)} /></label>
              <label>Max score<input type="number" step="any" placeholder="Auto" value={max} onChange={e => setMax(e.target.value)} /></label>
            </div>
            <div className="eg-interaction-fields">
              <label>Palette<select value={palette} onChange={e => setPalette(e.target.value as keyof typeof palettes)}>
                {Object.keys(palettes).map(key => <option key={key}>{key}</option>)}
              </select></label>
              {!isChord && <label>{colored ? "Fallback" : "Links"}<input type="color" value={color} onChange={e => setColor(e.target.value)} /></label>}
            </div>
            {(scope !== "both" || segments.length > 1 || between) && <label className="eg-interaction-check">
              <input type="checkbox" checked={between} onChange={e => setBetween(e.target.checked)} /> Between chromosomes only
            </label>}
            <label className="eg-interaction-check">
              <input type="checkbox" checked={hide} onChange={e => setHide(e.target.checked)} /> Hide contigs with “_”
            </label>
            <small>{isChord ? "Ribbons group chromosome pairs." : "Ranked by absolute score."}
              {colored && !isChord ? " Link colors come from the file."
                : (!isChord || metric === "score") && " Red indicates negative scores."}</small>
            {pairs.length > 0 && <div className="eg-interaction-pairs">
              <div>Chromosome pair <span>{column === "count" ? "Count" : "Score"}</span></div>
              {sorted.slice(0, 100).map(p => (
                <button key={JSON.stringify([p.a, p.b])} type="button" aria-pressed={focus === p}
                  onClick={() => setSelected(focus === p ? undefined : p)}>
                  <i style={{ background: colors.get(p.a) }} />{p.a}
                  <i style={{ background: colors.get(p.b) }} />{p.b}
                  <span>{number(p[column])}</span>
                </button>
              ))}
              {pairs.length > 100 && <small>Top 100 of {number(pairs.length)} pairs</small>}
            </div>}
          </div>
        </div>
      </div>
    </ResizablePanel>
  </div>;
}
