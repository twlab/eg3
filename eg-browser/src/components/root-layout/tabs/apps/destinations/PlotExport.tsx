import { useState } from "react";
import { ArrowDownTrayIcon } from "@heroicons/react/24/outline";
import type { PlotFormat } from "./plotDownload";

interface Props {
  box: boolean;
  save: (format: PlotFormat, scale: number) => Promise<void>;
}

export default function PlotExport({ box, save }: Props) {
  const [scale, setScale] = useState(3);
  const [busy, setBusy] = useState<PlotFormat>();
  const [error, setError] = useState("");
  async function download(format: PlotFormat) {
    setBusy(format);
    setError("");
    try {
      await save(format, scale);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Couldn’t download this file. Try again or check browser permissions.");
    } finally {
      setBusy(undefined);
    }
  }
  const button = (format: PlotFormat) => (
    <button type="button" aria-label={"Download " + format.toUpperCase()} disabled={!!busy}
      onClick={() => void download(format)}>
      {format === "zip" && <ArrowDownTrayIcon width={15} aria-hidden />}
      {format.toUpperCase()}
    </button>
  );
  return <section className="eg-plot-export" aria-label="Export options">
    <div className="eg-plot-downloads">
      <div>
        <strong>Figure</strong>
        <div>{button("svg")}{button("png")}
          <select aria-label="PNG scale" value={scale} disabled={!!busy}
            onChange={event => setScale(Number(event.target.value))}>
            {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}× · {900 * n} × {600 * n}</option>)}
          </select>
        </div>
      </div>
      <div>
        <strong>Values</strong>
        <div>{button("tsv")}{button("csv")}</div>
      </div>
      <div>
        <strong>Analysis</strong>
        <div>{button("json")}{button("zip")}</div>
      </div>
    </div>
    <p>Reopen JSON with <strong>Open analysis</strong>. ZIP includes JSON, both figures, {box ? "values, box statistics" : "values"} and methods.</p>
    <p>Review all regions, track labels and public file URLs before sharing.</p>
    {busy && <p role="status">Preparing {busy.toUpperCase()}…</p>}
    {error && <p role="alert">{error}</p>}
  </section>;
}
