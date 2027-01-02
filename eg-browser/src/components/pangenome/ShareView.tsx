import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, LinkIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { comparisonFragment, comparisonLink, type LinkView, type RemoteComparison } from "./sharedView";
import { publicTracks, type PublicTrack } from "./publicTracks";
import type { CustomSignal } from "./plot/customSignal";
import { signalLayers } from "./plot/signalData";
import "./ShareView.css";

function Dialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const dialog = ref.current!;
    dialog.showModal();
    return () => dialog.close();
  }, []);
  return <dialog ref={ref} className="eg-graph-share" aria-label={title} onCancel={close}>
    <div className="eg-share-heading">
      <LinkIcon aria-hidden="true" width={18} /><strong>{title}</strong>
      <button className="eg-panel-icon" type="button" aria-label="Close dialog" onClick={close}>
        <XMarkIcon width={17} aria-hidden="true" />
      </button>
    </div>
    {children}
  </dialog>;
}

function Address({ name, url }: { name: string; url: string }) {
  return <span>
    <b>{name}</b> <bdi>{new URL(url).host}</bdi>
    <bdi className="eg-share-path">{url}</bdi>
  </span>;
}

function GraphSource({ view, label }: { view: RemoteComparison; label: string }) {
  return <span className="eg-share-source">
    <strong>{label}</strong>
    <Address name="Graph" url={view.url} />
    {view.indexUrl && <Address name="Index" url={view.indexUrl} />}
  </span>;
}

function Source({ track }: { track: PublicTrack }) {
  return <span className="eg-share-source">
    <strong>{track.name}</strong>
    {track.inputs.map(({ lane, url }) => <Address key={lane} name={lane} url={url} />)}
  </span>;
}

function Summary({ view }: { view: LinkView }) {
  const mode = view.density ? "Overview" : view.mode[0].toUpperCase() + view.mode.slice(1);
  const layers = view.layers.map(key => signalLayers[key]);
  if (view.overlay) layers.unshift("5mC + genes");
  const source = view.graph === "remote" ? view.reference :
    view.graph === "hprc-2.1" ? "HPRC v2.1" : "HPRC release 1";
  return <div className="eg-share-summary">
    <div><strong>{view.assembly} · {view.position}</strong><span>{mode}</span></div>
    <div>{source} · {view.lanes.join(" vs ")}</div>
    {view.cpg && <div className="eg-share-pin">
      <strong>Pinned CpG</strong> · {view.lanes[view.cpg.row]} · {typeof view.cpg.key === "number"
        ? "Ref " + (view.cpg.key + 1).toLocaleString("en-US") : "Graph pair " + view.cpg.key}
    </div>}
    {!!layers.length && <div>{layers.join(" · ")}</div>}
  </div>;
}

interface ShareProps {
  view: LinkView;
  active: CustomSignal[];
  close: () => void;
  full?: boolean;
  getBrowserLink?: () => string;
}

