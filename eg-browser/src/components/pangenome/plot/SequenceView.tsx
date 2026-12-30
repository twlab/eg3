import { useMemo, useRef, useState } from "react";
import { ArrowDownTrayIcon, ChevronLeftIcon, ChevronRightIcon } from "@heroicons/react/16/solid";
import { downloadBlob } from "@/lib/figureDownload";
import type { Locus } from "../comparison";
import type { SubgraphJson } from "../gbz/subgraph";
import type { Span } from "./projection";
import {
  allele, baseSite, contextAt, exportSite, isInsertion, nativeBases, nativePosition,
  positionOf, traceSequence, windowSites, type OntResult, type SequenceRow,
} from "./sequence";
import { useTrackCursor } from "./useTrackCursor";
import type { ProfileCache } from "./Epigenome";
import NativeLocus from "./NativeLocus";
import NativeMethylation from "./NativeMethylation";
import "./SequenceView.css";

interface Props extends Span {
  graph: SubgraphJson;
  profiles: ProfileCache;
  reference: string;
  haplotypes: string[];
  selected?: number;
  select: (site: number) => void;
  jump: (locus: Locus) => void;
  hprc: boolean;
  sourceHash?: string;
}

const num = (n: number) => n.toLocaleString("en-US");
const name = (site: number) => (isInsertion(site) ? "Before " : "") + num(positionOf(site) + 1);
const shade = ["reference", "teal", "blue"];

function strip(row: SequenceRow, columns: number[], focus: number, cg?: number) {
  return columns.map(site => {
    const call = allele(row, site);
    const active = focus === site;
    const bp = positionOf(site);
    const context = !isInsertion(site) && cg !== undefined && (bp === cg || bp === cg + 1);
    const text = call.kind === "unmapped" ? "?" : call.kind === "gap" ? "·"
      : call.kind === "deletion" ? "−" : call.kind === "insertion" ? "+"
      : call.kind === "replacement" ? "◆" : call.text;
    const description = call.text.length > 32 ? num(call.text.length) + " bases" : call.text;
    return <span key={site} data-base={text} data-kind={call.kind} data-cg={context || undefined}
      aria-current={active || undefined} title={name(site) + " · " + call.kind + " " + description}>{text}</span>;
  });
}

function Locator({ start, end, focus, changes, cpg, select }: Span & {
  focus: number; changes: number[]; cpg: number[]; select: (site: number) => void;
}) {
  const bp = positionOf(focus);
  const ruler = useRef<HTMLDivElement>(null);
  const fraction = (site: number) => (positionOf(site) - start + (isInsertion(site) ? 0 : .5)) / (end - start);
  const ticks = (sites: number[], line: string) => sites.map(s => "M" + 1000 * fraction(s) + line).join("");
  const cursor = useTrackCursor({ ruler, fraction: fraction(focus), width: isInsertion(focus) ? 0 : 1 / (end - start) });
  return <div className="eg-seq-locator">
    <span>{num(start + 1)}</span>
    {cursor}
    <div ref={ruler} role="slider" tabIndex={0} aria-label="Inspect reference base" aria-valuemin={start + 1}
      aria-valuemax={end} aria-valuenow={bp + 1} aria-valuetext={name(focus)}
      onKeyDown={e => {
        const positions: Record<string, number> = { ArrowRight: bp + 1, ArrowUp: bp + 1,
          ArrowLeft: bp - 1, ArrowDown: bp - 1, Home: start, End: end - 1 };
        if (!(e.key in positions)) return;
        e.stopPropagation();
        e.preventDefault();
        select(baseSite(Math.max(start, Math.min(end - 1, positions[e.key]))));
      }}
      onClick={e => {
        const rect = e.currentTarget.getBoundingClientRect();
        const x = (e.clientX - rect.left) / rect.width;
        let nearest = baseSite(Math.max(start, Math.min(end - 1, Math.floor(start + x * (end - start)))));
        let distance = 4;
        for (const site of changes) {
          const delta = Math.abs(fraction(site) - x) * rect.width;
          if (delta < distance) { nearest = site; distance = delta; }
        }
        select(nearest);
      }}>
      <svg viewBox="0 0 1000 20" preserveAspectRatio="none" aria-hidden>
        <path d={ticks(changes, " 6v8")} stroke="var(--pg-substitution)" strokeWidth="2" />
        <path d={ticks(cpg, " 2v16")} stroke="var(--pg-teal)" strokeWidth="3" />
      </svg>
      <b style={{ left: 100 * fraction(focus) + "%" }} />
    </div>
    <span>{num(end)}</span>
  </div>;
}

