import { useState, type FormEvent } from "react";
import { useStore } from "react-redux";
import { chooseLegacyView, legacyAvailable, legacyChoices, openLegacyBundle } from "@/lib/legacyBundles";
import { sessionMessage } from "@/lib/onlineSessions";
import type { RootState } from "@/lib/redux/createStore";
import { useAppDispatch } from "@/lib/redux/hooks";
import { button, danger, field } from "./SharingPanel";

export function LegacyBundleInput() {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [id, setId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  if (!legacyAvailable()) return null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !id.trim()) return;
    setBusy(true);
    setError("");
    try {
      await openLegacyBundle(dispatch, store.getState, id.trim());
      setId("");
    } catch (error) {
      setError(sessionMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return <details className="w-full py-2 text-sm">
    <summary className="cursor-pointer font-medium">Open legacy bundle</summary>
    <form className="mt-2 flex flex-wrap items-center gap-2" onSubmit={submit}>
      <input aria-label="Legacy bundle ID" placeholder="Legacy bundle ID" autoComplete="off"
        className={field + " min-w-0 flex-1"} value={id} disabled={busy}
        onChange={event => setId(event.target.value)} />
      <button type="submit" className={button} disabled={!id.trim() || busy}>{busy ? "Opening…" : "Open"}</button>
    </form>
    {error && <p role="alert" className={danger}>{error}</p>}
  </details>;
}

export function LegacyBundleSelect({ localId }: { localId: string }) {
  const dispatch = useAppDispatch();
  const store = useStore<RootState>();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const options = legacyChoices(localId);
  if (!options || options.labels.length < 2) return null;
  async function choose(index: number) {
    setBusy(true);
    setError("");
    try {
      await chooseLegacyView(dispatch, store.getState, index);
    } catch (error) {
      setError(sessionMessage(error));
    } finally {
      setBusy(false);
    }
  }
  return <div>
    <label className="flex flex-wrap items-center gap-2 text-sm">Legacy bundle
      <select className={field + " min-w-0 flex-1"} aria-label="Legacy bundle" disabled={busy}
        value={options.index} onChange={event => void choose(Number(event.target.value))}>
        {options.labels.map((label, index) => <option key={index} value={index}>{label}</option>)}
      </select>
    </label>
    <p className="mt-1 text-xs">Each view opens as a separate local copy. Saving leaves the original bundle unchanged.</p>
    {error && <p role="alert" className={danger}>{error}</p>}
  </div>;
}
