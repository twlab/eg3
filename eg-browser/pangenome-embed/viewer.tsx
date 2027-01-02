import { createRoot } from "react-dom/client";
import { useCallback, useState } from "react";
import { ArrowTopRightOnSquareIcon, ArrowUturnLeftIcon, ShareIcon } from "@heroicons/react/24/outline";
import GraphComparison, { type OpenGraph } from "@/components/pangenome/GraphComparison";
import { displayRegion, examplesFor, type Locus } from "@/components/pangenome/comparison";
import { hprcPreset, hprcSource } from "@/components/pangenome/hprc";
import { comparisonLink, type ComparisonView } from "@/components/pangenome/sharedView";
import { createGraphReader } from "@/components/pangenome/gbz/client";
import exampleUrl from "@/components/pangenome/example/micb-kir3dl1.gbz.db?url";
import { comparisonAtPosition } from "@/lib/pangenomeSession";
import { fullBrowser, prepareCatalog } from "./catalog";
import { checkPaths, initialView, parsePosition, referenceLengths } from "./view";
import type { ViewerOptions } from "./index.d.ts";
import "@/components/ui/panel/panels.css";
import "@/components/pangenome/PangenomePanel.css";
import "./style.css";

declare const __PANGENOME_CSS__: string;
const mounts = new WeakSet<HTMLElement>();
const linkFor = (view: ComparisonView) => comparisonLink(fullBrowser, view, []);
const noop = () => {};
// Compare the portable fields independently of property insertion order.
const viewKey = (view: ComparisonView) => JSON.stringify(view, (_, v) =>
  v && typeof v === "object" && !Array.isArray(v)
    ? Object.fromEntries(Object.keys(v).sort().map(key => [key, v[key]])) : v);

// Load only the tiny example distributed with this module. Never derive
// a graph, worker or file address from a session or the embedding page.
async function example() {
  const bytes = Uint8Array.from(atob(exampleUrl.split(",")[1]), c => c.charCodeAt(0));
  return new File([bytes], "micb-kir3dl1.gbz.db");
}

function Position({ position, navigate }: { position: string; navigate: (position: string) => void }) {
  const [error, setError] = useState("");
  return <form onSubmit={event => {
    event.preventDefault();
    const value = new FormData(event.currentTarget).get("interval");
    try {
      navigate(String(value).trim().replace(/,/g, ""));
      setError("");
    } catch (err) { setError((err as Error).message); }
  }}>
    <input name="interval" defaultValue={position} aria-label="Reference interval" spellCheck={false}
      autoComplete="off" aria-invalid={!!error} />
    <button type="submit" className="eg-graph-button">Go</button>
    {error && <span role="alert">{error}</span>}
  </form>;
}

function Comparison({ graph, locus, lengths, navigate, remember, reset }: {
  graph: OpenGraph; locus: Locus; lengths: Map<string, number>;
  navigate: (region: string) => void; remember: (view: ComparisonView) => void; reset: () => void;
}) {
  const initial = graph.shared!.view;
  const [link, setLink] = useState(() => linkFor(initial));
  const changed = useCallback((view: ComparisonView) => {
    setLink(linkFor(view));
    remember(view);
  }, [remember]);
  const position = displayRegion(locus);
  const examples = examplesFor(initial.assembly, false)!;
  return <section className="eg-graph" aria-label="Pangenome" data-preset={graph.preset?.kind}>
    <header>
      <strong><ShareIcon width={17} aria-hidden="true" />{initial.assembly}</strong>
      <span className="release">{initial.graph === "example-1" ? "HPRC 1" : "HPRC 2.1"}</span>
      <Position key={position} position={position} navigate={navigate} />
      <button type="button" className="eg-panel-icon" aria-label="Reset comparison" title="Reset comparison" onClick={reset}>
        <ArrowUturnLeftIcon width={16} aria-hidden="true" />
      </button>
      <a href={link} target="_blank" rel="noopener noreferrer" title="Open this built-in comparison in the WashU Epigenome Browser">
        Open in WashU <ArrowTopRightOnSquareIcon width={15} aria-hidden="true" />
      </a>
    </header>
    <div className="eg-graph-content">
      <GraphComparison graph={graph} assembly={initial.assembly} lengths={lengths} locus={locus}
        jump={next => navigate(displayRegion(next))} jumpExample={name => navigate(displayRegion(examples[name]))}
        sharing={false} closeShare={noop} remember={changed} />
    </div>
  </section>;
}

