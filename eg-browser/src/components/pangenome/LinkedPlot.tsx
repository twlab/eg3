import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GraphReader } from "./gbz/client";
import { VisitLimitError } from "./gbz/visitLimit";
import type { HaplotypeSummary, PathBounds, PathFragment } from "./gbz/bounds";
import type { SubgraphJson } from "./gbz/subgraph";
import { checkCoverage, coveredWindow, displayRegion, narrowerWindow, pathKey, type Locus, type Mode } from "./comparison";
import { NearbyDensity } from "./GraphOverview";
import type { CustomSignal } from "./plot/customSignal";
import type { SignalLayer } from "./plot/signalData";
import type { CpGSelection } from "./plot/Epigenome";
import GraphPlot from "./plot/GraphPlot";

class PlotBoundary extends Component<{ children: ReactNode }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() {
    return this.state.failed
      ? <p role="alert">Unable to draw these paths. Try another interval or graph.</p>
      : this.props.children;
  }
}

interface QueryProps {
  reader: GraphReader;
  path: HaplotypeSummary;
  locus: Locus;
  lanes: string[];
  mode: Mode;
  onInspect: () => void;
  selection: CpGSelection;
  site?: number;
  setSite: (site: number) => void;
  overlay: boolean;
  layers: SignalLayer[];
  custom: CustomSignal[];
  onNative: () => void;
  hprc: boolean;
  sourceHash?: string;
  jump: (locus: Locus) => void;
}

function GraphQuery({ reader, path, locus, lanes, mode, length, ...display }: QueryProps & { fragment: PathFragment; length: number }) {
  const request = useMemo(() => ({
    sample: path.sample, haplotype: path.haplotype, contig: path.contig,
    start: locus.start, end: locus.end, haplotypes: lanes,
  }), [path, locus.start, locus.end, lanes]);
  const [reply, setReply] = useState<{ request: typeof request; result?: SubgraphJson; error?: string; limited?: boolean }>();
  // Collapse rapid navigation into the last visible interval. Skip stale
  // windows while the worker is still reading a previous query.
  const pending = useRef<Promise<void>>(Promise.resolve());
  useEffect(() => {
    let active = true;
    const timer = setTimeout(() => {
      pending.current = pending.current.then(async () => {
        if (!active) return;
        try {
          const result = await reader.query(request);
          if (active) setReply({ request, result });
        } catch (e) {
          if (active) setReply({ request, error: String(e instanceof Error ? e.message : e), limited: e instanceof VisitLimitError });
        }
      });
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [request, reader]);
  if (reply?.request !== request) return <p role="status">Reading graph…</p>;
  if (reply.limited) {
    const target = narrowerWindow(locus);
    const width = target && target.end - target.start;
    return <section className="eg-graph-limit" aria-label="Graph detail unavailable">
      <div className="eg-graph-message">
        <span role="status">This interval exceeds the graph visit limit. {target
          ? "Zoom in to compare haplotypes." : "Choose another interval."}</span>
        {target && width && <button type="button" className="eg-graph-button primary"
          title={"Move the browser to " + displayRegion(target)} onClick={() => display.jump(target)}>
          Zoom to middle {width % 1000 ? width + " bp" : width / 1000 + " kb"}
        </button>}
      </div>
      {display.hprc && pathKey(path) === "GRCh38#0" &&
        <NearbyDensity sourceHash={display.sourceHash} locus={locus} length={length} />}
    </section>;
  }
  if (!reply.result) return <p role="alert">{reply.error}</p>;
  return <PlotBoundary key={JSON.stringify(request)}>
    <GraphPlot {...display} graph={reply.result} start={locus.start} end={locus.end} mode={mode}
      reference={pathKey(path) + "#" + path.contig} haplotypes={lanes} />
  </PlotBoundary>;
}

export default function LinkedPlot({ reader, path, length, locus, jump, lanes, mode, ...display }: QueryProps & {
  length: number;
}) {
  const [result, setResult] = useState<{ path: HaplotypeSummary; bounds?: PathBounds | null; error?: string }>();
  useEffect(() => {
    let active = true;
    reader.bounds(path).then(bounds => {
      if (active) setResult({ path, bounds });
    }, e => {
      if (active) setResult({ path, error: String(e instanceof Error ? e.message : e) });
    });
    return () => { active = false; };
  }, [reader, path]);
  if (result?.path !== path) return <p role="status">Checking path coverage…</p>;
  const bounds = result.bounds;
  if (!bounds?.fragments.length) return <p role="alert">{result.error || "This path has no indexed fragments."}</p>;
  const issue = checkCoverage(locus, bounds, length);
  if (issue) {
    const target = coveredWindow(bounds, locus);
    return <div className="eg-graph-message" role="status">
      <span>{issue}</span>
      {bounds.start >= 0 && bounds.end <= length && <button type="button" className="eg-graph-button"
        onClick={() => jump(target)}>Go to {displayRegion(target)}</button>}
    </div>;
  }
  const fragment = bounds.fragments.find(f => f.start <= locus.start && locus.end <= f.end)!;
  return <GraphQuery {...display} fragment={fragment} length={length} jump={jump} reader={reader} path={path} locus={locus} lanes={lanes} mode={mode} />;
}
