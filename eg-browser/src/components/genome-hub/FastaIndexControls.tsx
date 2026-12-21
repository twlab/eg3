import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import type { IndexProgress } from "@/lib/fastaReader";
import { fileSize } from "@/lib/fileSize";
import "./fastaIndexControls.css";

export function FastaScan({ progress, cancel }: { progress: IndexProgress; cancel: () => void }) {
  const { bytes, total } = progress;
  const percent = total ? Math.floor(bytes / total * 100) : 0;
  return <div className="eg-fasta-task">
    <div>
      <strong>Indexing FASTA · {percent}%</strong>
      <progress aria-label="Indexing FASTA" value={bytes} max={total || 1} />
      <p>{fileSize(bytes)} of {fileSize(total)} · Reading on this device</p>
    </div>
    <button type="button" className="eg-action eg-outline" onClick={cancel}>Cancel</button>
  </div>;
}

export function FastaIndexDownload({ index }: { index: File }) {
  function download() {
    const link = document.createElement("a");
    link.href = URL.createObjectURL(index);
    link.download = index.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  return <div className="eg-fasta-task">
    <div>
      <strong>{index.name}</strong>
      <p>Next time, select this index with the same FASTA to skip the scan.</p>
    </div>
    <button type="button" className="eg-action eg-outline" onClick={download}>
      <ArrowDownTrayIcon aria-hidden />Download .fai
    </button>
  </div>;
}
