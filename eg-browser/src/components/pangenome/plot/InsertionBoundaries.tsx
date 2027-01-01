import { useEffect, useState } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import { downloadBlob } from "@/lib/figureDownload";
import type { GraphReader } from "../gbz/client";
import type { SubgraphJson } from "../gbz/subgraph";
import type { WalkResult } from "./walkData";
import { summarizeCut } from "./insertionCuts";
import { insertionTable, measureInsertion, readInsertionCuts, type InsertionProfile } from "./insertionProfile";
import "./InsertionBoundaries.css";

interface Props {
  result: WalkResult;
  graph: SubgraphJson;
  reader: GraphReader;
  sourceHash?: string;
  lanes: string[];
}

const num = (v: number) => v.toLocaleString("en-US");
const signed = (v: number) => (v > 0 ? "+" : "") + v;
const percent = (v?: number) => v === undefined ? "—" : v.toFixed(2) + "%";

export default function InsertionBoundaries(props: Props) {
  const { result, lanes } = props;
  const [choice, choose] = useState("");
  const options = result.groups.flatMap((walk, i) => walk.labels
    .filter(label => walk.sequence.length && result.intervals.has(label))
    .map(label => ({ label, length: walk.sequence.length, walk: i + 1 })));
  const order = (label: string) => lanes.includes(label) ? lanes.indexOf(label) : lanes.length;
  options.sort((a, b) => order(a.label) - order(b.label) || a.label.localeCompare(b.label));
  if (!options.length) return <p role="status">No insertion path has a continuous donor interval here.</p>;
  const label = choice || options[0].label;
  return <section className="eg-boundaries" aria-label="Insertion boundaries">
    <div className="eg-boundary-row">
      <label>Insertion path <select value={label} onChange={event => choose(event.target.value)}>
        {options.map(o => <option key={o.label} value={o.label}>{o.label} · {num(o.length)} bp · W{o.walk}</option>)}
      </select></label>
      <span>After GRCh38 {result.locus.contig}:{num(result.locus.start)}</span>
      <span>Only paths carrying the insertion are listed.</span>
    </div>
    <Donor key={label} {...props} label={label} />
  </section>;
}

function Donor({ graph, reader, result, label, sourceHash }: Props & { label: string }) {
  const [profile, setProfile] = useState<InsertionProfile>();
  const [error, setError] = useState("");
  const [attempt, retry] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;
    async function load() {
      try {
        const cuts = await readInsertionCuts(reader, graph, result, label, signal);
        const data = await measureInsertion(cuts, result.intervals.get(label)!, label, siteCatalog, signal);
        if (!signal.aborted) setProfile(data);
      } catch (e) {
        if (!signal.aborted) setError(e instanceof Error ? e.message : "Could not read the donor sequence.");
      }
    }
    void load();
    return () => controller.abort();
  }, [reader, result, graph, label, attempt]);
  return <>
    {profile ? <Placement result={result} profile={profile} hash={sourceHash} />
      : !error && <p role="status">Checking the insertion and reading ONT methylation for {label}…</p>}
    {(error || profile?.status === "error") && <div role="alert" className="eg-boundary-row">
      {error || "Could not load the ONT track. Sequence and CpG membership are still available."}
      <button className="eg-graph-button" onClick={() => {
        setError(""); setProfile(undefined); retry(n => n + 1);
      }}>Retry</button>
    </div>}
  </>;
}

