import { useEffect, useMemo, useState } from "react";
import { density, densityScale, nearbyBins, overviewBin, overviewWindow, type ChromosomeSummary, type OverviewData, type Metric } from "./overview";
import type { DensityView } from "./sharedView";
import { displayRegion, type Locus } from "./comparison";
import "./GraphOverview.css";

interface Props {
  density: DensityView;
  onDensity: (view: DensityView) => void;
  sourceHash?: string;
  lengths: Map<string, number>;
  locus?: Locus;
  jump: (locus: Locus) => void;
}

const n = (x: number) => x.toLocaleString("en-US", { maximumFractionDigits: 1 });
const palette = ["#e2edf6", "#beddef", "#85c3df", "#49a6cf", "#2081b4", "#125990", "#103869"];
type Selection = { chr: ChromosomeSummary; bin: number };
const unit = (metric: Metric) => metric === "branches" ? "branch points" : "node ends";
const rate = (v: number | null, metric: Metric) => v === null ? "No A/C/G/T bases" : n(v) + " " + unit(metric) + " / kb";
function describe({ chr, bin }: Selection, size: number, metric: Metric) {
  return displayRegion(overviewWindow(chr, size, bin, size)) + " · " + rate(density(chr, metric, bin, bin + 1), metric)
    + " · " + n(chr.called[bin]) + " called bp";
}

// One SVG path per color. Pool bins before drawing a whole-genome strip.
// An empty bin has a separate gray color and never contributes a zero.
function Strip({ chr, size, metric, max, bin, bars, point, choose }: {
  chr: ChromosomeSummary; size: number; metric: Metric; max: number; bin?: number; bars?: boolean;
  point: (s?: Selection) => void; choose: (s: Selection) => void;
}) {
  const total = chr.called.length;
  const extent = chr.length / size;
  const marker = bin === undefined ? undefined : (bin + Math.min(bin + 1, extent)) / 2;
  const paths = useMemo(() => {
    const step = bars ? 1 : Math.ceil(total / 300);
    const fills: string[] = Array(palette.length + 1).fill("");
    for (let i = 0; i < total; i += step) {
      const end = Math.min(total, i + step);
      const v = density(chr, metric, i, end);
      const fraction = Math.min(1, (v ?? 0) / max);
      const category = v === null ? palette.length : Math.round(fraction * (palette.length - 1));
      const top = !bars || v === null ? 0 : 99 - 99 * fraction;
      fills[category] += "M" + i + " " + top.toFixed(1) + "H" + Math.min(end, extent) + "V100H" + i + "Z";
    }
    return fills;
  }, [bars, chr, total, extent, metric, max]);
  function at(event: React.MouseEvent<SVGSVGElement>) {
    const rect = event.currentTarget.getBoundingClientRect();
    return { chr, bin: overviewBin(chr.length, size, (event.clientX - rect.left) / rect.width) };
  }
  return <svg aria-hidden viewBox={"0 0 " + extent + " 100"} preserveAspectRatio="none" shapeRendering="crispEdges"
    onMouseMove={e => point(at(e))} onMouseLeave={() => point()} onClick={e => choose(at(e))}>
    {paths.map((d, i) => d && <path d={d} key={i} fill={palette[i] ?? "var(--map-empty)"} />)}
    {marker !== undefined && <line x1={marker} x2={marker} y1={0} y2={100} stroke="#e66a19"
      strokeWidth={3} vectorEffect="non-scaling-stroke" />}
  </svg>;
}