export default function SequenceView({ graph, start, end, reference, haplotypes, selected, select,
    jump, hprc, sourceHash, profiles }: Props) {
  const view = { start, end };
  const { rows, changes, cpg } = useMemo(() => traceSequence(graph, { start, end }, reference, haplotypes),
    [graph, start, end, reference, haplotypes]);
  const [filter, setFilter] = useState("all");
  const [message, setMessage] = useState("");
  const [draft, setDraft] = useState<string>();
  const [measurements, setMeasurements] = useState<{ left: number; results: Record<number, OntResult> }>();
  const sites = filter === "cpg" ? cpg : changes;
  const focus = selected !== undefined && positionOf(selected) >= start && positionOf(selected) < end &&
    (!isInsertion(selected) || changes.includes(selected)) ? selected : sites[0] ?? baseSite(Math.floor((start + end) / 2));
  const bp = positionOf(focus);
  const contig = rows[0].lane.contig!;
  const columns = windowSites(view, focus, changes);
  const context = contextAt(rows, focus, view);
  const loaded: Record<number, OntResult> = {};
  if (context) rows.forEach((row, i) => {
    const track = profiles[row.lane.label]?.ont;
    if (track?.status !== "ok" || context.pairs[i] !== "CG") return;
    const left = allele(row, baseSite(context.left)), right = allele(row, baseSite(context.left + 1));
    if (!left.native || !right.native) return;
    const c = Math.min(left.native.start, right.native.start);
    loaded[i] = { c, url: track.url, value: track.records.find(r => r.c === c)?.value ?? null };
  });
  const calls = rows.map(row => allele(row, focus));
  const lost = context?.pairs[0] === "CG";
  const index = sites.indexOf(focus);
  const zoomStart = Math.min(end - 101, Math.max(start, bp - 50));
  function go(site: number) {
    setMessage("");
    setDraft(undefined);
    // Only export measurements still on screen.
    if (contextAt(rows, site, view)?.left !== context?.left) setMeasurements(undefined);
    select(site);
  }
  function step(direction: number) {
    const candidates = direction > 0 ? sites : [...sites].reverse();
    go(candidates.find(s => (s - focus) * direction > 0) ?? candidates[0]);
  }
  return <div className="eg-pg-plot eg-seq" role="region" aria-label="Haplotype sequences">
    <div className="eg-seq-tools">
      <div className="eg-graph-group">
        <select aria-label="Difference filter" value={filter} onChange={e => {
          const next = e.target.value;
          const choices = next === "cpg" ? cpg : changes;
          setFilter(next);
          if (choices.length && !choices.includes(focus)) go(choices[0]);
        }}>
          <option value="all">Differences ({changes.length})</option>
          <option value="cpg">CpG changes ({cpg.length})</option>
        </select>
        {[-1, 1].map(dir => <button type="button" key={dir} disabled={!sites.length}
          aria-label={dir > 0 ? "Next difference" : "Previous difference"} onClick={() => step(dir)}>
          {dir > 0 ? <ChevronRightIcon width={15} /> : <ChevronLeftIcon width={15} />}
        </button>)}
      </div>
      <form onSubmit={e => {
        e.preventDefault();
        if (draft === undefined) return;
        const p = Number(draft.replace(/,/g, ""));
        if (!/^(?:\d+|\d{1,3}(?:,\d{3})+)$/.test(draft) || !Number.isSafeInteger(p) || p <= start || p > end) {
          setMessage("Enter a position from " + num(start + 1) + " to " + num(end) + ".");
        } else go(baseSite(p - 1));
      }}>
        <label>{contig}{isInsertion(focus) ? " before " : ":"}
          <input aria-label="Reference position" value={draft ?? num(bp + 1)} inputMode="numeric"
            onFocus={e => e.target.select()} onChange={e => setDraft(e.target.value)}
            onKeyDown={e => { if (e.key === "Escape") { e.stopPropagation(); go(focus); } }} />
        </label>
      </form>
      <span className="eg-seq-summary" aria-live="polite">
        {index >= 0 ? (index + 1) + " of " + sites.length : !sites.length ? "No matching differences" : ""}
        {context?.changed && <strong>{lost ? "CpG loss" : "CpG gain"}</strong>}
      </span>
      <div className="eg-seq-actions">
        {end - start > 101 && <button type="button" className="eg-graph-button"
          title="Show 101 bp around this site in the main browser" onClick={() => {
            go(focus);
            jump({ contig, start: zoomStart, end: zoomStart + 101 });
          }}>Zoom here</button>}
        <button type="button" className="eg-graph-button"
          title="Export both coordinate systems and any loaded ONT values as TSV" onClick={() => {
            try {
              const scores = context && measurements?.left === context.left ? measurements.results : undefined;
              const text = exportSite(rows, view, focus, sourceHash, { ...scores, ...loaded });
              downloadBlob(new Blob([text], { type: "text/tab-separated-values" }), "pangenome-" + (bp + 1) + ".tsv");
            } catch {
              setMessage("Site export failed. Check your download settings.");
            }
          }}><ArrowDownTrayIcon width={14} />Export site</button>
      </div>
    </div>
    {message && <p role="alert">{message}</p>}
    <Locator {...view} focus={focus} changes={changes} cpg={cpg} select={go} />
    <div className="eg-seq-table" data-track-links={hprc || undefined}>
      <div className="eg-seq-head">
        <span>Path</span><span>Sequence facing {rows[0].lane.label}</span>
        <span>Native coordinate</span><span>Native DNA</span><span>CpG context</span>
        {hprc && <><span>ONT 5mC</span><span>Assembly</span></>}
      </div>
      {rows.map((row, i) => {
        const { lane } = row;
        const call = calls[i], pair = context?.pairs[i];
        const native = nativeBases(call), position = nativePosition(row, call);
        const pass = rows.slice(0, i + 1).filter(other => other.lane.label === lane.label).length;
        const unique = rows.filter(other => other.lane.label === lane.label).length === 1;
        const eligible = i > 0 && unique && lane.range && !lane.partial && lane.blocks.length === 1 &&
          lane.blocks[0].start === start && lane.blocks[0].end === end;
        const empty = call.kind === "deletion" ? "Deleted" : call.kind === "gap" ? "No insertion" : "Unmapped";
        return <div className="eg-seq-row" key={i}>
          <strong title={lane.label}><i style={{ background: "var(--pg-" + shade[lane.color] + ")" }} />
            {lane.label}{!unique && " · " + pass}</strong>
          <div className="eg-seq-letters" style={{ gridTemplateColumns: "repeat(" + columns.length + ",minmax(0,1fr))" }}
            onClick={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              const slot = Math.floor((e.clientX - rect.left) * columns.length / rect.width);
              if (columns[slot] !== undefined) go(columns[slot]);
            }}>
            {strip(row, columns, focus, pair === "CG" ? context?.left : undefined)}
          </div>
          <span className="eg-seq-position" title={position}>{position || empty}
            {position && <b>{call.reverse ? "−" : "+"}</b>}</span>
          <span className="eg-seq-dna" title={native.length > 40 ? num(native.length) + " bases" : native}>
            {native.length > 7 ? num(native.length) + " nt" : native || "—"}</span>
          <span className="eg-seq-context">{pair ? <>
            <b>{pair}</b>{i > 0 && (pair === "CG") !== lost && <em>{lost ? "loss" : "gain"}</em>}
          </> : "—"}</span>
          {hprc && <>
            <span className="eg-seq-ont">{eligible ? <NativeMethylation loaded={loaded[i]} row={row} left={context?.left} pair={pair}
              onResult={result => {
                if (context) setMeasurements(prev => ({ left: context.left,
                  results: { ...(prev?.left === context.left ? prev.results : {}), [i]: result } }));
              }} /> : "—"}</span>
            <span>{eligible && <NativeLocus lane={lane} />}</span>
          </>}
        </div>;
      })}
    </div>
    <div className="eg-seq-note">
      <span>Differences</span><span>CpG changes</span>
      {calls.some(c => c.kind === "replacement") ? "◆ Unequal replacement. Coordinates cover the whole allele."
        : isInsertion(focus) ? "+ Insertion before the selected base. A dot marks a gap."
        : context ? "Underlined CG marks a CpG." : "Click a letter or use the arrow keys on the ruler."}
      {hprc && context && " ONT values use the native C."}
    </div>
  </div>;
}
