import { useEffect, useRef, useState } from "react";
import { useStore } from "react-redux";
import { ArrowDownTrayIcon, ArrowUpTrayIcon, CheckCircleIcon } from "@heroicons/react/16/solid";
import { isPortableTrack } from "wuepgg3-track/src/models/portableTrack";
import { restoreLocalSessions, type AppStore } from "@/lib/redux/createStore";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectVisibleSessions } from "@/lib/redux/sessionDeletion";
import { type BrowserSession, selectCurrentSessionId, selectSessions } from "@/lib/redux/slices/browserSlice";
import { downloadSessionBackup, prepareSessionRestore, readSessionBackup } from "@/lib/sessionBackup";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import PanelDialog from "../ui/panel/PanelDialog";
import SessionStorage from "./SessionStorage";
import "./sessionBackup.css";

type Props = { restore: boolean; selectedIds?: string[]; close: () => void };

export default function SessionBackup({ restore, storage, selectedIds, close }: Props & { storage?: boolean }) {
  const [tab, setTab] = useState(storage ? "Storage" : restore ? "Restore" : "Back up");
  const [working, setWorking] = useState(false);
  const managing = tab === "Storage";
  const props = { selectedIds, working, setWorking, close };
  return (
    <PanelDialog title={managing ? "Session storage" : "Session backup"}
      closeLabel={managing ? "Close storage" : "Close backup"} onClose={close}
      className="eg-backup" width="34rem">
      <div className="eg-tab-strip flex border-b" role="group" aria-label="Backup action">
        {["Back up", "Restore", "Storage"].map(name => (
          <button key={name} type="button" aria-pressed={tab === name} disabled={working}
            onClick={() => setTab(name)}>{name}</button>
        ))}
      </div>
      {managing ? <SessionStorage {...props} /> :
        <BackupForm key={tab} restore={tab === "Restore"} {...props} />}
    </PanelDialog>
  );
}

function BackupForm({ restore, selectedIds, working, setWorking, close }: Props & {
  working: boolean; setWorking: (value: boolean) => void;
}) {
  const store = useStore() as AppStore;
  const dispatch = useAppDispatch();
  const current = useAppSelector(selectCurrentSessionId);
  const library = useAppSelector(selectVisibleSessions);
  const [archive, setArchive] = useState<{ name: string; rows: BrowserSession[] }>();
  const rows = restore ? archive?.rows ?? [] : [...library].sort((a, b) => b.updatedAt - a.updatedAt);
  const [selection, setSelection] = useState(() =>
    new Set(!restore && selectedIds?.length ? selectedIds : rows.map(row => row.id)));
  const selected = rows.filter(row => selection.has(row.id));
  const local = selected.some(row => row.tracks.some(track => !isPortableTrack(track)));
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(true);
  useEffect(() => {
    active.current = true;
    return () => { active.current = false; };
  }, []);

  function select(ids: string[]) {
    setSelection(new Set(ids));
    setMessage("");
    setError("");
  }

  async function run(action: () => Promise<void>) {
    if (working) return;
    setWorking(true);
    setError("");
    setMessage("");
    try {
      await action();
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Check your backup file and try again.");
    } finally {
      if (active.current) setWorking(false);
    }
  }

  function preview(file?: File) {
    if (!file) return;
    void run(async () => {
      setArchive(undefined);
      const views = await readSessionBackup(file);
      setArchive({ name: file.name, rows: views });
      select(views.map(row => row.id));
    });
  }

  async function submit() {
    if (!restore) {
      await downloadSessionBackup(selected, () => active.current);
      if (!active.current) return;
      setMessage("Download started. Keep the ZIP in a private location.");
      return;
    }
    const copies = await prepareSessionRestore(dispatch, selected, selectSessions(store.getState()));
    if (!active.current) return;
    await restoreLocalSessions(store, copies);
    setArchive(undefined);
    setMessage(copies.length === 1
      ? "Restored 1 session. Look for “" + copies[0].title + "” in your local session list."
      : "Restored " + copies.length + " sessions. Open the copies from your local session list.");
  }

  return (
    <div className="eg-panel-section" aria-busy={working}>
      <p>{restore
        ? "Select sessions to restore as new local copies. Your current view and existing sessions stay unchanged."
        : "Choose local sessions to save together. The ZIP includes track URLs and settings. Keep it private."}</p>
      {restore && (
        <>
          <input type="file" hidden ref={input} accept=".zip" disabled={working} onChange={event => {
            preview(event.target.files?.[0]);
            event.target.value = "";
          }} />
          <button className="eg-backup-file" type="button" disabled={working}
            onClick={() => input.current?.click()}
            onDragOver={event => event.preventDefault()}
            onDrop={event => {
              event.preventDefault();
              event.stopPropagation();
              preview(event.dataTransfer.files[0]);
            }}>
            <ArrowUpTrayIcon width={17} aria-hidden="true" />
            {archive ? <><span className="truncate">{archive.name}</span> <span className="shrink-0">Change file</span></>
              : "Choose or drop a session backup ZIP"}
          </button>
        </>
      )}
      {rows.length > 0 ? (
        <div className="eg-backup-list">
          <label className="eg-backup-all">
            <input type="checkbox" aria-label="Select all sessions" disabled={working}
              ref={node => { if (node) node.indeterminate = !!selected.length && selected.length < rows.length; }}
              checked={selected.length === rows.length}
              onChange={event => select(event.target.checked ? rows.map(row => row.id) : [])} />
            Select all
            <span className="ml-auto eg-panel-note">{selected.length} of {rows.length} selected</span>
          </label>
          <div className="eg-backup-rows">
            {rows.map(row => (
              <label key={row.id}>
                <input type="checkbox" checked={selection.has(row.id)} disabled={working}
                  onChange={event => select(event.target.checked ? [...selection, row.id] :
                    [...selection].filter(id => id !== row.id))} />
                <span className="min-w-0">
                  <strong>{row.title || row.genomeId}</strong>
                  {!restore && row.id === current && <span className="eg-session-badge ml-2">Current</span>}
                  <span className="eg-panel-note block text-xs">
                    {row.genomeId} · {sessionRegionLabel(sessionPosition(row))} · {row.tracks.length}
                    {row.tracks.length === 1 ? " track" : " tracks"}
                  </span>
                </span>
              </label>
            ))}
          </div>
        </div>
      ) : !restore && <p className="eg-panel-note">There are no local sessions to back up yet.</p>}
      {local && <p className="eg-panel-note">Local tracks keep their place. Reconnect the original files after restoring.</p>}
      {selected.some(row => row.customGenome) && (
        <p className="eg-panel-note">Save custom genomes separately. Install the matching genome before restoring.</p>
      )}
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      {message && <p role="status" className="eg-backup-success">
        <CheckCircleIcon width={17} aria-hidden="true" />{message}
      </p>}
      <div className="eg-backup-actions">
        <button type="button" className="eg-action eg-outline" onClick={close}>{message ? "Done" : "Cancel"}</button>
        {(!!rows.length || working) && (
          <button type="button" className="eg-action" disabled={working || !selected.length}
            onClick={() => void run(submit)}>
            {working ? "Working…" : restore ? "Restore (" + selected.length + ")" : (
              <><ArrowDownTrayIcon width={16} aria-hidden="true" /> Download ZIP</>
            )}
          </button>
        )}
      </div>
    </div>
  );
}