function Atlas({ data, locus, jump, lengths, density: settings, onDensity }: Props & { data: OverviewData }) {
  const { chromosomes, binSize: size } = data;
  const { metric, pin } = settings;
  const pinnedChr = pin && chromosomes.find(c => c.name === pin.contig);
  const pinned = pin && pinnedChr && pin.bin < pinnedChr.called.length ? { chr: pinnedChr, bin: pin.bin } : null;
  const [hover, point] = useState<Selection>();
  const max = useMemo(() => densityScale(data, metric), [data, metric]);
  const current = chromosomes.find(c => c.name === locus?.contig);
  const around = current && locus ? { chr: current, bin: Math.floor((locus.start + locus.end - 1) / (2 * size)) } : undefined;
  const selected = pin === undefined && locus && locus.end - locus.start > 150000 ? around : pinned;
  const footer = hover || selected;
  const longest = Math.max(...chromosomes.map(c => c.length));
  const choose = (s: Selection | null) => {
    onDensity({ metric, pin: s && { contig: s.chr.name, bin: s.bin } });
    point(undefined);
  };
  const plot = { size, metric, max, point, choose };
  const chr = selected?.chr;
  const bin = selected?.bin ?? 0;
  const active = chr && overviewWindow(chr, size, bin, size);
  return <section className="eg-atlas" aria-label="Graph overview">
    <div className="eg-atlas-head">
      <button className="eg-graph-button" type="button" onClick={() => choose(null)} aria-pressed={!chr}>Genome</button>
      <select aria-label="Overview chromosome" value={chr?.name ?? ""} onChange={e => {
        const c = chromosomes.find(c => c.name === e.target.value);
        choose(c ? { chr: c, bin: around?.chr === c ? around.bin : overviewBin(c.length, size, .5) } : null);
      }}>
        <option value="">All chromosomes</option>
        {chromosomes.map(c => <option key={c.name}>{c.name}</option>)}
      </select>
      <select aria-label="Graph density metric" value={metric} onChange={e => onDensity({ metric: e.target.value as Metric, pin })}>
        <option value="branches">Branch points / kb</option><option value="nodes">Node ends / kb</option>
      </select>
      <span className="eg-atlas-scale">0 <span>{palette.map(color => <i key={color} style={{ background: color }} />)}</span>
        ≥{n(max)} <i /> All N</span>
    </div>
    {!chr ? <div className="eg-chromosomes">
      {chromosomes.map(c => <div className="eg-chromosome" key={c.name}>
        <button type="button" aria-label={"Explore " + c.name} onClick={() =>
          choose({ chr: c, bin: around?.chr === c ? around.bin : overviewBin(c.length, size, .5) })}>{c.name}</button>
        <div style={{ width: Math.max(2, c.length * 100 / longest) + "%" }}>
          <Strip {...plot} chr={c} bin={around?.chr === c ? around.bin : undefined} />
        </div>
      </div>)}
    </div> : active && <div className="eg-atlas-detail">
      <div><b>{chr.name}</b> · {chr.length > 1e6 ? n(chr.length / 1e6) + " Mb" : n(chr.length / 1000) + " kb"} · {n(size / 1e3)} kb bins</div>
      <Strip {...plot} chr={chr} bin={bin} bars />
      <div className="eg-atlas-axis">{Array.from({ length: 5 }, (_, i) =>
        <span key={i}>{chr.length > 1e6 ? n(chr.length * i / 4e6) + " Mb" : n(chr.length * i / 4000) + " kb"}</span>)}</div>
      <input aria-label="Chromosome bin" type="range" min={0} max={chr.called.length - 1} value={bin}
        aria-valuetext={describe({ chr, bin }, size, metric)}
        onChange={e => choose({ chr, bin: Number(e.target.value) })} />
      <div className="eg-atlas-actions">
        <b>{displayRegion(active)}</b>
        {lengths.get(chr.name) === chr.length && chr.called[bin] > 0
          ? <><button type="button" className="eg-graph-button primary" onClick={() => jump(active)}>Open bin</button>
            {active.end - active.start > 10000 && <button type="button" className="eg-graph-button"
              onClick={() => jump(overviewWindow(chr, size, bin, 10000))}>Open middle 10 kb</button>}</>
          : <span>{chr.called[bin] ? "No matching chromosome in this assembly." : "Choose a bin with called bases."}</span>}
      </div>
    </div>}
    <div className="eg-atlas-tip" aria-live="polite">{footer ? describe(footer, size, metric)
      : "Click a chromosome to explore it. Orange marks the current region."}</div>
    <div className="eg-atlas-note">{metric === "branches"
      ? "GRCh38 steps with at least two distinct successors" : "GRCh38 node ends, including graph segmentation"}
      {" per 1,000 A/C/G/T bases · 100 kb bins · genome view pools bins · scale capped at p99"}</div>
  </section>;
}

function useOverview(sourceHash?: string) {
  const [data, setData] = useState<OverviewData | null>();
  useEffect(() => {
    let active = true;
    import("./example/hprc-overview.json").then(result => {
      if (active) setData(result.default);
    }, () => { if (active) setData(null); });
    return () => { active = false; };
  }, []);
  if (data && (data.version !== 1 || data.reference !== "GRCh38#0" || data.sourceHash !== sourceHash)) return null;
  return data;
}

export function NearbyDensity({ sourceHash, locus, length }: { sourceHash?: string; locus: Locus; length: number }) {
  const data = useOverview(sourceHash);
  if (data === undefined) return <p role="status">Opening graph overview…</p>;
  const bins = data && nearbyBins(data, locus, length);
  if (!data || !bins?.length) return <p role="status">No matching graph summary for this interval.</p>;
  const max = Math.max(1, ...bins.map(b => b.rate ?? 0));
  return <figure className="eg-nearby" aria-label="Graph density near this interval">
    <figcaption>
      <strong>GRCh38 branch points per 1,000 A/C/G/T bases</strong>
      <span>{n(data.binSize / 1000)} kb bins · Underlined bins overlap the view</span>
    </figcaption>
    <ol>{bins.map(bin => {
      const detail = displayRegion(bin.window) + " · " + n(bin.branches) + " branch points · " + n(bin.called) + " called bp";
      return <li key={bin.window.start} data-overlap={bin.overlaps} title={detail}
        aria-label={detail + " · " + rate(bin.rate, "branches") + (bin.overlaps ? " · overlaps view" : "")}>
        {bin.rate === null ? "N/A" : n(bin.rate)}
        <span style={{ height: 60 * (bin.rate ?? 0) / max }} />
      </li>;
    })}</ol>
    <div className="eg-atlas-axis">
      <span>{locus.contig} · {n(bins[0].window.start + 1)}</span>
      <span>{n(bins[bins.length - 1].window.end)}</span>
    </div>
    <p>Each rate covers a whole reference bin and uses branches from the entire graph. N/A means no called bases.</p>
  </figure>;
}

export default function GraphOverview(props: Props) {
  const data = useOverview(props.sourceHash);
  if (data === undefined) return <p role="status">Opening graph overview…</p>;
  if (!data) return <p role="alert">No matching graph overview. Choose Go to MICB for a local comparison.</p>;
  return <Atlas data={data} {...props} />;
}
