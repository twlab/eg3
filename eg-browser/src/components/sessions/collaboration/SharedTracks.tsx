import { useState, type FormEvent } from "react";
import { ArrowDownIcon, ArrowUpIcon, TrashIcon, AdjustmentsHorizontalIcon } from "@heroicons/react/24/outline";
import { label, type Changes, type Edit, type SharedTrack } from "@/lib/collaboration";
import type { LiveView } from "@/lib/liveView";
import { isLiveUrl } from "../../../../../backend/api/live/view.mjs";

type Submit = (change: Edit, base?: LiveView) => Promise<boolean>;
const formats = { bigwig: "bigWig", bed: "BED", bedgraph: "bedGraph", bigbed: "bigBed", vcf: "VCF", bam: "BAM" };

function AddTrack({ submit, close }: { submit: Submit; close: () => void }) {
  const [error, setError] = useState("");
  const [type, setType] = useState("bigwig");
  async function add(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    const field = (name: string) => String(data.get(name) ?? "").trim();
    const name = field("name"), url = field("url"), indexUrl = field("index");
    const allowed = (value: string) => value.startsWith("https://") && isLiveUrl(value);
    if (!allowed(url) || (indexUrl && !allowed(indexUrl))) {
      setError("Use public HTTPS links without credentials, query strings or fragments.");
      return;
    }
    setError("");
    if (await submit({ action: "add", track: { type, name, url, ...(indexUrl && { indexUrl }) } })) close();
  }
  return <form className="co-form" onSubmit={add}>
    <label>Track name<input name="name" maxLength={120} required autoFocus /></label>
    <label>Format<select value={type} onChange={e => setType(e.target.value)}>
      {Object.entries(formats).map(([key, name]) => <option key={key} value={key}>{name}</option>)}
    </select></label>
    <label>File URL<input name="url" type="url" required placeholder="https://…" /></label>
    <label>Index URL (optional)<input name="index" type="url" placeholder="https://…" /></label>
    <p>Everyone with the viewer link can see and load these URLs. Use public files with CORS enabled.</p>
    {error && <p role="alert">{error}</p>}
    <div><button className="co-btn primary">Share track</button>
      <button type="button" className="co-btn" onClick={close}>Cancel</button></div>
  </form>;
}

function TrackSettings({ id, view, submit, close }: {
  id: number; view: LiveView; submit: Submit; close: () => void;
}) {
  // Keep the form's original revision for conflict detection while a collaborator edits.
  const [base, setBase] = useState(view);
  const track = base.tracks.find(item => item.id === id)!;
  const current = view.tracks.find(item => item.id === id);
  const [changes, setChanges] = useState<Changes>({});
  const edited = JSON.stringify(current) !== JSON.stringify(track);
  const set = (patch: Changes) => setChanges(old => ({ ...old, ...patch }));
  const color = track.options?.color;
  const modes = {
    bigwig: ["auto", "bar", "heatmap"], bedgraph: ["auto", "bar", "heatmap"],
    bed: ["full", "density"], bigbed: ["full", "density"], vcf: ["auto", "full", "density"],
  }[track.type?.toLowerCase() ?? ""];
  return <form className="co-form" onSubmit={async event => {
    event.preventDefault();
    if (await submit({ action: "settings", id, changes }, base)) close();
  }}>
    {edited && <p role="status">This track changed. <button type="button" className="underline"
      onClick={() => { setBase(view); setChanges({}); }}>Load latest settings</button></p>}
    <label>Label<input value={changes.label ?? label(track)} onChange={e => set({ label: e.target.value })}
      maxLength={120} required /></label>
    <div className="co-fields">
      <label>Color<input type="color" value={changes.color ?? (/^#[0-9a-f]{6}$/i.test(color) ? color : "#285680")}
        onChange={e => set({ color: e.target.value })} /></label>
      <label>Height<input type="number" min={5} max={1000} placeholder="Auto"
        value={changes.height ?? track.options?.height ?? ""}
        onChange={e => set({ height: Number(e.target.value) })} /></label>
      <label className="co-check"><input type="checkbox" checked={changes.flip ?? !!track.flip}
        onChange={e => set({ flip: e.target.checked })} /> Flip</label>
    </div>
    {modes && <label>Display mode<select value={changes.displayMode ?? track.options?.displayMode ?? ""}
      onChange={e => set({ displayMode: e.target.value })}>
      <option value="" disabled>Default</option>
      {modes.map(mode => <option key={mode} value={mode}>{mode}</option>)}
    </select></label>}
    {track.url && <p className="break-all">{track.url}</p>}
    <div><button className="co-btn primary" disabled={!Object.keys(changes).length}>Apply changes</button>
      <button type="button" className="co-btn" onClick={close}>Cancel</button></div>
  </form>;
}

export default function SharedTracks({ view, submit, busy }: { view: LiveView; submit: Submit; busy: boolean }) {
  const [editing, setEditing] = useState<number | "add" | null>(null);
  const [deleting, setDeleting] = useState<SharedTrack | null>(null);
  const close = () => { setEditing(null); setDeleting(null); };
  return <fieldset className="co-tracks" disabled={busy}>
    <div className="co-section">
      <strong>Tracks ({view.tracks.length})</strong>
      <button type="button" className="co-btn primary" onClick={() => { close(); setEditing("add"); }}>Add track</button>
    </div>
    {editing === "add" && <AddTrack submit={submit} close={close} />}
    <p className="co-help">Changes here are shared. Right-click settings in the browser are local.</p>
    <ol>{view.tracks.map((track, index, tracks) => {
      const id = Number(track.id);
      const move = (before: number | null) => void submit({ action: "move", id, before });
      return <li key={id}>
        <div className="co-row">
          <button type="button" className="co-name" aria-expanded={editing === id} aria-label={"Edit " + label(track)}
            onClick={() => { setEditing(editing === id ? null : id); setDeleting(null); }}>
            <AdjustmentsHorizontalIcon className="size-4 shrink-0" />
            <span>{label(track)}<small>{track.type}{track.flip ? " · Flipped" : ""}</small></span>
          </button>
          <button type="button" className="co-icon" title="Move up" disabled={index === 0}
            onClick={() => move(Number(tracks[index - 1].id))}><ArrowUpIcon /></button>
          <button type="button" className="co-icon" title="Move down" disabled={index === tracks.length - 1}
            onClick={() => move(tracks[index + 2] ? Number(tracks[index + 2].id) : null)}><ArrowDownIcon /></button>
          <button type="button" className="co-icon danger" title="Remove" onClick={() => { setDeleting(track); setEditing(null); }}>
            <TrashIcon /></button>
        </div>
        {editing === id && <TrackSettings id={id} view={view} submit={submit} close={close} />}
        {deleting?.id === id && <div className="co-form"><p>Remove {label(track)} for everyone?</p><div>
          <button className="co-btn danger" onClick={async () => {
            if (await submit({ action: "delete", id }, { ...view, tracks: [deleting] })) close();
          }}>Remove track</button>
          <button className="co-btn" onClick={close}>Cancel</button></div>
        </div>}
      </li>;
    })}</ol>
  </fieldset>;
}
