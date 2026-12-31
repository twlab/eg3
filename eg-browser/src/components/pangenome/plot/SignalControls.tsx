import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { siteCatalog } from "@/lib/genomeCatalog";
import { customSignal, type CustomSignal } from "./customSignal";
import { signalLayers, type SignalLayer } from "./signalData";
import "./SignalControls.css";

const guide = "https://epgg.github.io/use-the-browser/apps#supported-pangenome-files";
export function FormatsLink() {
  return <a href={guide} target="_blank" rel="noopener noreferrer">Supported formats</a>;
}

interface Props {
  lanes: string[];
  layers: SignalLayer[];
  setLayers: (layers: SignalLayer[]) => void;
  tracks: CustomSignal[];
  setTracks: (tracks: CustomSignal[]) => void;
  nextId: number;
}

function BigWigForm({ lanes, tracks, nextId, setTracks, close }: Props & { close: () => void }) {
  const [remote, setRemote] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  return <form ref={form} className="eg-bw-form" onChange={() => setError("")} aria-label="Add haplotype BigWig" autoComplete="off"
    onSubmit={event => {
      event.preventDefault();
      try {
        const track = customSignal(new FormData(event.currentTarget), lanes, tracks, nextId);
        setTracks([...tracks, track]);
        close();
      } catch (error) {
        setError((error as Error).message);
      }
    }}>
    <div className="eg-bw-head">
      <strong>BigWig <span>.bw or .bigWig</span></strong>
      <div className="eg-graph-group">
        {["Local files", "HTTPS URLs"].map((mode, i) => <button type="button" key={mode}
          aria-pressed={remote === !!i} onClick={() => { setRemote(!!i); setError(""); }}>{mode}</button>)}
      </div>
      <a href="https://epgg.github.io/use-the-browser/apps#add-a-custom-bigwig" target="_blank" rel="noopener noreferrer">Format guide &amp; examples ↗</a>
    </div>
    <div className="eg-bw-fields">
      <label>Signal label<input autoFocus name="name" type="text" maxLength={40} placeholder={"Signal " + nextId} /></label>
      {lanes.map(label => <label key={label}>{label}
        {remote ? <input type="url" key="remote" name={label} spellCheck={false} placeholder="https://…/signal.bw" />
          : <input type="file" key="local" name={label} accept=".bw,.bigWig" />}
      </label>)}
      <div className="eg-bw-buttons">
        <button className="eg-graph-button primary" type="submit">Add signal</button>
        <button className="eg-graph-button" type="button" onClick={close}>Cancel</button>
      </div>
    </div>
    <p>Use native donor coordinates for {lanes.length > 1 ? "one or both paths" : "this path"}.{" "}
      {remote ? "Links must allow CORS and byte ranges." : "Files stay on your device."} Sources last until you close the graph.</p>
    {error && <p role="alert">{error}</p>}
  </form>;
}

export default function SignalControls(props: Props) {
  const { layers, setLayers, tracks, setTracks, lanes } = props;
  const [adding, setAdding] = useState(false);
  const open = useRef<HTMLButtonElement>(null);
  const close = () => { setAdding(false); open.current?.focus(); };
  return <>
    <div className="eg-sig-options" role="group" aria-label="Haplotype signals">
      {(Object.keys(signalLayers) as SignalLayer[]).map(layer => <label key={layer}>
        <input type="checkbox" checked={layers.includes(layer)}
          onChange={e => setLayers(e.target.checked ? [...layers, layer] : layers.filter(s => s !== layer))} />
        {signalLayers[layer]}
      </label>)}
      <span>{siteCatalog?.hprc ? "HPRC · Availability varies by donor" : "BigWig requires the HPRC assembly catalog"}</span>
      <button type="button" className="eg-graph-button" ref={open} aria-expanded={adding}
        disabled={!siteCatalog?.hprc || !lanes.length} title={siteCatalog?.hprc ? "Add a native donor BigWig" : "Requires the HPRC assembly catalog"}
        onClick={() => setAdding(!adding)}><PlusIcon width={14} aria-hidden />Add BigWig</button>
    </div>
    {tracks.length > 0 && <div className="eg-bw-list" role="group" aria-label="Your signals">
      {tracks.map(track => <div key={track.id}>
        <label><input type="checkbox" checked={track.visible}
          onChange={() => setTracks(tracks.map(s => s === track ? { ...s, visible: !s.visible } : s))} />
          <strong>{track.name}</strong><span>{Array.from(track.inputs.keys()).join(" · ")}</span>
        </label>
        <button type="button" aria-label={"Remove " + track.name} title="Remove signal"
          onClick={() => setTracks(tracks.filter(s => s !== track))}><XMarkIcon width={15} aria-hidden /></button>
      </div>)}
    </div>}
    {adding && <BigWigForm {...props} close={close} key={JSON.stringify(lanes)} />}
  </>;
}
