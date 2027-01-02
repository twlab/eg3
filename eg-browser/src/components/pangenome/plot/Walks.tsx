import { lazy, Suspense, useState, type CSSProperties } from "react";
import { downloadBlob } from "@/lib/figureDownload";
import type { GraphReader } from "../gbz/client";
import { displayRegion, type Locus } from "../comparison";
import { countWalks, walkSelection, walkTable, type WalkFields, type WalkResult } from "./walkData";
import WalkHeatmap from "./WalkHeatmap";
import type { SubgraphJson } from "../gbz/subgraph";
import "./Walks.css";

const InsertionBoundaries = lazy(() => import("./InsertionBoundaries"));

interface Props {
  reader: GraphReader;
  sourceHash?: string;
  locus: Locus;
  lanes: string[];
  fields: WalkFields;
  change: (fields: WalkFields) => void;
}

function Results({ result, lanes }: { result: WalkResult; lanes: string[] }) {
  const { locus, total, groups, handles, columns, support } = result;
  const [chosen, choose] = useState<string>();
  const reference = groups.find(g => g.reference)!;
  const selected = lanes.map(l => groups.find(g => g.labels.includes(l)));
  const shared = selected[0]?.steps.find(h => !reference.steps.includes(h) && selected.every(g => g?.steps.includes(h)));
  const node = chosen ?? shared ?? handles.find(h => !reference.steps.includes(h)) ?? handles[0];
  const dna = result.sequenceByNode.get(node)!;
  const featured = [reference, ...selected];
  const ordered = [...new Set([...featured.filter(g => !!g), ...groups])];
  const count = support.get(node)!;
  const gap = locus.start === locus.end;
  const minCell = columns ? Math.max(...columns.map(id => {
    const n = result.sequenceByNode.get(id)!.length;
    return n < 100 ? 20 : 7 * String(n).length + 6;
  })) : 20;
  const inserted = total - reference.labels.length;
  return <>
    <div className="eg-walk-summary">
      <strong>{result.count} walks</strong>
      <span>{total} spanning haplotypes</span><span>{result.samples} samples</span>
      {gap && <span>{inserted} with insertion</span>}
      {selected.length === 2 && selected[0] && selected[0] === selected[1] &&
        <b className="eg-walk-match">{selected[0].labels.length} match the walk shared by both selected paths</b>}
      <span title="Intervals expand to the edges of the overlapping reference nodes">
        {gap ? locus.contig + " after " + locus.start.toLocaleString("en-US") : displayRegion(locus)} · flanks {result.left} / {result.right}</span>
    </div>
    <div className="eg-walk-node">
      <label>Node <select aria-label="Graph node" value={node} onChange={e => choose(e.target.value)}>
        {(columns ?? handles).map(id => <option key={id}>{id}</option>)}
      </select></label>
      <b>{dna.length > 8 ? dna.length + " bp" : dna}</b>
      <strong>{count} / {total}</strong>
      <span>haplotypes ({(100 * count / total).toFixed(1)}%)</span>
      {!reference.steps.includes(node) && <span>Absent from reference walk</span>}
    </div>
    <div className="eg-walk-scroll" tabIndex={0} aria-label="Walk support" role="region">
      <div className="eg-walk-grid" style={{ "--steps": columns?.length ?? 1, "--walk-cell": minCell + "px" } as CSSProperties}>
        <div className="eg-walk-row eg-walk-header">
          <span>Example</span><span>Haplotypes</span>
          <span>{columns ? "Graph nodes · select a column" : "Sequence · graph too large or cyclic for a shared axis"}</span>
          <span>Length</span>
        </div>
        {ordered.map((g, i) => {
          const labels = lanes.filter(l => g.labels.includes(l));
          if (g.reference) labels.unshift("GRCh38#0");
          const members = new Set(g.steps);
          const color = featured.indexOf(g);
          return <div className="eg-walk-row" key={i} data-lane={color}>
            <strong title={(g.reference ? ["GRCh38#0", ...g.labels] : g.labels).join(", ")}>{labels.join(", ") || "—"}</strong>
            <span className="eg-walk-support"><span><i style={{ width: 100 * g.labels.length / total + "%" }} /></span>
              {g.labels.length}</span>
            {columns ? <div className="eg-walk-matrix" onClick={e => {
              const rect = e.currentTarget.getBoundingClientRect();
              const id = columns[Math.floor((e.clientX - rect.left) * columns.length / rect.width)];
              if (id) choose(id);
            }}>
              {columns.map(id => {
                const text = result.sequenceByNode.get(id)!;
                return <span key={id} data-active={node === id || undefined} data-present={members.has(id) || undefined}
                  title={id + " · " + text.slice(0, 60) + " · " + support.get(id) + " haplotypes"}>
                  {members.has(id) ? text.length > 2 ? text.length : text : ""}
                </span>;
              })}
            </div> : <code data-hit={members.has(node)} title={g.steps.join(" ")}>{g.sequence || "Direct edge"}</code>}
            <span>{g.sequence.length} bp</span>
          </div>;
        })}
      </div>
    </div>
    <div className="eg-walk-note">
      {columns && "Numbers in cells give node lengths in bp. "}
      Only unambiguous spanning sample paths count. {result.excluded} observed haplotypes excluded.
      {" "}Population frequencies may differ from these graph counts.
    </div>
  </>;
}

