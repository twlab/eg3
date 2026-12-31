import { memo, useEffect, useMemo, useRef, useState, type CSSProperties } from "react";
import { siteCatalog } from "@/lib/genomeCatalog";
import { downloadBlob } from "@/lib/figureDownload";
import type { WalkResult } from "./walkData";
import { cell, matrixTable, pendingRows, readRows, walkMatrix, type MatrixGroup, type MatrixRow,
  type Measurement, type Measurements } from "./walkMatrix";
import "./WalkHeatmap.css";

interface Props {
  result: WalkResult;
  sourceHash?: string;
  lanes: string[];
  active: boolean;
}

const labels = {
  absent: "No graph CpG", unloaded: "Not loaded", unavailable: "Unavailable",
  missing: "No call", error: "Read failed", measured: "Measured",
};
const batch = 12;
const pathCount = (n: number) => n + (n === 1 ? " path" : " paths");
const color = (v: number) => `hsl(${178 + v * .42} 65% ${88 - v * .58}%)`;
const num = (n: number) => n.toLocaleString("en-US");
type Focus = { label: string; index: number };

const Profile = memo(function Profile({ row, group, columns, measurement, selected, index, inspect }: {
  row: MatrixRow; group: MatrixGroup; columns: string[]; measurement?: Measurement; selected: boolean;
  index?: number; inspect: (focus: Focus) => void;
}) {
  const slots = columns.map(k => cell(row, group.offsets.get(k), measurement));
  const measured = slots.filter(slot => slot.status === "measured").length;
  const status = !group.offsets.size ? "No CpG" : !row.candidate ? labels.unavailable
    : !measurement ? "—" : measurement.status === "ok" ? measured + " / " + group.offsets.size : labels[measurement.status];
  const pointer = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    move(Math.floor((e.clientX - rect.left) * columns.length / rect.width));
  };
  const move = (i: number) => {
    const next = Math.max(0, Math.min(i, columns.length - 1));
    if (index !== next) inspect({ label: row.label, index: next });
  };
  return <div className="eg-wm-row" data-profile={row.label}>
    <div className="eg-wm-name" data-selected={selected || undefined}>
      <strong>{row.label}</strong><span>{status}</span>
    </div>
    <div className="eg-wm-sites" role="slider" tabIndex={0} aria-label={row.label + " CpG"}
      aria-valuemin={1} aria-valuemax={columns.length} aria-valuenow={(index ?? 0) + 1}
      aria-valuetext={slots[index ?? 0].value === undefined ? labels[slots[index ?? 0].status] : slots[index ?? 0].value + "%"}
      onPointerMove={pointer} onClick={pointer}
      onFocus={() => move(index ?? 0)}
      onKeyDown={e => {
        const i = index ?? 0;
        let next;
        if (e.key === "ArrowLeft" || e.key === "ArrowDown") next = i - 1;
        else if (e.key === "ArrowRight" || e.key === "ArrowUp") next = i + 1;
        else if (e.key === "Home") next = 0;
        else if (e.key === "End") next = columns.length - 1;
        else return;
        next = Math.min(columns.length - 1, Math.max(0, next));
        move(next);
        const target = e.currentTarget.children[next];
        const container = target.closest(".eg-wm-grid");
        if (container) {
          const left = e.currentTarget.getBoundingClientRect().left + container.scrollLeft;
          const rect = target.getBoundingClientRect();
          if (rect.left < left) container.scrollLeft -= left - rect.left;
          else if (rect.right > container.getBoundingClientRect().right) {
            container.scrollLeft += rect.right - container.getBoundingClientRect().right;
          }
        }
        e.preventDefault();
      }}>
      {slots.map(({ status, value }, i) => <i key={i} data-state={status} data-active={index === i || undefined}
        style={value === undefined ? undefined : { background: color(value) }} />)}
    </div>
  </div>;
});

