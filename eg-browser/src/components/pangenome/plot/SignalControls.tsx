import { useLayoutEffect, useRef, useState } from "react";
import { PlusIcon, XMarkIcon } from "@heroicons/react/20/solid";
import { siteCatalog } from "@/lib/genomeCatalog";
import { customSignal, type CustomSignal, type IntervalFormat } from "./customSignal";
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

function TrackForm({ lanes, tracks, nextId, setTracks, close, intervals }: Props & { close: () => void; intervals: boolean }) {
  const [format, setFormat] = useState<IntervalFormat | "auto">("auto");
  const section = intervals ? "add-bed-or-bigbed-intervals" : "add-a-custom-bigwig";
  const [remote, setRemote] = useState(false);
  const [error, setError] = useState("");
  const form = useRef<HTMLFormElement>(null);
  useLayoutEffect(() => {
    form.current?.scrollIntoView({ block: "nearest" });
  }, [error]);
  return <form ref={form} className="eg-bw-form" onChange={() => setError("")} aria-label={intervals ? "Add haplotype intervals" : "Add haplotype BigWig"} autoComplete="off"
    onSubmit={event => {
      event.preventDefault();
      try {
        const track = customSignal(new FormData(event.currentTarget), lanes, tracks, nextId, intervals ? format : "bigwig");
        setTracks([...tracks, track]);
        close();
      } catch (error) {
        setError((error as Error).message);
      }
    }}>
    <div className="eg-bw-head">
      {intervals ? <select value={format} aria-label="Interval format"
        onChange={e => setFormat(e.target.value as typeof format)}>
        <option value="auto">Auto · .bed, .bb, .bigBed</option>
        <option value="bed">BED</option>
        <option value="bigbed">BigBed</option>
      </select> : <strong>BigWig <span>.bw or .bigWig</span></strong>}
      <div className="eg-graph-group">
        {["Local files", "HTTPS URLs"].map((mode, i) => <button type="button" key={mode}
          aria-pressed={remote === !!i} onClick={() => { setRemote(!!i); setError(""); }}>{mode}</button>)}
      </div>
      <a href={"https://epgg.github.io/use-the-browser/apps#" + section} target="_blank" rel="noopener noreferrer">Format guide &amp; examples ↗</a>
    </div>
    <div className="eg-bw-fields">
      <label>{intervals ? "Track label" : "Signal label"}<input autoFocus name="name" type="text" maxLength={40}
        placeholder={(intervals ? "Intervals " : "Signal ") + nextId} /></label>
      {lanes.map(label => <label key={label}>{label}
        {remote ? <input type="url" key="remote" name={label} spellCheck={false} placeholder={intervals ? "https://…/peaks.bb" : "https://…/signal.bw"} />
          : <input type="file" key="local" name={label} accept={intervals ? ".bed,.bb,.bigBed" : ".bw,.bigWig"} />}
      </label>)}
      <div className="eg-bw-buttons">
        <button className="eg-graph-button primary" type="submit">{intervals ? "Add intervals" : "Add signal"}</button>
        <button className="eg-graph-button" type="button" onClick={close}>Cancel</button>
      </div>
    </div>
    <p>Use native donor coordinates for {lanes.length > 1 ? "one or both paths" : "this path"}.{" "}
      {intervals && "BED3–6 fields, outer spans only. Plain BED up to 5 MiB. Use BigBed for larger files. "}
      {remote ? intervals ? "Allow CORS for both formats and byte ranges for BigBed." : "Links must allow CORS and byte ranges."
        : "Files stay on your device."} Sources last until you close the graph.</p>
    {error && <p role="alert">{error}</p>}
  </form>;
}

export default function SignalControls(props: Props) {
  const { layers, setLayers, tracks, setTracks, lanes } = props;
  const [adding, setAdding] = useState<"bigwig" | "intervals">();
  const open = useRef<HTMLButtonElement | null>(null);
  const close = () => { setAdding(undefined); open.current?.focus(); };
  return <>
    <div className="eg-sig-options" role="group" aria-label="Haplotype signals">
      {(Object.keys(signalLayers) as SignalLayer[]).map(layer => <label key={layer}>
        <input type="checkbox" checked={layers.includes(layer)}
          onChange={e => setLayers(e.target.checked ? [...layers, layer] : layers.filter(s => s !== layer))} />
        {signalLayers[layer]}
      </label>)}
      <span>{siteCatalog?.hprc ? "HPRC · Availability varies by donor" : "Custom tracks require the HPRC assembly catalog"}</span>
      <div className="eg-bw-buttons">
        {(["bigwig", "intervals"] as const).map(kind => <button type="button" key={kind} className="eg-graph-button"
          aria-expanded={adding === kind} disabled={!siteCatalog?.hprc || !lanes.length} onClick={e => {
            open.current = e.currentTarget;
            setAdding(adding === kind ? undefined : kind);
          }}><PlusIcon width={14} aria-hidden />{kind === "bigwig" ? "Add BigWig" : "Add BED / BigBed"}</button>)}
      </div>
    </div>
    {tracks.length > 0 && <div className="eg-bw-list" role="group" aria-label="Your signals">
      <small>Custom signals stay in this tab. Use Share view to include public URLs.</small>
      {tracks.map(track => <div key={track.id}>
        <label><input type="checkbox" checked={track.visible}
          onChange={() => setTracks(tracks.map(s => s === track ? { ...s, visible: !s.visible } : s))} />
          <strong>{track.name}</strong><span>{Array.from(track.inputs.keys()).join(" · ")}</span>
        </label>
        <button type="button" aria-label={"Remove " + track.name} title="Remove track"
          onClick={() => setTracks(tracks.filter(s => s !== track))}><XMarkIcon width={15} aria-hidden /></button>
      </div>)}
    </div>}
    {adding && <TrackForm {...props} intervals={adding === "intervals"} close={close} key={adding + JSON.stringify(lanes)} />}
  </>;
}