export function ShareView({ view, active, close, full, getBrowserLink }: ShareProps) {
  const remote = view.graph === "remote" ? view : undefined;
  const choices = publicTracks(active, view.lanes);
  // Consent applies only to the exact sources in this instance of the dialog.
  const [graphChoice, setGraphChoice] = useState("");
  const graphId = JSON.stringify([remote?.url, remote?.indexUrl]);
  const [include, setInclude] = useState<string[]>([]);
  const [browser, setBrowser] = useState(!!full);
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const selected = choices.filter(track => include.includes(JSON.stringify(track)));
  let link = "", error = "";
  if (!remote || graphChoice === graphId) {
    try {
      if (browser && getBrowserLink) {
        // Only this copy gets a fragment. Keep custom sources out of the
        // browser snapshot, account, short-link service and QR generator.
        const sources = remote || selected.length ? comparisonFragment(view, selected) : "";
        link = getBrowserLink() + sources;
      } else {
        link = comparisonLink(window.location.href, view, selected);
      }
    } catch (e) { error = (e as Error).message; }
  }
  async function copy() {
    if (!link) return;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
    } catch {
      input.current?.select();
      setManual(true);
    }
  }
  const graphOption = remote?.indexUrl ? "Include graph and index URLs" : "Include graph URL";
  return <Dialog title="Share pangenome view" close={close}>
    <Summary view={view} />
    {view.cpg && <p>The link saves the site and path order. Methylation scores reload from the source tracks.</p>}
    {getBrowserLink && <label className="eg-share-option">
      <input type="checkbox" aria-label="Include browser tracks" checked={browser}
        onChange={e => { setBrowser(e.target.checked); setManual(false); }} />
      <span><strong>Include browser tracks</strong>
        <small>{browser ? "Share the current track URLs and highlights. Local files stay here."
          : "Open this comparison with the default genome tracks."}</small>
      </span>
    </label>}
    {(remote || !!choices.length) && <>
      <div>
        {!remote && <strong>Include public tracks</strong>}
        <p>Anyone with the link can read the selected URLs. Recipients can review each source before loading.</p>
      </div>
      <div className="eg-share-sources">
        {remote && <label>
          <input type="checkbox" aria-label={graphOption} checked={graphChoice === graphId}
            onChange={e => { setGraphChoice(e.target.checked ? graphId : ""); setManual(false); }} />
          <GraphSource view={remote} label={graphOption} />
        </label>}
        {choices.map(track => {
          const id = JSON.stringify(track);
          const checked = include.includes(id);
          return <label key={id}>
            <input type="checkbox" aria-label={"Include " + track.name} checked={checked}
              disabled={selected.length >= 8 && !checked}
              onChange={e => {
                setInclude(e.target.checked ? [...include, id] : include.filter(item => item !== id));
                setManual(false);
              }} />
            <Source track={track} />
          </label>;
        })}
      </div>
      {choices.length > 8 && <p>Choose up to eight tracks.</p>}
    </>}
    {active.length > choices.length && <p>Local files and tracks without a direct public URL are excluded.</p>}
    {view.mode === "walks" && !view.density &&
      <p>{view.walk ? "Choose Count walks to recompute the selected interval when opening the link."
        : "The current walk interval is invalid. The link opens the suggested interval instead."}</p>}
    {error ? <p role="alert">{error}</p> : remote && !link
      ? <p role="status">Select the graph above to create a comparison link.</p>
      : browser && !remote && !choices.length && <p>Anyone with the link can read the included track URLs and settings.</p>}
    <div className="eg-share-actions">
      {link && <input aria-label="Pangenome link" ref={input} readOnly value={link} onFocus={e => e.target.select()} />}
      <button type="button" className="eg-graph-button primary" onClick={copy} disabled={!link}>
        {link && copied === link && <CheckIcon aria-hidden="true" width={15} />}
        <span aria-live="polite">{link && copied === link ? "Copied" : "Copy link"}</span>
      </button>
      <button type="button" className="eg-graph-button" onClick={close}>Done</button>
    </div>
    {manual && link && <p role="status">Use your device’s Copy command on the selected link.</p>}
  </Dialog>;
}

export function ReviewGraph({ view, finish }: { view: RemoteComparison; finish: (load: boolean) => void }) {
  return <Dialog title="Open shared graph?" close={() => finish(false)}>
    <Summary view={view} />
    <p>Opening this graph will contact the sources below. Continue only if you trust them.</p>
    <div className="eg-share-sources"><GraphSource view={view} label={view.indexUrl ? "Graph and path index" : "Graph database"} /></div>
    <p>Skip the graph to keep exploring the regular browser tracks.</p>
    <div className="eg-share-actions">
      <button type="button" className="eg-graph-button" onClick={() => finish(false)}>Skip graph</button>
      <button type="button" className="eg-graph-button primary" onClick={() => finish(true)}>Open graph</button>
    </div>
  </Dialog>;
}

export function ReviewTracks({ tracks, lanes, finish }: {
  tracks: CustomSignal[]; lanes: string[]; finish: (load: boolean) => void;
}) {
  return <Dialog title="Load shared tracks?" close={() => finish(false)}>
    <p>This comparison includes external files. Load them only if you trust the sources. You can explore the graph without them.</p>
    <div className="eg-share-sources">
      {publicTracks(tracks, lanes).map(track => <Source key={track.name} track={track} />)}
    </div>
    <div className="eg-share-actions">
      <button type="button" className="eg-graph-button" onClick={() => finish(false)}>Skip tracks</button>
      <button type="button" className="eg-graph-button primary" onClick={() => finish(true)}>Load tracks</button>
    </div>
  </Dialog>;
}