function details(group: MatrixGroup, row: MatrixRow, key: string, ref: number | undefined, data?: Measurement) {
  const offset = group.offsets.get(key);
  const { c, status, value } = cell(row, offset, data);
  return <>
    <strong>{row.label}</strong>
    <b>{value === undefined ? labels[status] : value.toFixed(2) + "%"}</b>
    {c !== undefined && <span>{row.range?.contig}:{num(c + 1)} ({row.range?.reverse ? "−" : "+"})</span>}
    {offset !== undefined && <span>{group.id} C{num(offset + 1)}</span>}
    <span>{ref === undefined ? "Off reference walk" : "GRCh38 C " + num(ref + 1)}</span>
    <span>Nodes {key}</span>
  </>;
}

export default function WalkHeatmap({ result, sourceHash, lanes, active }: Props) {
  const matrix = useMemo(() => walkMatrix(result, siteCatalog), [result]);
  const [walk, setWalk] = useState("");
  const [filter, setFilter] = useState("");
  const [focus, inspect] = useState<Focus>();
  const [data, setData] = useState<Measurements>(new Map());
  const [progress, setProgress] = useState("");
  const [error, setError] = useState(false);
  const job = useRef<AbortController | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const display = useMemo(() => {
    const selected = new Set(lanes);
    const groups = (matrix.groups ?? []).filter(g => !walk || g.id === walk).map(g => ({
      ...g, rows: g.rows.filter(r => r.label.includes(filter.trim().toUpperCase()))
        .sort((a, b) => Number(selected.has(b.label)) - Number(selected.has(a.label)) || a.label.localeCompare(b.label)),
    })).filter(g => g.rows.length);
    const priority = (g: MatrixGroup) => {
      const i = lanes.findIndex(l => g.rows.some(r => l === r.label));
      return i < 0 ? lanes.length : i;
    };
    return groups.sort((a, b) => priority(a) - priority(b));
  }, [matrix, lanes, walk, filter]);

  useEffect(() => {
    if (!active) setProgress("");
    return () => {
      job.current?.abort();
      job.current = null;
    };
  }, [active]);
  useEffect(() => { grid.current?.scrollTo(0, 0); }, [display]);
  if (!active) return null;
  if (!matrix.columns) return <p role="status">{matrix.error} Try a shorter interval to compare methylation.</p>;
  const { columns, reference } = matrix;
  if (!columns.length) return <p role="status">No CpGs inside these walks. Try Examples → MICB insertion.</p>;
  const rows = display.flatMap(g => g.rows);
  const pending = pendingRows(display, lanes, data);
  const failed = rows.filter(r => data.get(r.label)?.status === "error");
  const loaded = rows.filter(r => data.get(r.label)?.status === "ok").length;
  const eligible = rows.filter(r => r.candidate).length;
  const group = display.find(g => g.rows.some(r => r.label === focus?.label));
  const row = group?.rows.find(r => r.label === focus?.label);
  const key = focus && columns[focus.index];
  const ref = key ? reference.get(key) : undefined;
  const hasCatalog = !!siteCatalog?.hprc?.length;
  async function load(list: MatrixRow[]) {
    if (!siteCatalog || job.current || !list.length) return;
    const controller = new AbortController();
    job.current = controller;
    let done = 0;
    setProgress("0 / " + list.length);
    try {
      await readRows(list, siteCatalog, controller.signal, (label, profile) => {
        setData(old => new Map(old).set(label, profile));
        setProgress(++done + " / " + list.length);
      });
    } finally {
      if (job.current === controller) {
        job.current = null;
        setProgress("");
      }
    }
  }
  return <div className="eg-wm">
    <div className="eg-wm-controls">
      <select aria-label="Filter by walk" value={walk} disabled={!!progress} onChange={e => setWalk(e.target.value)}>
        <option value="">All walks ({matrix.groups.length})</option>
        {matrix.groups.map(g => <option key={g.id} value={g.id}>
          {g.id} · {pathCount(g.rows.length)} · {g.length} bp{g.reference ? " · GRCh38" : ""}
        </option>)}
      </select>
      <input aria-label="Filter haplotypes" type="search" placeholder="Sample or phase" value={filter}
        disabled={!!progress} onChange={e => setFilter(e.target.value)} />
      {progress ? <>
        <span role="status">Loading {progress}</span>
        <button className="eg-graph-button" onClick={() => {
          job.current?.abort(); job.current = null; setProgress("");
        }}>Stop</button>
      </> : <>
        {pending.length > 0 && <button className="eg-graph-button primary" onClick={() => void load(pending.slice(0, batch))}>
          Load {Math.min(batch, pending.length)} {pending.length > 1 ? "profiles" : "profile"}</button>}
        {pending.length > batch && <button className="eg-graph-button" onClick={() => {
          if (window.confirm("Read ONT files for " + pending.length + " more haplotypes from UCSC? This may take several minutes.")) {
            void load(pending);
          }
        }}>Load all ({pending.length})</button>}
        {!!failed.length && <button className="eg-graph-button" onClick={() => void load(failed)}>Retry ({failed.length})</button>}
      </>}
      <span>{pathCount(rows.length)} · {loaded} / {eligible} eligible profiles loaded</span>
      <button className="eg-graph-button" disabled={!!progress || !rows.length} title="Export every filtered path, including unloaded sites"
        onClick={() => {
          try {
            const table = matrixTable(result, sourceHash, display, columns, data);
            const { contig, start, end } = result.locus;
            downloadBlob(new Blob([table], { type: "text/tab-separated-values" }),
              "walk-CpGs-" + contig + "-" + (start === end ? "after-" + start : start + 1 + "-" + end) + ".tsv");
            setError(false);
          } catch { setError(true); }
        }}>Export matrix</button>
    </div>
    {error && <p role="alert">Could not export the matrix. Check your download settings.</p>}
    {!hasCatalog && <p role="status">The HPRC assembly catalog is unavailable. Only graph CpG positions are shown.</p>}
    <div className="eg-wm-key">
      <strong>ONT 5mC</strong><span>0% <i className="eg-wm-scale" /> 100%</span>
      {(["missing", "absent", "unloaded", "unavailable", "error"] as const).map(s =>
        <span key={s}><i data-state={s} />{labels[s]}</span>)}
      <span>{columns.length} graph CpGs · both bases matched</span>
    </div>
    {!!rows.length && <div className="eg-wm-readout" aria-live="polite">
      {row && group && key ? details(group, row, key, ref !== undefined ? ref + result.locus.start : undefined, data.get(row.label))
        : "Select a walk to see all its paths. Hover over a cell or use the arrow keys to inspect a CpG."}
    </div>}
    {!rows.length ? <p role="status">No matching haplotypes. Change the walk or sample filter.</p> :
      <div className="eg-wm-grid" ref={grid} role="region" aria-label="Haplotype methylation" tabIndex={0}
        style={{ "--sites": columns.length } as CSSProperties}>
        <div className="eg-wm-row eg-wm-heading">
          <div className="eg-wm-name">Haplotype <span>Calls / CpGs</span></div>
          <div className="eg-wm-sites">{columns.map((k, i) =>
            <span key={k} title={k}>{columns.length <= 24 || i === 0 || !((i + 1) % 5) ? i + 1 : ""}</span>)}</div>
        </div>
        {display.map(g => {
          const visible = !walk && !filter.trim()
            ? g.rows.filter((r, i) => i === 0 || lanes.includes(r.label) || data.has(r.label)) : g.rows;
          return <div className="eg-wm-group" key={g.id}>
            <button className="eg-wm-group-name" disabled={!!progress}
              title={walk ? "Return to all walks" : "Show all matching haplotypes on this walk"}
              onClick={() => setWalk(walk ? "" : g.id)}>
              <strong>{g.id}</strong> {g.reference && "GRCh38 · "}
              {g.length ? g.length + " bp" : "Direct edge"} · {g.offsets.size} CpGs · {pathCount(g.rows.length)}
              <span>{walk ? "All walks" : visible.length < g.rows.length ? "Show all " + g.rows.length : "Isolate"}</span>
            </button>
            {visible.map(r => <Profile key={r.label} row={r} group={g} columns={columns} measurement={data.get(r.label)}
              selected={lanes.includes(r.label)} index={focus?.label === r.label ? focus.index : undefined} inspect={inspect} />)}
          </div>;
        })}
      </div>}
  </div>;
}
