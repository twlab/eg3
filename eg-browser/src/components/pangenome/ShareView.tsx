import { useEffect, useRef, useState, type ReactNode } from "react";
import { CheckIcon, LinkIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { comparisonLink, type ComparisonView } from "./sharedView";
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

function Source({ track }: { track: PublicTrack }) {
  return <span className="eg-share-source">
    <strong>{track.name}</strong>
    {track.inputs.map(({ lane, url }) => <span key={lane}><b>{lane}</b> <bdi>{url}</bdi></span>)}
  </span>;
}

export function ShareView({ view, active, close }: { view: ComparisonView; active: CustomSignal[]; close: () => void }) {
  const choices = publicTracks(active, view.lanes);
  const [include, setInclude] = useState<string[]>([]);
  const [copied, setCopied] = useState("");
  const [manual, setManual] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const mode = view.density ? "Overview" : view.mode[0].toUpperCase() + view.mode.slice(1);
  const layers = view.layers.map(key => signalLayers[key]);
  if (view.overlay) layers.unshift("5mC + genes");
  let link = "", error = "";
  try {
    link = comparisonLink(window.location.href, view, choices.filter(item => include.includes(item.name)));
  } catch (e) {
    error = (e as Error).message;
  }
  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(link);
    } catch {
      input.current?.select();
      setManual(true);
    }
  }
  return <Dialog title="Share pangenome view" close={close}>
    <div className="eg-share-summary">
      <div><strong>{view.assembly} · {view.position}</strong><span>{mode}</span></div>
      <div>HPRC {view.graph === "hprc-2.1" ? "v2.1" : "release 1"} · {view.lanes.join(" vs ")}</div>
      {view.cpg && <div className="eg-share-pin">
        <strong>Pinned CpG</strong> · {view.lanes[view.cpg.row]} · {typeof view.cpg.key === "number"
          ? "Ref " + (view.cpg.key + 1).toLocaleString("en-US") : "Graph pair " + view.cpg.key}
      </div>}
      {!!layers.length && <div>{layers.join(" · ")}</div>}
    </div>
    {view.cpg && <p>The link saves the site and path order. Methylation scores reload from the source tracks.</p>}
    {!!choices.length && <>
      <strong>Include public tracks</strong>
      <p>Only select files you know are public. Anyone with the link can read the selected labels and URLs.</p>
      <div className="eg-share-sources">
        {choices.map(track => <label key={track.name}>
          <input type="checkbox" aria-label={"Include " + track.name} checked={include.includes(track.name)}
            disabled={include.length >= 8 && !include.includes(track.name)}
            onChange={e => {
              setInclude(e.target.checked ? [...include, track.name] : include.filter(n => n !== track.name));
              setManual(false);
            }} />
          <Source track={track} />
        </label>)}
      </div>
      {choices.length > 8 && <p>Choose up to eight tracks.</p>}
    </>}
    {active.length > choices.length && <p>Local files and tracks without a direct public URL are excluded.</p>}
    {view.mode === "walks" && !view.density &&
      <p>{view.walk ? "Choose Count walks to recompute the selected interval when opening the link."
        : "The current walk interval is invalid. The link opens the suggested interval instead."}</p>}
    <p>Opens a new comparison with the default browser tracks. Your session stays private.</p>
    {error ? <p role="alert">{error}</p> : <div className="eg-share-actions">
      <input aria-label="Pangenome link" ref={input} readOnly value={link} onFocus={e => e.target.select()} />
      <button type="button" className="eg-graph-button primary" onClick={copy}>
        {copied === link && <CheckIcon aria-hidden="true" width={15} />}
        <span aria-live="polite">{copied === link ? "Copied" : "Copy link"}</span>
      </button>
      <button type="button" className="eg-graph-button" onClick={close}>Done</button>
    </div>}
    {manual && <p role="status">Use your device’s Copy command on the selected link.</p>}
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