function Placement({ profile, result, hash }: { profile: InsertionProfile; result: WalkResult; hash?: string }) {
  const { range, cuts, values, status } = profile;
  const { lo, hi, sites } = cuts;
  const { start, end, contig } = range;
  const width = end - start;
  const [shift, move] = useState(0);
  const [failed, setFailed] = useState(false);
  const graph = summarizeCut(cuts, width, 0, values);
  const { mean, included, stable } = summarizeCut(cuts, width, shift, values);
  const inside = new Set(included);
  const fixed = new Set(stable);
  const entered = included.filter(c => c < 0 || c + 1 >= width).length;
  const left = graph.included.length - included.length + entered;
  const single = lo === hi;
  function download() {
    try {
      const file = new Blob([insertionTable(result, hash, profile, shift)], { type: "text/tab-separated-values" });
      downloadBlob(file, "boundaries-" + result.locus.contig + "-" + result.locus.start + "-" +
        profile.label.replace("#", "-") + ".tsv");
      setFailed(false);
    } catch { setFailed(true); }
  }
  return <>
    <div className="eg-boundary-row">
      <strong>{contig}:{num(start + shift + 1)}–{num(end + shift)}</strong>
      <span>{num(hi - lo + 1)} {single ? "placement" : "equivalent placements"}</span>
      <span>{fixed.size} stable · {sites.length - fixed.size} boundary-dependent</span>
      <button className="eg-graph-button eg-boundary-export" disabled={!sites.length} onClick={download}>Export boundary CpGs</button>
    </div>
    {failed && <div role="alert">Could not export CpGs. Check your download settings.</div>}
    {!!sites.length && <Sites profile={profile} shift={shift} inside={inside} fixed={fixed} />}
    {!single && <div className="eg-boundary-slider">
      <button className="eg-graph-button" title="Leftmost placement" onClick={() => move(lo)}>{signed(lo)}</button>
      <input type="range" min={lo} max={hi} step={1} value={shift} aria-label="Insertion shift in donor bases"
        aria-valuetext={signed(shift) + " bp"} onChange={e => move(e.target.valueAsNumber)} />
      <button className="eg-graph-button" title="Rightmost placement" onClick={() => move(hi)}>{signed(hi)}</button>
      <output>{signed(shift)} bp</output>
      <button className="eg-graph-button" disabled={!shift} onClick={() => move(0)}>Reset to graph</button>
    </div>}
    <div className="eg-boundary-row eg-boundary-summary" aria-live="polite">
      <strong>{included.length} CpGs inside</strong>
      <span>{shift ? entered + " entered · " + left + " left" : "Graph placement"}</span>
      <span>Mean 5mC <strong>{percent(mean)}</strong></span>
      {mean !== undefined && graph.mean !== undefined && shift !== 0 &&
        <span>Graph {percent(graph.mean)} · {mean > graph.mean ? "+" : ""}{(mean - graph.mean).toFixed(2)} pp</span>}
    </div>
    {status === "empty" && <div>No complete CpG falls inside any placement.</div>}
    {status === "unavailable" && <div>No verified ONT track for this interval. Showing sequence membership only.</div>}
    {status === "ok" && values.size < sites.length && <div role="status">
      {values.size} of {sites.length} possible CpGs measured. Means require every site, including those outside the current placement.
    </div>}
    <div className="eg-boundary-help">{single ? "Only the graph boundary preserves the remaining DNA."
      : "Use the slider to move the insertion along the donor path. Removing it at any of these positions leaves identical DNA."}
      {" "}A stable CpG keeps both bases inside at every placement.</div>
  </>;
}

interface SiteProps {
  profile: InsertionProfile;
  shift: number;
  inside: Set<number>;
  fixed: Set<number>;
}

