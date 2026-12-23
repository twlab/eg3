import { Component, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { GraphReader } from "./gbz/client";
import type { HaplotypeSummary, PathBounds } from "./gbz/bounds";
import type { SubgraphJson } from "./gbz/subgraph";
import { checkCoverage, coveredWindow, displayRegion, pathKey, type Locus } from "./comparison";
import GraphPlot from "./plot/GraphPlot";

export const modes = ["linear", "tube", "variants"] as const;
export type Mode = typeof modes[number];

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
}

function GraphQuery({ reader, path, locus, lanes, mode }: QueryProps) {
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
    <GraphPlot graph={reply.result} start={locus.start} end={locus.end} mode={mode}
      reference={pathKey(path) + "#" + path.contig} haplotypes={lanes} />
  </PlotBoundary>;
}

export default function LinkedPlot({ reader, path, length, locus, jump, lanes, mode }: QueryProps & {
  length: number; jump: (locus: Locus) => void;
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
  return <GraphQuery reader={reader} path={path} locus={locus} lanes={lanes} mode={mode} />;
}
