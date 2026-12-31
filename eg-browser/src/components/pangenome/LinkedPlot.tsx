import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GraphReader } from "./gbz/client";
import type { HaplotypeSummary, PathBounds, PathFragment } from "./gbz/bounds";
import type { SubgraphJson } from "./gbz/subgraph";
import { checkCoverage, coveredWindow, displayRegion, pathKey, type Locus, type Mode } from "./comparison";
import type { CustomSignal } from "./plot/customSignal";
import type { SignalLayer } from "./plot/signalData";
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
  overlay: boolean;
  layers: SignalLayer[];
  custom: CustomSignal[];
  onNative: () => void;
  hprc: boolean;
  sourceHash?: string;
  jump: (locus: Locus) => void;
}

function GraphQuery({ reader, path, locus, lanes, mode, ...display }: QueryProps & { fragment: PathFragment }) {
  const [focus, setFocus] = useState<{ path: HaplotypeSummary; site: number }>();
  const request = useMemo(() => ({
    sample: path.sample, haplotype: path.haplotype, contig: path.contig,
    start: locus.start, end: locus.end, haplotypes: lanes,
  }), [path, locus.start, locus.end, lanes]);
  const [reply, setReply] = useState<{ request: typeof request; result?: SubgraphJson; error?: string }>();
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
          if (active) setReply({ request, error: String(e instanceof Error ? e.message : e) });
        }
      });
    }, 100);
    return () => { active = false; clearTimeout(timer); };
  }, [request, reader]);
  if (reply?.request !== request) return <p role="status">Reading graph…</p>;
  if (!reply.result) return <p role="alert">{reply.error}</p>;
  return <PlotBoundary key={JSON.stringify(request)}>
    <GraphPlot {...display} site={focus?.path === path ? focus.site : undefined}
      setSite={site => setFocus({ path, site })} graph={reply.result} start={locus.start} end={locus.end} mode={mode}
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
  return <GraphQuery {...display} fragment={fragment} jump={jump} reader={reader} path={path} locus={locus} lanes={lanes} mode={mode} />;
}
