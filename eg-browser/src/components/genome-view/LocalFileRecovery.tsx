import { useRef, useState } from "react";
import { useRememberedFiles } from "@/lib/rememberedFiles/useFileMemory";
import { expectedTrackFiles, reselectTrackFiles } from "@/lib/rememberedFiles/reselect";
import "./LocalFileRecovery.css";

export function LocalFileRecovery({ id }: { id: string }) {
  const memory = useRememberedFiles();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState("");
  const row = memory.missing.get(id);
  if (!row) return <span>Reopen the local track in Tracks → Local Tracks.</span>;
  const { key, track } = row;
  const issue = memory.issues.find(item => item.key === key);

  async function choose(files: File[]) {
    if (!files.length) return;
    try {
      setError("");
      await memory.reattach({ key, files: reselectTrackFiles(track, files) });
    } catch (e) {
      setError(e instanceof Error ? e.message : "Choose the matching files again.");
    }
  }

  return <div className="eg-file-recovery">
    <div role="alert">
      <strong>{issue?.message || "Local file disconnected."}</strong>{" "}
      {error || memory.error || expectedTrackFiles(track)}
      {issue && " Choosing new files forgets the previous selection."}
    </div>
    {issue?.handle && <button type="button" disabled={memory.busy}
      onClick={() => void memory.retry(issue)}>Reconnect</button>}
    <input ref={input} hidden type="file" multiple={Array.isArray(track.files) && track.files.length > 1}
      onChange={e => {
        void choose(Array.from(e.target.files ?? []));
        e.target.value = "";
      }} />
    <button type="button" disabled={memory.busy} onClick={() => input.current?.click()}>Choose files</button>
  </div>;
}
