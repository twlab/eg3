import { useState } from "react";
import Button from "@/components/ui/button/Button";
import { projectFasta } from "@/lib/fastaReader";
import { fileSize } from "@/lib/fileSize";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { useLocalReference } from "@/lib/localReferences";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession } from "@/lib/redux/slices/browserSlice";
import { DNA, useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { trackGroups, type FileGroup } from "@/lib/rememberedFiles/tracks";
import { canLink, hasOriginal, MAX_COPY_BYTES, pickLink, type StoredFile, type StoredGroup } from "@/lib/rememberedFiles/storage";
import "./TrackImport.css";
import "./RememberLocalFiles.css";

type Attached = FileGroup & { label: string };
const info = (entry: StoredFile) => entry.kind === "copy" ? entry.file : entry;
function asCopies({ key, label, files }: Attached): StoredGroup {
  return { key, label, files: files.map(file => ({ kind: "copy", file })) };
}

export default function RememberLocalFiles() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const memory = useRememberedFiles();
  const { reference } = useLocalReference(session);
  const local = projectFasta(reference?.source);
  if (!session || !memory.enabled) return null;
  if (memory.restoring || memory.loading) return <p className="eg-import" role="status">Checking local files…</p>;
  if (memory.lookupError) return <div className="eg-import" role="alert">
    {memory.lookupError}
    <button type="button" className="eg-import-link" onClick={() => void memory.retry()}>Retry</button>
  </div>;
  const attached = trackGroups(session);
  if (local) attached.unshift({ key: DNA, label: "Reference DNA",
    files: [local.fasta, local.index, ...(local.gzi ? [local.gzi] : [])] });
  return <FileChoices key={memory.key + ":" + reference?.revision} attached={attached} />;
}

function FileChoices({ attached }: { attached: Attached[] }) {
  const memory = useRememberedFiles();
  const [draft, setDraft] = useState(() => new Map(memory.groups.map(group => [group.key, group])));
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const disabled = memory.busy || picking;
  const links = canLink() && attached.some(group => group.files.some(hasOriginal));
  const active = new Map(attached.map(group => [group.key, group]));
  const rows = new Map(memory.groups.map(group => [group.key, group]));
  for (const group of attached) rows.set(group.key, asCopies(group));
  const selected = [...draft.values()].filter(group => rows.has(group.key));
  const bytes = selected.flatMap(group => group.files).reduce((n, entry) =>
    n + (entry.kind === "copy" ? entry.file.size : 0), 0);
  const tooLarge = bytes > MAX_COPY_BYTES;

  function change(group: StoredGroup, checked = true) {
    setStatus("");
    setError("");
    const next = new Map(draft);
    if (checked) next.set(group.key, group);
    else next.delete(group.key);
    setDraft(next);
  }

  async function toggleLink(group: StoredGroup, i: number, file: File) {
    setPicking(true);
    setError("");
    setStatus("");
    try {
      const files = [...group.files];
      const entry = files[i].kind === "copy" ? await pickLink(file) : { kind: "copy" as const, file };
      if (entry) {
        files[i] = entry;
        change({ ...group, files });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : "Could not link this file.");
    } finally {
      setPicking(false);
    }
  }

  async function save(groups: StoredGroup[]) {
    setError("");
    setStatus("");
    const saved = await memory.save(groups);
    if (saved) {
      setDraft(new Map(saved.map(group => [group.key, group])));
      setStatus(groups.length ? "Saved on this device." : "Forgot the saved files.");
    }
  }

  return <div className="eg-import eg-remember">
    <p>Choose what to reopen when you refresh this session. Anyone using this browser profile can reopen saved files.
      Nothing is uploaded or included in shared links.</p>
    {rows.size === 0 ? <p className="eg-import-hint">Attach a FASTA in Fetch Sequence or add local tracks first.
      For a missing track, use Choose files in its row.</p> : <>
      <div className="eg-remember-list">
        {[...rows.values()].map(row => {
          const group = draft.get(row.key);
          const current = active.get(row.key);
          const issue = memory.issues.find(item => item.key === row.key);
          const different = group && current && (group.files.length !== current.files.length ||
            group.files.some((entry, i) => {
              const file = info(entry);
              const other = current.files[i];
              return file.name !== other.name || file.size !== other.size || file.lastModified !== other.lastModified;
            }));
          return <div className="eg-remember-group" key={row.key}>
            <label>
              <input type="checkbox" aria-label={row.label} checked={!!group} disabled={disabled}
                onChange={e => change(row, e.target.checked)} />
              <strong>{row.label}</strong>
              <span className="eg-import-hint">{fileSize((group ?? row).files.reduce((n, f) => n + info(f).size, 0))}</span>
            </label>
            {group && <div className="eg-remember-files">
              {group.files.map((entry, i) => <div key={i}>
                <span>{info(entry).name} <span className="eg-import-hint">· {entry.kind === "link" ? "Linked" : "Copy"}</span></span>
                {links && current && !different && hasOriginal(current.files[i]) &&
                  <button type="button" className="eg-import-link" disabled={disabled}
                    onClick={() => void toggleLink(group, i, current.files[i])}>
                    {entry.kind === "link" ? "Use copy" : "Link original"}
                  </button>}
              </div>)}
              {different && <p>The saved files differ from those in use.{" "}
                <button type="button" className="eg-import-link" disabled={disabled}
                  onClick={() => change(row)}>Replace with current files</button></p>}
              {!current && <p className="eg-import-hint">{issue?.message || "Saved, currently disconnected."}</p>}
            </div>}
          </div>;
        })}
      </div>
      <div>
        <strong>Copies in this browser · {fileSize(bytes)} of 256 MiB</strong>
        <p className="eg-import-hint">{links
          ? "For large files, use Link original and choose the same file again. Your browser may ask for read access after reopening."
          : canLink() ? "Files generated here or opened from a ZIP are saved as copies."
          : "This browser only supports copies here. Leave large files unchecked and reconnect them after refreshing."}</p>
        {tooLarge && <p className="eg-import-error" role="alert">Over the copy limit. {links ? "Link large files or choose fewer copies." : "Choose fewer files."}</p>}
      </div>
    </>}
    {memory.groups.length > 0 && <p className="eg-import-hint">Forgetting removes saved copies and links. Files already open stay available until you refresh.</p>}
    {(error || memory.error) && <p role="alert" className="eg-import-error">{error || memory.error}</p>}
    <div className="eg-import-actions">
      <span role="status">{memory.busy ? "Updating…" : status}</span>
      {memory.groups.length > 0 && <Button disabled={disabled} onClick={() => void save([])}>Forget all</Button>}
      <Button backgroundColor="tint" disabled={disabled || tooLarge || !selected.length}
        onClick={() => void save(selected)}>Remember selected</Button>
    </div>
  </div>;
}