export function createPangenome(host: HTMLElement, options: ViewerOptions = {}) {
  if (typeof HTMLElement === "undefined" || !(host instanceof HTMLElement)) throw new Error("Choose a host element on the client.");
  if (mounts.has(host)) throw new Error("This element already contains a pangenome viewer.");
  const { theme = "light", onChange, onError, ...input } = options;
  if (theme !== "light" && theme !== "dark") throw new Error("Choose a light or dark theme.");
  const initial = initialView(input);
  const lengths = referenceLengths(initial.assembly);
  let current = initial;
  let graph: OpenGraph | undefined;
  let disposed = false, revision = 0, render = 0;

  // Own a single child and an isolated style tree. The host can retain
  // siblings, mount another viewer or reuse this element after destroy().
  const frame = document.createElement("div");
  const shadow = frame.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = __PANGENOME_CSS__;
  const container = document.createElement("div");
  container.className = "eg-browser";
  container.dataset.theme = theme;
  shadow.append(style, container);
  host.append(frame);
  mounts.add(host);
  const root = createRoot(container);
  const reader = createGraphReader();
  root.render(<div className="pg-status" role="status">Opening graph…</div>);

  function active() {
    if (disposed) throw new Error("This pangenome viewer is closed.");
    if (!graph) throw new Error("Wait for the graph to open first.");
    return graph;
  }

  function publish(view: ComparisonView) {
    // No React state, track addresses or internal references escape the widget.
    if (viewKey(view) === viewKey(current)) return;
    current = view;
    if (onChange) queueMicrotask(() => {
      if (!disposed && current === view) onChange(structuredClone(view) as Parameters<typeof onChange>[0]);
    });
  }
  function draw() {
    const source = active();
    const stamp = ++render;
    root.render(<Comparison key={revision} graph={source} lengths={lengths}
      locus={parsePosition(current.position, lengths)} navigate={setRegion}
      reset={() => setView(initial)}
      remember={next => { if (!disposed && stamp === render) publish(next); }} />);
  }
  function setRegion(position: string) {
    active();
    parsePosition(position, lengths);
    if (position === current.position) return;
    publish(comparisonAtPosition(current, position));
    draw();
  }
  function setView(next: ComparisonView) {
    const source = active();
    const view = initialView(next);
    if (view.assembly !== initial.assembly || view.graph !== initial.graph) {
      throw new Error("Mount a new viewer to change the graph or assembly.");
    }
    checkPaths(view, source);
    graph = { ...source, shared: { view, custom: [] } };
    ++revision;
    publish(view);
    draw();
  }
  async function open() {
    const remote = initial.graph === "hprc-2.1";
    const [summary] = await Promise.all([
      reader.open(remote ? hprcSource : await example()),
      remote && prepareCatalog(),
    ]);
    if (disposed) throw new DOMException("Viewer closed.", "AbortError");
    const preset: OpenGraph["preset"] = remote ? hprcPreset(summary) :
      { kind: "example", reference: examplesFor(initial.assembly, false)!.sample + "#0" };
    const opened = { reader, summary, preset, shared: { view: initial, custom: [] } };
    checkPaths(initial, opened);
    graph = opened;
    draw();
  }

  const ready = open();
  ready.catch(reason => {
    if (disposed) return;
    reader.dispose();
    const error = reason instanceof Error ? reason : new Error(String(reason));
    root.render(<div className="pg-status" role="alert">{error.message}</div>);
    onError?.(error);
  });
  return {
    ready, setRegion, setView,
    getView() { active(); return structuredClone(current); },
    getLink() { active(); return linkFor(current); },
    destroy() {
      if (disposed) return;
      disposed = true;
      reader.dispose();
      root.unmount();
      frame.remove();
      mounts.delete(host);
    },
  };
}