function Sites({ profile, shift, inside, fixed }: SiteProps) {
  const { cuts: { sites, lo, hi }, values, range: { start, end } } = profile;
  const [hover, point] = useState<number>();
  const [page, setPage] = useState(0);
  const pageSize = 40;
  const width = end - start;
  const missing = values.size < sites.length;
  const height = values.size ? 112 : 0;
  const plotHeight = height + (missing ? 24 : 0);
  const x = (offset: number) => (offset - lo) / (width + hi - lo) * 100 + "%";
  const describe = (c: number) => num(start + c + 1) + " · " +
    (values.has(c) ? percent(values.get(c)) : "No measurement") + (fixed.has(c) ? " · Stable" : " · Boundary-dependent") +
    (inside.has(c) ? " · Inside" : " · Outside");
  return <>
    {sites.length <= 512 && <>
      <div className="eg-boundary-row eg-boundary-key">
        <strong>{values.size ? "ONT 5mC" : "CpG sites"}</strong>
        <span><i /> Stable</span><span><i className="variable" /> Boundary-dependent</span><span><i className="outside" /> Outside</span>
        {missing && <span>NA = no measurement</span>}
        {lo !== hi && <span><i className="graph-edge" /> Graph boundary</span>}
        {hover !== undefined && <strong className="eg-boundary-readout">{describe(hover)}</strong>}
      </div>
      <div className="eg-boundary-chart">
        <div>
          {!!values.size && <div className="eg-boundary-scale"><span>100%</span><span>50%</span><span>0%</span></div>}
          {missing && <div className="eg-boundary-na">NA</div>}
        </div>
        <svg width="100%" height={plotHeight} aria-label="CpGs by native position and ONT methylation" role="img"
          onMouseLeave={() => point(undefined)}>
          {!!values.size && [8, 56, 104].map(y => <line key={y} x1="0" x2="100%" y1={y} y2={y} stroke="var(--panel-line)" />)}
          {missing && <rect y={height} width="100%" height={24} fill="var(--panel-header)" />}
          <rect x={x(shift)} width={width / (width + hi - lo) * 100 + "%"} y={2}
            height={plotHeight - 4} fill="var(--pg-teal)" opacity={0.08} />
          {[shift, shift + width].map(c => <line key={c} x1={x(c)} x2={x(c)} y1={2}
            y2={plotHeight - 2} stroke="var(--pg-teal)" />)}
          {lo !== hi && [0, width].map(c => <line key={c} x1={x(c)} x2={x(c)} y1={2} y2={plotHeight - 2}
            strokeDasharray="4 3" stroke="var(--panel-muted)" />)}
          {sites.map(c => {
            const v = values.get(c);
            const pos = x(c + 0.5);
            const y = v === undefined ? height + 12 : 104 - v * 0.96;
            const color = fixed.has(c) ? "var(--pg-teal)" : "var(--pg-deletion)";
            return <g key={c} onMouseEnter={() => point(c)} onMouseLeave={() => point(undefined)} stroke={color}
              fill={inside.has(c) ? color : "var(--panel-bg)"} strokeWidth={1.6}>
              <title>{describe(c)}</title>
              {v !== undefined && <line x1={pos} x2={pos} y1={104} y2={y} opacity={0.3} />}
              {fixed.has(c) ? <circle cx={pos} cy={y} r={4} /> :
                <rect x={pos} y={y - 3.5} width={7} height={7} transform="translate(-3.5 0)" />}
            </g>;
          })}
        </svg>
        <div className="eg-boundary-axis">
          <span>{num(start + lo + 1)}</span><span>Donor position (bp)</span><span>{num(end + hi)}</span>
        </div>
      </div>
    </>}
    <details className="eg-boundary-list" open={sites.length > 512 || undefined}>
      <summary>Inspect {num(sites.length)} CpG positions</summary>
      {sites.length > pageSize && <div className="eg-boundary-row">
        <button className="eg-graph-button" disabled={!page} onClick={() => setPage(page - 1)}>Previous</button>
        Page {page + 1} of {Math.ceil(sites.length / pageSize)}
        <button className="eg-graph-button" disabled={(page + 1) * pageSize >= sites.length}
          onClick={() => setPage(page + 1)}>Next</button>
      </div>}
      <table><thead><tr><th>Native C</th><th>5mC</th><th>Membership</th><th>Graph</th><th>Selected</th><th>Change</th></tr></thead>
        <tbody>{sites.slice(page * pageSize, (page + 1) * pageSize).map(c => {
          const original = c >= 0 && c + 1 < width;
          const selected = inside.has(c);
          return <tr key={c} data-changed={original !== selected}>
          <td>{num(start + c + 1)}</td><td>{percent(values.get(c))}</td>
          <td>{fixed.has(c) ? "Stable" : "Boundary-dependent"}</td>
          <td>{original ? "Inside" : "Outside"}</td><td>{selected ? "Inside" : "Outside"}</td>
          <td>{original === selected ? "—" : selected ? "Entered" : "Left"}</td>
        </tr>;
        })}</tbody>
      </table>
    </details>
  </>;
}