export default function Walks({ locus, reader, lanes, sourceHash, fields, change }: Props) {
  const [display, show] = useState<"support" | "heatmap" | "boundaries">("support");
  const { gap, from, to } = fields;
  const [count, setCount] = useState<{ result: WalkResult; graph?: SubgraphJson }>();
  const result = count?.result;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    if (busy) return;
    const request = walkSelection(fields, locus);
    if (!request) {
      setError("Select up to 3,200 bp inside " + displayRegion(locus) + ".");
      return;
    }
    setError("");
    show("support");
    setBusy(true);
    setCount(undefined);
    try {
      // An insertion has no reference width. Read one base on each side
      // so the empty interior can be located between adjacent node ends.
      const range = { contig: locus.contig, start: request.start - Number(gap), end: request.end + Number(gap) };
      const graph = await reader.query({ sample: "GRCh38", haplotype: 0, ...range, context: 32, walkOn: true });
      setCount({ result: countWalks(graph, { contig: locus.contig, ...request }), graph: gap ? graph : undefined });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not read the graph.");
    } finally { setBusy(false); }
  }
  return <section className="eg-pg-plot eg-walks" aria-label="Cohort walks">
    <form onSubmit={e => { e.preventDefault(); void load(); }} onChange={() => { setError(""); setCount(undefined); }}>
      <label><input type="checkbox" checked={gap} disabled={busy}
        onChange={e => change({ ...fields, gap: e.target.checked })} /> Insertion after</label>
      <b>{locus.contig}</b>
      <input aria-label={gap ? "Base before insertion" : "First reference base"} inputMode="numeric" disabled={busy} value={from}
        onChange={e => change({ ...fields, from: e.target.value.replace(/,/g, "") })} />{!gap && <>–
      <input aria-label="Last reference base" inputMode="numeric" disabled={busy} value={to}
        onChange={e => change({ ...fields, to: e.target.value.replace(/,/g, "") })} /></>}
      <button type="submit" className="eg-graph-button primary" disabled={busy}>Count walks</button>
      {result && <button type="button" className="eg-graph-button" onClick={() => {
        try {
          downloadBlob(new Blob([walkTable(result)], { type: "text/tab-separated-values" }),
            "walks-" + locus.contig + "-" + (gap ? "after-" + from : from) + ".tsv");
        } catch { setError("Could not export walks. Check your download settings."); }
      }}>Export walks</button>}
      {result && <div className="eg-graph-group" role="group" aria-label="Walk display">
        <button type="button" aria-pressed={display === "support"} onClick={() => show("support")}>Walk support</button>
        <button type="button" aria-pressed={display === "heatmap"} onClick={() => show("heatmap")}>Methylation</button>
        {count?.graph && <button type="button" aria-pressed={display === "boundaries"}
          onClick={() => show("boundaries")} title="Check which CpGs stay inside the insertion">Boundaries</button>}
      </div>}
    </form>
    {error && <p role="alert">{error}</p>}
    {busy ? <p role="status">Reading haplotypes…</p> : result ? <>
      {display === "support" && <Results result={result} lanes={lanes} />}
      <WalkHeatmap result={result} lanes={lanes} active={display === "heatmap"} sourceHash={sourceHash} />
      {display === "boundaries" && count?.graph && <Suspense fallback={<p role="status">Opening boundaries…</p>}>
        <InsertionBoundaries result={result} graph={count.graph} reader={reader} lanes={lanes} sourceHash={sourceHash} />
      </Suspense>}
    </>
      : gap ? <p>Choose <b>Count walks</b> to compare haplotypes that span this site.
        Then choose <b>Boundaries</b> to explore CpGs at its edges.</p>
      : <p>Compare all HPRC haplotypes across up to 3,200 bp in this window.
        The count uses whole graph nodes between two flanks. Selected haplotypes appear first.</p>}
  </section>;
}
