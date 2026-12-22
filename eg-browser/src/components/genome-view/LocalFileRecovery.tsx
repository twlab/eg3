import { useEffect, useRef, useState } from "react";
import type { IGenome, ITrackModel } from "wuepgg3-track";
import { useAnnotationBuilder } from "@/lib/annotationBuilder/useAnnotationBuilder";
import { copyOnly } from "@/lib/rememberedFiles/storage";
import { useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { expectedTrackFiles, isAnnotationSelection, reselectTrackFiles } from "@/lib/rememberedFiles/reselect";
import "./LocalFileRecovery.css";

type Chromosomes = IGenome["chromosomes"];

export function LocalFileRecovery({ id, chromosomes }: { id: string; chromosomes: Chromosomes }) {
  const memory = useRememberedFiles();
  const row = memory.missing.get(id);
  if (!row) return <span>Reopen the local track in Tracks → Local Tracks.</span>;
  // A conversion in flight belongs to this session and this missing track.
  // Unmounting its controls stops the worker if either changes.
  return <RecoveryControls key={JSON.stringify([memory.key, row.key])}
    row={row} memory={memory} chromosomes={chromosomes} />;
}

function RecoveryControls({ row, memory, chromosomes }: {
  row: { key: string; track: ITrackModel };
  memory: ReturnType<typeof useRememberedFiles>;
  chromosomes: Chromosomes;
}) {
  const { key, track } = row;
  const issue = memory.issues.find(item => item.key === key);
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const { choose, progress, result, error: buildError } = useAnnotationBuilder();
  const [accepted, setAccepted] = useState(false);
  const review = result && !result.issue && result.warnings.length > 0 && !accepted;

  function failed(e: unknown) {
    setError(e instanceof Error ? e.message : "Choose the matching files again.");
  }

  useEffect(() => {
    if (!result || review) return;
    // Release the input and ZIP. Only the three generated files go back to
    // the original track, using the same session-only path as manual recovery.
    choose();
    if (result.issue) setError(result.issue);
    else void memory.reattach({ key, files: result.files.map(copyOnly) }).catch(failed);
  }, [result, review, key, choose, memory]);

  async function select(files: File[]) {
    if (!files.length) return;
    setError("");
    setAccepted(false);
    if (isAnnotationSelection(track, files)) {
      choose(files[0], chromosomes);
      return;
    }
    try {
      choose();
      await memory.reattach({ key, files: reselectTrackFiles(track, files) });
    } catch (e) {
      failed(e);
    }
  }

  return <div className="eg-file-recovery">
    {progress || review ? <>
      <div role="status">{progress || result?.warnings.join(" ")}</div>
      <div className="eg-recovery-actions">
        <button type="button" onClick={() => choose()}>Cancel</button>
        {review && <button type="button" disabled={memory.busy} onClick={() => setAccepted(true)}>Use track</button>}
      </div>
    </> : <>
      <div role="alert">
        <strong>{issue?.message || "Local file disconnected."}</strong>{" "}
        {error || buildError || memory.error || expectedTrackFiles(track)}
        {issue && " Choosing new files forgets the previous selection."}
      </div>
      <div className="eg-recovery-actions">
        {issue?.handle && <button type="button" disabled={memory.busy}
          onClick={() => void memory.retry(issue)}>Reconnect</button>}
        <input ref={input} hidden type="file" multiple={Array.isArray(track.files) && track.files.length > 1}
          onChange={e => {
            void select(Array.from(e.target.files ?? []));
            e.target.value = "";
          }} />
        <button type="button" disabled={memory.busy} onClick={() => input.current?.click()}>Choose files</button>
      </div>
    </>}
  </div>;
}
