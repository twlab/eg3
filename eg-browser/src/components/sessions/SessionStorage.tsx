import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/16/solid";
import { useAppDispatch, useAppSelector } from "@/lib/redux/hooks";
import { selectVisibleSessions, stageSessionDeletion, undoSeconds } from "@/lib/redux/sessionDeletion";
import { selectCurrentSessionId } from "@/lib/redux/slices/browserSlice";
import { selectStorageFull } from "@/lib/redux/slices/utilitySlice";
import { sessionPosition, sessionRegionLabel } from "@/lib/sessionPosition";
import { downloadSessionBackup } from "@/lib/sessionBackup";
import { readRememberedUsage } from "@/lib/rememberedFiles/storage";
import { formatBytes, measureSessions, storageRows, storageTotals, type FileUsage, type StorageOrder } from "@/lib/sessionStorageUsage";

type Props = {
  selectedIds?: string[];
  working: boolean;
  setWorking: (busy: boolean) => void;
  close: () => void;
};

export default function SessionStorage({ selectedIds, working, setWorking, close }: Props) {
  const dispatch = useAppDispatch();
  const library = useAppSelector(selectVisibleSessions);
  const current = useAppSelector(selectCurrentSessionId);
  const full = useAppSelector(selectStorageFull);
  const records = useMemo(() => measureSessions(library), [library]);
  const [order, setOrder] = useState<StorageOrder>("records");
  const [usage, setUsage] = useState<{ records: typeof records; files?: FileUsage }>();
  const [selection, setSelection] = useState(() => new Set(selectedIds));
  const [review, setReview] = useState<typeof library>();
  const [downloaded, setDownloaded] = useState(false);
  const [error, setError] = useState("");
  const open = useRef(true);
  useEffect(() => {
    open.current = true;
    return () => { open.current = false; };
  }, []);

  useEffect(() => {
    let active = true;
    readRememberedUsage(records.map(row => row.key)).then(
      files => { if (active) setUsage({ records, files }); },
      () => { if (active) setUsage({ records }); },
    );
    return () => { active = false; };
  }, [records]);

  const ready = usage?.records === records;
  const files = ready ? usage.files : undefined;
  const rows = storageRows(records, files, order);
  const total = storageTotals(rows);
  const eligible = rows.filter(row => row.session.id !== current);
  const selected = eligible.filter(row => selection.has(row.session.id));
  const picked = storageTotals(selected);
  // A changed or newly active session requires a fresh confirmation.
  const confirming = !!selected.length && review?.length === selected.length &&
    selected.every((row, i) => row.session === review[i]);
  const disabled = working || !selected.length;
  const fileSize = (bytes: number) => files ? formatBytes(bytes) : ready ? "Unavailable" : "Checking…";

  function select(next: Set<string>) {
    setSelection(next);
    setReview(undefined);
    setDownloaded(false);
    setError("");
  }

  function remove() {
    if (!confirming) {
      setReview(selected.map(row => row.session));
      return;
    }
    dispatch(stageSessionDeletion(selected.map(row => row.session.id)));
    close();
  }

  async function download() {
    setWorking(true);
    setError("");
    setDownloaded(false);
    try {
      await downloadSessionBackup(selected.map(row => row.session), () => open.current);
      setDownloaded(true);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not create the ZIP.");
    } finally {
      if (open.current) setWorking(false);
    }
  }

  return (
    <div className="eg-panel-section eg-storage" aria-busy={working}>
      <div className="eg-storage-totals">
        <div><span>Session records (est.)</span><strong>{formatBytes(total.records)}</strong></div>
        <div><span>File copies</span><strong>{fileSize(total.copies)}</strong></div>
      </div>
      {full && <p role="alert">Recent edits may be unsaved. Choose the Back up tab to include your current view before leaving this page.</p>}
      <p className="eg-panel-note">Record sizes include views and settings. File copies use separate storage.
        {!!total.links && " Linked files stay on disk and don’t count toward copies."}</p>
      {rows.length ? (
        <div className="eg-backup-list">
          <div className="eg-backup-all eg-storage-controls">
            <label>
              <input type="checkbox" aria-label="Select all inactive sessions" disabled={working || !eligible.length}
                ref={node => { if (node) node.indeterminate = !!selected.length && selected.length < eligible.length; }}
                checked={!!eligible.length && selected.length === eligible.length}
                onChange={event => select(new Set(event.target.checked ? eligible.map(row => row.session.id) : []))} />
              Select all
            </label>
            <select aria-label="Sort sessions by" value={order} disabled={working}
              onChange={event => { setOrder(event.target.value as StorageOrder); setReview(undefined); }}>
              <option value="records">Largest records</option>
              <option value="copies" disabled={!files}>Largest copies</option>
              <option value="oldest">Oldest edits first</option>
            </select>
          </div>
          <div className="eg-backup-rows">
            {rows.map(({ session, key, bytes, files: saved }) => {
              const active = session.id === current;
              const checked = !active && selection.has(session.id);
              return (
                <label key={key} className={checked ? "is-selected" : ""}>
                  <input type="checkbox" checked={checked} disabled={active || working} onChange={event => {
                    const next = new Set(selection);
                    if (event.target.checked) next.add(session.id);
                    else next.delete(session.id);
                    select(next);
                  }} />
                  <span className="min-w-0">
                    <strong>{session.title || session.genomeId}</strong>
                    {active && <span className="eg-session-badge ml-2">Current</span>}
                    <span className="eg-panel-note block text-xs">
                      {session.genomeId} · {session.tracks.length} {session.tracks.length === 1 ? "track" : "tracks"}
                      {" · "}<time title={new Date(session.updatedAt).toLocaleString()}>{new Date(session.updatedAt).toLocaleDateString()}</time>
                      {!!saved?.links && " · " + saved.links + " linked"}
                    </span>
                    <span className="eg-panel-note block text-xs">{sessionRegionLabel(sessionPosition(session))}</span>
                  </span>
                  <span className="eg-storage-size">
                    <strong>{formatBytes(bytes)}</strong>
                    {!!saved?.copies && <span className="eg-panel-note block text-xs">+ {formatBytes(saved.bytes)} files</span>}
                  </span>
                </label>
              );
            })}
          </div>
        </div>
      ) : <p>No sessions on this device.</p>}
      {!!rows.length && <div role="status" className="eg-storage-selection">
        {selected.length ? <><strong>{selected.length} selected</strong> · {formatBytes(picked.records)} records
          {!!picked.copies && " + " + formatBytes(picked.copies) + " files"}</>
          : eligible.length ? "Select sessions to back up or delete." : "The current session is protected from deletion."}
      </div>}
      {confirming ? (
        <p role="alert">Delete the selected sessions and their file copies from this device?
          Original files and online sessions stay intact. You have {undoSeconds} seconds to undo.</p>
      ) : (
        <p className="eg-panel-note">The ZIP includes track URLs and settings. Keep it private and save local files and custom genomes separately.</p>
      )}
      {error && <p role="alert" className="text-red-700 dark:text-red-300">{error}</p>}
      {downloaded && !confirming && <p role="status" className="eg-backup-success">Download started. Check the ZIP before deleting.</p>}
      <div className="eg-backup-actions">
        {confirming ? (
          <button type="button" className="eg-action eg-outline" onClick={() => setReview(undefined)}>Cancel</button>
        ) : (
          <button type="button" className="eg-action" disabled={disabled} onClick={download}>
            <ArrowDownTrayIcon width={16} aria-hidden="true" /> {working ? "Working…" : "Download ZIP"}
          </button>
        )}
        <button type="button" className={"eg-action eg-session-danger " + (confirming ? "is-confirming" : "eg-outline")}
          disabled={disabled} onClick={remove}>
          {confirming ? "Confirm delete" : "Delete"} ({selected.length})
        </button>
      </div>
    </div>
  );
}
