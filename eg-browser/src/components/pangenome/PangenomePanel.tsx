import { useEffect, useMemo, useRef, useState } from "react";
import { ChevronDownIcon, ChevronUpIcon, FolderOpenIcon, LinkIcon, ShareIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { DisplayedRegionModel, GenomeSerializer, type GenomeCoordinate } from "wuepgg3-track";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, updateCurrentSession } from "@/lib/redux/slices/browserSlice";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import { createGraphReader, type GraphInput, type GraphReader } from "./gbz/client";
import { displayRegion, examplesFor, type Locus } from "./comparison";
import GraphComparison, { type OpenGraph } from "./GraphComparison";
import exampleUrl from "./example/micb-kir3dl1.gbz.db?url";
import "./PangenomePanel.css";

// Accept indexes from the first preview as well as the current filename.
const pathIndexSuffix = /\.(?:pathindex|eg3)\.db$/i;

async function getExample(signal: AbortSignal) {
  const response = await fetch(exampleUrl, { signal });
  if (!response.ok) throw new Error("The example graph could not be loaded. Try again or choose a local file.");
  return new File([await response.blob()], "micb-kir3dl1.gbz.db");
}

export default function PangenomePanel({ onClose }: { onClose: () => void }) {
  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const genome = useCurrentGenome();
  const config = useMemo(() => genome && GenomeSerializer.deserialize(genome), [genome]);
  const lengths = useMemo(() => new Map(genome?.chromosomes.map(c => [c.name, c.length])), [genome]);
  const assembly = session?.genomeId ?? "";
  const examples = examplesFor(assembly, !!session?.customGenome);
  const regionSet = !!session?.selectedRegionSet;
  const position = session && (sessionPosition(session) || config?.defaultRegion);
  const locus = useMemo(() => {
    if (!config || regionSet || !position) return;
    try {
      const context = config.navContext;
      const interval = context.parse(sessionRegionLabel(position), { exactInterval: true });
      if (!interval) return;
      const segments = new DisplayedRegionModel(context, ...interval).getFeatureSegments();
      if (segments.length !== 1) return;
      const { chr: contig, start, end } = segments[0].getLocus();
      return { contig, start, end };
    } catch {
      // Wait for a valid interval instead of querying an unrelated default.
    }
  }, [config, position, regionSet]);

  const [graph, setGraph] = useState<OpenGraph>();
  const [remote, setRemote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [minimized, setMinimized] = useState(false);
  const [size, setSize] = useState<number>();
  const file = useRef<HTMLInputElement>(null);
  const addresses = useRef({ url: "", indexUrl: "" });
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<number | undefined>(undefined);
  const current = useRef<{ reader: GraphReader; abort: AbortController } | undefined>(undefined);
  function disconnect() {
    current.current?.abort.abort();
    current.current?.reader.dispose();
    current.current = undefined;
  }
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    return disconnect;
  }, []);

  function jump(next: Locus) {
    const coordinate = displayRegion(next) as GenomeCoordinate;
    if (regionSet || !config || !config.navContext.parse(coordinate, { exactInterval: true })) return;
    if (!locus || coordinate !== displayRegion(locus)) {
      dispatch(updateCurrentSession({ viewRegion: coordinate, userViewRegion: coordinate }));
    }
  }

  async function open(input: GraphInput | "MICB" | "KIR3DL1") {
    disconnect();
    setRemote(typeof input !== "string" && "url" in input);
    setProblem("");
    setGraph(undefined);
    setBusy(true);
    setSize(undefined);
    const reader = createGraphReader();
    const abort = new AbortController();
    current.current = { reader, abort };
    try {
      const data = typeof input === "string" ? await getExample(abort.signal) : input;
      const summary = await reader.open(data);
      if (abort.signal.aborted) return;
      addresses.current = { url: "", indexUrl: "" };
      setGraph({ reader, summary, example: typeof input === "string" ? examples?.sample + "#0" : undefined });
    } catch (e) {
      if (abort.signal.aborted) return;
      reader.dispose();
      setProblem(e instanceof Error ? e.message : "Unable to read the selected graph.");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }

  function resize(px: number) {
    setSize(Math.max(150, Math.min(px, window.innerHeight * 0.65)));
  }

  return <section ref={panel} tabIndex={-1} className="eg-graph" aria-label="Pangenome"
    style={{ height: minimized ? "auto" : size ?? (graph ? "min(var(--graph-height), 54dvh)" : "auto") }}>
    {!minimized && <div className="eg-graph-resize" role="separator" tabIndex={0}
      aria-label="Resize pangenome panel" aria-orientation="horizontal"
      onDoubleClick={() => setSize(undefined)}
      onKeyDown={e => {
        if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
        e.preventDefault();
        resize(panel.current!.offsetHeight + (e.key === "ArrowUp" ? 24 : -24));
      }}
      onPointerDown={e => {
        e.currentTarget.setPointerCapture(e.pointerId);
        drag.current = e.clientY + panel.current!.offsetHeight;
      }}
      onPointerMove={e => {
        if (drag.current !== undefined && e.currentTarget.hasPointerCapture(e.pointerId)) resize(drag.current - e.clientY);
      }}
      onLostPointerCapture={() => { drag.current = undefined; }} />}
    <header>
      <ShareIcon aria-hidden="true" width={17} />
      <strong>Pangenome</strong>
      <span className="eg-graph-caption" title={graph?.summary.sourceHash && "Index built for SHA-256 " + graph.summary.sourceHash}>
        {graph ? graph.example ? "HPRC release 1" : graph.summary.name : ""}
        {graph?.summary.sourceHash && " · Index " + graph.summary.sourceHash.slice(0, 12)}
      </span>
      <span className="eg-graph-location"><LinkIcon width={14} aria-hidden="true" />{assembly}{locus && " · " + displayRegion(locus)}</span>
      {graph && !minimized && <button type="button" className="eg-graph-button" onClick={() => {
        disconnect(); setGraph(undefined); setSize(undefined); setRemote(false);
      }}>Change graph</button>}
      <button type="button" className="eg-panel-icon" aria-label={minimized ? "Expand pangenome" : "Collapse pangenome"}
        onClick={() => setMinimized(!minimized)}>
        {minimized ? <ChevronUpIcon width={17} /> : <ChevronDownIcon width={17} />}</button>
      <button type="button" className="eg-panel-icon" aria-label="Close pangenome" onClick={onClose}>
        <XMarkIcon width={18} /></button>
    </header>
    <div className="eg-graph-content" hidden={minimized}>
      {busy ? <div className="eg-graph-message"><span role="status">Opening graph…</span>
        <button type="button" className="eg-graph-button" onClick={() => {
          disconnect(); setBusy(false);
        }}>Cancel</button></div>
        : graph ? <GraphComparison graph={graph} assembly={assembly} lengths={lengths}
          jump={jump} jumpExample={examples && !regionSet ? gene => jump(examples[gene]) : undefined}
          locus={locus} />
        : <>
          {problem && <p role="alert">{problem}</p>}
          {remote ? <form className="eg-graph-remote" onSubmit={event => {
            event.preventDefault();
            const fields = new FormData(event.currentTarget);
            const url = String(fields.get("url") ?? "").trim();
            const indexUrl = String(fields.get("indexUrl") ?? "").trim();
            addresses.current = { url, indexUrl };
            if (url) void open({ url, indexUrl });
          }}>
            <label>Public graph URL
              <input name="url" type="url" required autoFocus autoComplete="off" spellCheck={false}
                defaultValue={addresses.current.url} placeholder="https://example.org/graph.gbz.db" />
            </label>
            <label>Path index URL (optional)
              <input name="indexUrl" type="url" autoComplete="off" spellCheck={false}
                defaultValue={addresses.current.indexUrl} placeholder="https://example.org/graph.pathindex.db" />
            </label>
            <button type="submit" className="eg-graph-button primary">Connect</button>
            <button type="button" className="eg-graph-button" onClick={() => { setRemote(false); setProblem(""); }}>Back</button>
            <p>Use direct HTTPS links with byte ranges. Add a matching index for large graphs without embedded path positions.
              {" "}<a href="https://epgg.github.io/tracks/file-tracks#configure-your-web-server-to-enable-cors"
                target="_blank" rel="noopener noreferrer">CORS setup</a></p>
          </form> : <div className="eg-graph-start">
            <div>
              <strong>Compare haplotypes at the current locus</strong>
              <p>Choose a graph (.gbz.db) alone or select it together with its path index (.pathindex.db). Files stay in this tab.</p>
            </div>
            <button type="button" className="eg-graph-button primary" onClick={() => file.current?.click()}>
              <FolderOpenIcon aria-hidden="true" width={16} />Open file</button>
            <button type="button" className="eg-graph-button" onClick={() => { setRemote(true); setProblem(""); }}>
              <LinkIcon aria-hidden="true" width={16} />Open URL</button>
            <input type="file" hidden multiple ref={file} accept=".db" aria-label="Local graph database"
              onChange={e => {
                const files = Array.from(e.target.files ?? []);
                e.target.value = "";
                if (!files.length) return;
                if (files.length === 1) return void open(files[0]);
                const index = files.find(f => pathIndexSuffix.test(f.name));
                const data = files.find(f => !pathIndexSuffix.test(f.name));
                if (files.length === 2 && index && data) void open({ file: data, index });
                else setProblem("Select one graph file and its matching path index (.pathindex.db).");
              }} />
            {examples && !regionSet && <div className="eg-graph-samples">
              <span>Try HPRC release 1</span>
              {(["MICB", "KIR3DL1"] as const).map(gene =>
                <button key={gene} className="eg-graph-button" type="button" disabled={!config}
                  title={"Move the browser to " + displayRegion(examples[gene])}
                  onClick={() => { jump(examples[gene]); void open(gene); }}>{gene}</button>)}
            </div>}
          </div>}
          {regionSet && <p role="status">Leave Region Set View to follow a chromosome interval.</p>}
          {!examples && <p>For a built-in example, open hg38 or CHM13 v2.0.</p>}
        </>}
    </div>
  </section>;
}
