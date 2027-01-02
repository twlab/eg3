import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { ArrowsRightLeftIcon, ChevronDownIcon, ChevronRightIcon, ChevronUpIcon, FolderOpenIcon,
  LinkIcon, MapPinIcon, ShareIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { DisplayedRegionModel, GenomeSerializer, type GenomeCoordinate } from "wuepgg3-track";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { sessionKey } from "@/lib/rememberedFiles/tracks";
import { sessionComparison } from "@/lib/pangenomeSession";
import { rememberPangenome, selectCurrentSession, updateCurrentSession } from "@/lib/redux/slices/browserSlice";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import { browserViewLink } from "@/lib/browserViewLink";
import { siteCatalog } from "@/lib/genomeCatalog";
import useCurrentGenome from "@/lib/hooks/useCurrentGenome";
import { createGraphReader, type GraphInput, type GraphReader } from "./gbz/client";
import { readComparison, type ComparisonView, type LinkView, type RemoteComparison, type SharedComparison } from "./sharedView";
import { eligibleGraph } from "./publicTracks";
import { ReviewGraph } from "./ShareView";
import { displayRegion, examplesFor, pathKey, type Locus } from "./comparison";
import { hprcPreset, hprcSource, hprcStart, ptprn2Example } from "./hprc";
import { FormatsLink } from "./plot/SignalControls";
import GraphComparison, { type OpenGraph, type ShareMode } from "./GraphComparison";
import exampleUrl from "./example/micb-kir3dl1.gbz.db?url";
import NavigationHelp, { VideoGuides } from "./NavigationHelp";
import "./PangenomePanel.css";

// Accept indexes from the first preview as well as the current filename.
const pathIndexSuffix = /\.(?:pathindex|eg3)\.db$/i;

const indexGuide = <a href="https://github.com/twlab/gbz-pathindex#build-your-own-index"
  target="_blank" rel="noopener noreferrer">Build a path index</a>;

function ExampleButton({ label, description, icon: Icon, disabled, onClick, title }: {
  label: string;
  description: string;
  icon: typeof ShareIcon;
  disabled: boolean;
  onClick: () => void;
  title?: string;
}) {
  const id = useId();
  return <button type="button" disabled={disabled} aria-label={label} aria-describedby={id}
    title={title} onClick={onClick}>
    <Icon aria-hidden="true" width={19} />
    <span><b>{label}</b><span id={id}>{description}</span></span>
    <ChevronRightIcon aria-hidden="true" width={16} />
  </button>;
}

async function getExample(signal: AbortSignal) {
  const response = await fetch(exampleUrl, { signal });
  if (!response.ok) throw new Error("The example graph could not be loaded. Try again or choose a local file.");
  return new File([await response.blob()], "micb-kir3dl1.gbz.db");
}

export default function PangenomePanel({ onClose, initialLink, onShareAvailable }: {
  onClose: () => void;
  initialLink?: string;
  onShareAvailable?: (open?: () => void) => void;
}) {
  const session = useAppSelector(selectCurrentSession);
  const dispatch = useAppDispatch();
  const genome = useCurrentGenome();
  const config = useMemo(() => genome && GenomeSerializer.deserialize(genome), [genome]);
  const lengths = useMemo(() => new Map(genome?.chromosomes.map(c => [c.name, c.length])), [genome]);
  const key = session && sessionKey(session);
  const remember = useCallback((view?: ComparisonView) => {
    if (key) dispatch(rememberPangenome({ key, view }));
  }, [dispatch, key]);
  const assembly = session?.genomeId ?? "";
  const examples = examplesFor(assembly, !!session?.customGenome);
  const regionSet = !!session?.selectedRegionSet;
  const showHprc = examples && assembly === "hg38" && !regionSet;
  const hasDonor = siteCatalog?.hprc?.some(sample => sample.name === "HG00438");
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

  // RootLayout keys this panel by session. Only a freshly opened panel
  // reads the stored comparison. Subsequent changes flow back to the session.
  const [initial] = useState(() => initialLink ?? (session && sessionComparison(session)) ?? undefined);
  const pending = useRef(initial);
  const [graph, setGraph] = useState<OpenGraph<LinkView>>();
  const [review, setReview] = useState<RemoteComparison>();
  const [sharing, setSharing] = useState<ShareMode>();
  const [shareMode, setShareMode] = useState<ShareMode>();
  const [remote, setRemote] = useState(false);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState("");
  const [minimized, setMinimized] = useState(false);
  const [size, setSize] = useState<number>();
  const file = useRef<HTMLInputElement>(null);
  const addresses = useRef({ url: "", indexUrl: "" });
  const panel = useRef<HTMLElement>(null);
  const drag = useRef<number | undefined>(undefined);
  const current = useRef<{ reader: GraphReader; abort: AbortController; target?: Locus } | undefined>(undefined);
  const openFull = useCallback(() => { setMinimized(false); setSharing("full"); }, []);
  const canShareFull = !!graph && !!locus && shareMode === "full" && !session?.customGenome;
  useEffect(() => {
    if (!canShareFull || !onShareAvailable) return;
    onShareAvailable(openFull);
    return () => onShareAvailable();
  }, [canShareFull, onShareAvailable, openFull]);

  function disconnect() {
    current.current?.abort.abort();
    current.current?.reader.dispose();
    current.current = undefined;
  }
  useEffect(() => {
    panel.current?.focus({ preventScroll: true });
    return () => {
      disconnect();
      pending.current = initial;
    };
  }, [initial]);
  useEffect(() => {
    // Don't undo a later user navigation while waiting on a remote graph.
    if (current.current) current.current.target = undefined;
  }, [position, regionSet]);

  const jump = useCallback((next: Locus) => {
    const coordinate = displayRegion(next) as GenomeCoordinate;
    if (regionSet || !config || !config.navContext.parse(coordinate, { exactInterval: true })) return;
    if (!locus || coordinate !== displayRegion(locus)) {
      dispatch(updateCurrentSession({ viewRegion: coordinate, userViewRegion: coordinate }));
    }
  }, [config, dispatch, locus, regionSet]);

  const open = useCallback(async (input: GraphInput | "example" | "hprc", target?: Locus, shared?: SharedComparison) => {
    disconnect();
    if (!shared || target) remember();
    const source = typeof input !== "string" && "url" in input ? input : undefined;
    setRemote(!!source);
    setSharing(undefined);
    setProblem("");
    setGraph(undefined);
    setBusy(true);
    setSize(undefined);
    const reader = createGraphReader();
    const abort = new AbortController();
    const request = { reader, abort, target };
    current.current = request;
    try {
      const data = input === "example" ? await getExample(abort.signal) : input === "hprc" ? hprcSource : input;
      const summary = await reader.open(data);
      if (abort.signal.aborted) return;
      const preset: OpenGraph["preset"] = input === "hprc" ? hprcPreset(summary)
        : input === "example" && examples ? { kind: "example", reference: examples.sample + "#0" } : undefined;
      const remote = source && !session?.customGenome && eligibleGraph(source) ? source : undefined;
      const linked = shared?.view.graph === "remote" ? shared.view : undefined;
      if (linked) {
        if (!remote || (linked.sourceHash && linked.sourceHash !== summary.sourceHash)) {
          throw new Error("The graph has changed since this link was created. Ask the sender for an updated link.");
        }
        const contig = linked.position.split(":")[0];
        if (!summary.haplotypes.some(h => h.isReference && pathKey(h) === linked.reference && h.contig === contig)) {
          throw new Error("The shared reference path is missing from this graph. Check the graph version.");
        }
      }
      const reference = linked?.reference ?? preset?.reference;
      if (shared && !shared.view.lanes.every(key => key !== reference &&
          summary.haplotypes.some(h => pathKey(h) === key))) {
        throw new Error("A saved haplotype is missing from this graph. Check the graph version or choose another comparison.");
      }
      if (request.target) jump(request.target);
      addresses.current = { url: "", indexUrl: "" };
      // Navigation while the graph opened also cancels a shortcut's mode and pin.
      setGraph({ reader, summary, preset, remote, shared: target && !request.target ? undefined : shared });
    } catch (e) {
      if (abort.signal.aborted) return;
      reader.dispose();
      setProblem(e instanceof Error ? e.message : "Unable to read the selected graph.");
    } finally {
      if (!abort.signal.aborted) setBusy(false);
    }
  }, [examples, jump, remember, session?.customGenome]);

  function startExample(id: "insertion" | "ptprn2") {
    const { locus, shared } = hprcStart(id);
    void open("hprc", locus, shared);
  }

  // Consume the comparison once. Later pans, closing or changing graphs
  // must never reopen the shared locus or reapply its custom tracks.
  useEffect(() => {
    if (pending.current === undefined || !config || regionSet) return;
    const payload = pending.current;
    pending.current = undefined;
    try {
      let shared: SharedComparison;
      if (typeof payload === "string") {
        if (!locus || session?.customGenome) throw new Error("Invalid pangenome link. Check the assembly and coordinates.");
        shared = readComparison(payload, assembly, locus);
      } else {
        shared = { view: payload, custom: [] };
      }
      // Never create a worker or probe either URL before the recipient agrees.
      if (shared.view.graph === "remote") {
        setMinimized(false);
        setReview(shared.view);
      } else {
        void open(shared.view.graph === "hprc-2.1" ? "hprc" : "example", undefined, shared);
      }
    } catch (error) {
      setProblem((error as Error).message);
    }
  }, [config, locus, session?.customGenome, assembly, open, regionSet]);

  useEffect(() => {
    // Region Set View suspends the graph. Resume the latest settings
    // without replaying a previous link's custom track review.
    if (regionSet && graph?.preset) {
      const view = session && sessionComparison(session);
      if (graph.shared?.view !== view || graph.shared?.custom.length) {
        setGraph({ ...graph, shared: view && { view, custom: [] } });
      }
    }
  }, [graph, regionSet, session]);

  function resize(px: number) {
    setSize(Math.max(150, Math.min(px, window.innerHeight * 0.65)));
  }

  const shareTitle = !locus ? "Select one chromosome interval to share"
    : session?.customGenome ? "Graph links require a catalog assembly"
    : remote && !graph?.remote ? "Share only direct public HTTPS graph and index URLs"
    : !shareMode ? "Choose a matching reference and haplotype for this chromosome"
    : "Share this comparison";

  return <section ref={panel} tabIndex={-1} className="eg-graph" aria-label="Pangenome"
    data-preset={graph?.preset?.kind}
    style={{ height: minimized ? "auto" : size ?? (graph ? "var(--graph-size, min(var(--graph-height), 54dvh))" : "auto") }}>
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
      <span className="eg-graph-caption" title={graph?.summary.sourceHash && "Source graph SHA-256 " + graph.summary.sourceHash}>
        {graph?.preset?.kind === "hprc" ? "HPRC release 2 · v2.1 · GRCh38"
          : graph?.preset ? "HPRC release 1" : graph?.summary.name}
        {graph?.summary.sourceHash && " · Graph " + graph.summary.sourceHash.slice(0, 12)}
        {graph?.summary.indexFormat && " · Index v" + graph.summary.indexFormat}
      </span>
      {graph && !minimized && !regionSet && <NavigationHelp />}
      <span className="eg-graph-location"><LinkIcon width={14} aria-hidden="true" />{assembly}{locus && " · " + displayRegion(locus)}</span>
      {graph && (graph.preset || remote) && !minimized && !regionSet && <button type="button" className="eg-graph-button"
        aria-label="Share view" disabled={!locus || !shareMode} title={shareTitle}
        onClick={() => setSharing("graph")}>Share<span> view</span></button>}
      {graph && !minimized && <button type="button" aria-label="Change graph" className="eg-graph-button" onClick={() => {
        disconnect(); remember(); setGraph(undefined); setSize(undefined); setRemote(false); setSharing(undefined);
      }}>Change<span> graph</span></button>}
      <button type="button" className="eg-panel-icon" aria-label={minimized ? "Expand pangenome" : "Collapse pangenome"}
        onClick={() => setMinimized(!minimized)}>
        {minimized ? <ChevronUpIcon width={17} /> : <ChevronDownIcon width={17} />}</button>
      <button type="button" className="eg-panel-icon" aria-label="Close pangenome" onClick={onClose}>
        <XMarkIcon width={18} /></button>
    </header>
    <div className="eg-graph-content" hidden={minimized}>
      {review ? <ReviewGraph view={review} finish={load => {
        setReview(undefined);
        if (!load) return onClose();
        void open({ url: review.url, indexUrl: review.indexUrl }, undefined, { view: review, custom: [] });
      }} /> : busy ? <div className="eg-graph-message"><span role="status">Opening graph…</span>
        <button type="button" className="eg-graph-button" onClick={() => {
          disconnect(); remember(); setBusy(false);
        }}>Cancel</button></div>
        : regionSet && (graph?.preset || pending.current !== undefined) ? <p role="status">Leave Region Set View to follow a chromosome interval.</p>
        : graph ? <GraphComparison graph={graph} remember={remember} assembly={assembly} lengths={lengths}
          sharing={!!sharing} closeShare={() => setSharing(undefined)} full={sharing === "full"}
          onShareMode={setShareMode}
          getBrowserLink={session && !session.customGenome && !regionSet ? () => browserViewLink(session) : undefined}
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
            if (url) void open({ url, indexUrl: indexUrl || undefined });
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
            <p>Use direct HTTPS links with byte ranges. Large graphs without embedded positions need a matching index.
              Saved sessions omit these URLs. Choose Share view to include public files in a link.
              {" "}<FormatsLink /> · {indexGuide} · <a href="https://epgg.github.io/tracks/file-tracks#configure-your-web-server-to-enable-cors"
                target="_blank" rel="noopener noreferrer">CORS setup</a></p>
          </form> : <>
          {showHprc && <div className="eg-graph-hprc">
            <div className="eg-graph-start">
              <div>
                <strong>HPRC release 2 · GRCh38</strong>
                <p>Compare both HG00438 haplotypes at your current position.</p>
              </div>
              <button type="button" className="eg-graph-button primary" disabled={!config}
                title="Open at the current browser position" onClick={() => void open("hprc")}>Open HPRC v2.1</button>
              <span className="eg-graph-lessons">
                <a href="https://github.com/twlab/eg-pangenome-demo"
                  target="_blank" rel="noopener noreferrer">MICB tutorial</a> · <VideoGuides />
              </span>
            </div>
            <div className="eg-graph-examples" role="group" aria-label="HPRC v2.1 examples">
              <ExampleButton label="Open at MICB" icon={ArrowsRightLeftIcon} disabled={!config}
                description="Compare two paths in Linear view" title={"Move the browser to " + displayRegion(examples.MICB)}
                onClick={() => void open("hprc", examples.MICB)} />
              <ExampleButton label="MICB insertion" icon={ShareIcon} disabled={!config}
                description="Count walks across a 178 bp insertion" onClick={() => startExample("insertion")} />
              <ExampleButton label={ptprn2Example.label} icon={MapPinIcon} disabled={!config || !hasDonor}
                description={hasDonor ? "Compare methylation at a pinned CpG" : "Requires the HG00438 assembly catalog"}
                onClick={() => startExample("ptprn2")} />
            </div>
          </div>}
          <div className="eg-graph-start">
            <div>
              <strong>Open your own graph</strong>
              <p>Select a .gbz.db file with its optional .pathindex.db. Files stay in this tab. <FormatsLink /> · {indexGuide}</p>
            </div>
            <button type="button" className={showHprc ? "eg-graph-button" : "eg-graph-button primary"}
              onClick={() => file.current?.click()}>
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
                  onClick={() => void open("example", examples[gene])}>{gene}</button>)}
            </div>}
          </div>
          </>}
          {regionSet && <p role="status">Leave Region Set View to follow a chromosome interval.</p>}
          {!examples && <p>For a built-in example, open hg38 or CHM13 v2.0.</p>}
        </>}
    </div>
  </section>;
}
