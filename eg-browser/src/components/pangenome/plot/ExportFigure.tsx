import { useLayoutEffect, useRef, useState } from "react";
import { ArrowDownTrayIcon, XMarkIcon } from "@heroicons/react/24/outline";
import { downloadFigure, pngIssue, type Figure } from "../../../lib/figureDownload";
import "../ShareView.css";
import "./ExportFigure.css";

interface Props {
  capture: (trigger: HTMLButtonElement) => Figure;
  filename: string;
}

type Snapshot = { figure: Figure; filename: string } | { error: string };

function ExportDialog({ snapshot, close }: { snapshot: Snapshot; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const preview = useRef<HTMLImageElement>(null);
  const figure = "figure" in snapshot ? snapshot.figure : undefined;
  const [scale, setScale] = useState(() => figure && !pngIssue(figure, 2) ? 2 : 1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const issue = figure && pngIssue(figure, scale);

  useLayoutEffect(() => {
    const node = dialog.current!;
    const url = figure && URL.createObjectURL(new Blob([figure.svg], { type: "image/svg+xml;charset=utf-8" }));
    if (url) preview.current!.src = url;
    node.showModal();
    return () => {
      node.close();
      if (url) URL.revokeObjectURL(url);
    };
  }, [figure]);

  async function download(format: "svg" | "png") {
    if (!("figure" in snapshot)) return;
    setError("");
    setBusy(true);
    try {
      await downloadFigure(snapshot.figure, format, snapshot.filename, scale);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Unable to download this figure. Try again.");
    } finally {
      setBusy(false);
    }
  }

  return <dialog ref={dialog} className="eg-graph-share eg-figure-dialog" aria-label="Export figure" onCancel={close}>
    <div className="eg-share-heading">
      <ArrowDownTrayIcon width={18} aria-hidden /><strong>Export figure</strong>
      <button type="button" className="eg-panel-icon" aria-label="Close dialog" onClick={close}>
        <XMarkIcon width={17} aria-hidden />
      </button>
    </div>
    {figure && <>
      <div className="eg-figure-preview">
        <img ref={preview} width={figure.width} height={figure.height} alt="Pangenome comparison preview"
          onError={() => setError("The preview could not load. Close this dialog and try again.")} />
      </div>
      <div className="eg-figure-options">
        <p>SVG keeps text and paths editable.</p>
        <button type="button" className="eg-graph-button primary" disabled={busy}
          onClick={() => download("svg")}>Download SVG</button>
      </div>
      <div className="eg-figure-options">
        <label>PNG scale
          <select aria-label="PNG scale" value={scale} disabled={busy}
            onChange={e => { setError(""); setScale(Number(e.target.value)); }}>
            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}×</option>)}
          </select>
        </label>
        <p aria-live="polite">{Math.round(figure.width * scale)} × {Math.round(figure.height * scale)} px</p>
        <button type="button" className="eg-graph-button" disabled={busy || !!issue}
          onClick={() => download("png")}>Download PNG</button>
      </div>
      {issue && <p role="alert">{issue}</p>}
      {error && <p role="alert">{error}</p>}
    </>}
    {"error" in snapshot && <p role="alert">{snapshot.error}</p>}
  </dialog>;
}

export default function ExportFigure({ capture, filename }: Props) {
  const [snapshot, setSnapshot] = useState<Snapshot>();
  function open(trigger: HTMLButtonElement) {
    try {
      setSnapshot({ figure: capture(trigger), filename });
    } catch (e) {
      setSnapshot({ error: e instanceof Error ? e.message : "Unable to capture this comparison. Try again." });
    }
  }
  return <>
    <button type="button" className="eg-graph-button eg-figure-open" aria-haspopup="dialog"
      onClick={e => open(e.currentTarget)}>
      <ArrowDownTrayIcon width={15} aria-hidden />Export figure
    </button>
    {snapshot && <ExportDialog snapshot={snapshot} close={() => setSnapshot(undefined)} />}
  </>;
}
