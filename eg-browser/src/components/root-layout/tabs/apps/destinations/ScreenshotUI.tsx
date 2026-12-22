import { useEffect, useMemo, useState } from "react";
import { ArrowDownTrayIcon, ArrowPathIcon, ChevronDownIcon } from "@heroicons/react/24/outline";
import { downloadFigure, figureName, pdfIssue, pngIssue, type Figure } from "@/lib/figureDownload";
import FigureRows, { type Capture } from "./FigureRows";
import { buildFigureRecord, figureLinks, recordName } from "./figureRecord";
import { composeFigure, locationText, type Row, type Snapshot, type Styling } from "./figureSvg";
import "./AppForms.css";
import "./Screenshot.css";

function Preview({ figure, transparent }: { figure: Figure; transparent: boolean }) {
  const [zoom, setZoom] = useState(false);
  const [url, setUrl] = useState("");
  useEffect(() => {
    const src = URL.createObjectURL(new Blob([figure.svg], { type: "image/svg+xml" }));
    setUrl(src);
    return () => URL.revokeObjectURL(src);
  }, [figure]);
  return (
    <div className="eg-figure-preview">
      <div className="eg-app-row">
        <strong>Preview</strong>
        <span>{figure.width} × {figure.height} px</span>
        <div role="group" aria-label="Preview size" className="eg-figure-zoom">
          <button aria-pressed={!zoom} onClick={() => setZoom(false)}>Fit width</button>
          <button aria-pressed={zoom} onClick={() => setZoom(true)}>100%</button>
        </div>
      </div>
      <div className="eg-app-preview">
        {url && <img alt="Figure preview" src={url} className={transparent ? "eg-figure-grid" : ""}
          style={{ width: zoom ? figure.width : "100%", maxWidth: zoom ? "none" : figure.width }} />}
      </div>
    </div>
  );
}

function TrackPicker({ rows, excluded, change }: {
  rows: Row[];
  excluded: Set<string>;
  change: (ids: Set<string>) => void;
}) {
  return (
    <details className="eg-figure-tracks">
      <summary>Tracks ({rows.filter(row => !excluded.has(row.id)).length} of {rows.length})
        <ChevronDownIcon width={14} aria-hidden="true" /></summary>
      <div className="eg-app-row">
        <button className="eg-panel-link" onClick={() => change(new Set())}>All</button>
        <button className="eg-panel-link" onClick={() => change(new Set(rows.map(row => row.id)))}>None</button>
        {rows.some(row => row.selected) && (
          <button className="eg-panel-link" onClick={() => change(new Set(rows.filter(row => !row.selected).map(row => row.id)))}>
            Use browser selection
          </button>
        )}
      </div>
      <div className="eg-figure-choices">
        {rows.map(row => (
          <label key={row.id}>
            <input type="checkbox" checked={!excluded.has(row.id)} onChange={event => {
              const next = new Set(excluded);
              if (event.target.checked) next.delete(row.id);
              else next.add(row.id);
              change(next);
            }} />
            {row.label}
          </label>
        ))}
      </div>
    </details>
  );
}

export default function ScreenshotUI({ snapshot, otherRows, empty, darkTheme, retake }: {
  snapshot: Snapshot | null;
  otherRows: string[];
  empty: boolean;
  darkTheme: boolean;
  retake: () => void;
}) {
  const [capture, setCapture] = useState<Capture>();
  const [style, setStyle] = useState<Styling>({
    title: "", background: darkTheme ? "Dark" : "White", fontSize: 12, labelWidth: 0,
    coordinates: true, dividers: true, highlights: true, metadata: true, colorKey: false,
  });
  const [excluded, setExcluded] = useState(new Set<string>());
  const [scale, setScale] = useState(2);
  const [withRecord, setWithRecord] = useState(false);
  const [approvedLinks, setApprovedLinks] = useState<string[]>([]);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const ready = capture && capture.snapshot === snapshot;
  const figure = useMemo(() => {
    if (!capture || capture.snapshot !== snapshot) return null;
    const rows = capture.rows.filter(row => !excluded.has(row.id));
    return rows.length ? composeFigure(snapshot, rows, style) : null;
  }, [capture, snapshot, excluded, style]);
  const links = useMemo(() => withRecord && snapshot && figure ? figureLinks(snapshot, figure) : [],
    [withRecord, snapshot, figure]);
  const pdfWarning = figure ? pdfIssue(figure) : "";
  const pngWarning = figure ? pngIssue(figure, scale) : "";
  const skipped = ready ? capture.skipped : [];
  const hasKey = style.metadata && capture?.rows.some(row =>
    !excluded.has(row.id) && row.metadata.some(cell => cell.value));

  async function save(format: "svg" | "pdf" | "png") {
    if (!snapshot || !figure || busy) return;
    setBusy(format);
    setError("");
    try {
      const stem = withRecord ? recordName(snapshot, style.title) : figureName(snapshot.genome, snapshot.region, style.title);
      const record = withRecord
        ? buildFigureRecord(snapshot, figure, style, stem, format, scale, approvedLinks)
        : undefined;
      await downloadFigure(figure, format, stem, scale, record);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save the figure. Please try again.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="eg-app-form eg-figure">
      {snapshot && !ready && <FigureRows snapshot={snapshot} onReady={setCapture} />}
      <div className="eg-app-heading">
        <strong>{snapshot && locationText(snapshot) || "Current view"}</strong>
        <button className="eg-figure-retake" disabled={!!busy || (!ready && !empty)} onClick={() => {
          setError("");
          setApprovedLinks([]);
          setCapture(undefined);
          retake();
        }}>
          <ArrowPathIcon width={15} aria-hidden="true" /> Retake Screenshot
        </button>
      </div>
      {otherRows.length > 0 && (
        <div role="status" className="eg-figure-warning">
          <strong>Outside this figure</strong> · {otherRows.join(", ")}.
          {" "}Screenshot includes static tracks only.
        </div>
      )}
      {skipped.length > 0 && (
        <div role="status" className="eg-figure-warning">
          <strong>Omitted ({skipped.length})</strong> {skipped.join(", ")}.
          {" "}Check for loading or track errors and retake. Some tracks have no SVG view.
        </div>
      )}
      {ready && capture.rows.length > 0 ? (
        <>
          <div className="eg-panel-section">
            <div className="eg-figure-fields">
              <label className="eg-app-field">Figure title
                <input type="text" placeholder="Optional" maxLength={180} value={style.title}
                  onChange={event => setStyle({ ...style, title: event.target.value })} />
              </label>
              <label className="eg-app-field">Label size
                <select value={style.fontSize} onChange={event => setStyle({ ...style, fontSize: Number(event.target.value) })}>
                  {[9, 10, 12, 14, 16, 18].map(size => <option key={size} value={size}>{size} px</option>)}
                </select>
              </label>
              <label className="eg-app-field">Label width
                <select value={style.labelWidth} onChange={event => setStyle({ ...style, labelWidth: Number(event.target.value) })}>
                  <option value={0}>As shown</option>
                  {[100, 120, 160, 200, 260, 320].map(width => <option key={width} value={width}>{width} px</option>)}
                </select>
              </label>
              <label className="eg-app-field">Background
                <select value={style.background}
                  onChange={event => setStyle({ ...style, background: event.target.value as Styling["background"] })}>
                  <option>White</option><option>Transparent</option><option>Dark</option>
                </select>
              </label>
            </div>
            <div className="eg-app-row eg-figure-options">
              <TrackPicker rows={capture.rows} excluded={excluded} change={ids => {
                setApprovedLinks([]);
                setExcluded(ids);
              }} />
              {([["coordinates", "Coordinates"], ["dividers", "Row dividers"], ["highlights", "Highlights"]] as const)
                .map(([key, name]) => key === "highlights" && !snapshot?.highlights.length ? null : (
                  <label key={key}>
                    <input type="checkbox" checked={style[key]}
                      onChange={event => setStyle({ ...style, [key]: event.target.checked })} />{name}
                  </label>
                ))}
              {capture.rows[0].metadata.length > 0 && (
                <>
                  <label>
                    <input type="checkbox" checked={style.metadata}
                      onChange={event => setStyle({ ...style, metadata: event.target.checked })} />Metadata
                  </label>
                  <label>
                    <input type="checkbox" checked={!!hasKey && style.colorKey} disabled={!hasKey}
                      onChange={event => setStyle({ ...style, colorKey: event.target.checked })} />Color key
                  </label>
                </>
              )}
            </div>
          </div>
          {figure ? (
            <>
              <div className="eg-figure-record">
                <div className="eg-app-row eg-figure-options">
                  <label>
                    <input type="checkbox" checked={withRecord} onChange={event => {
                      setWithRecord(event.target.checked);
                      setApprovedLinks([]);
                    }} />Include figure record (ZIP)
                  </label>
                  {links.length > 0 && (
                    <label>
                      <input type="checkbox" checked={!!approvedLinks.length}
                        onChange={event => setApprovedLinks(event.target.checked ? links : [])} />
                      Include public file URLs ({links.length})
                    </label>
                  )}
                </div>
                {withRecord && (
                  <div className="eg-figure-note">
                    The JSON includes coordinates even when hidden, track labels, source IDs, visible metadata and settings.
                    Check labels for private filenames.
                    {approvedLinks.length > 0 && (
                      <>
                        {" "}Check that these links are public before sharing.
                        <ul aria-label="File URLs included in the record">
                          {approvedLinks.map(url => <li key={url}>{url}</li>)}
                        </ul>
                      </>
                    )}
                  </div>
                )}
              </div>
              <div className="eg-app-row eg-figure-downloads">
                <button className="eg-action" disabled={!!busy} onClick={() => save("svg")}>
                  <ArrowDownTrayIcon width={16} aria-hidden="true" />Download SVG
                </button>
                <button className="eg-action eg-outline" disabled={!!busy || !!pdfWarning} onClick={() => save("pdf")}>Download PDF</button>
                <div className="eg-app-row">
                  <button className="eg-action eg-outline" disabled={!!busy || !!pngWarning} onClick={() => save("png")}>Download PNG</button>
                  <select aria-label="PNG scale" value={scale} onChange={event => setScale(Number(event.target.value))}>
                    {[1, 2, 3, 4].map(n => <option key={n} value={n}>{n}×</option>)}
                  </select>
                  <span>{Math.round(figure.width * scale)} × {Math.round(figure.height * scale)} px</span>
                </div>
              </div>
              {busy && <div className="eg-figure-warning" role="status">Preparing {busy.toUpperCase()}…</div>}
              {error && <div className="eg-figure-warning" role="alert">{error}</div>}
              {pdfWarning && <div className="eg-figure-warning" role="status">{pdfWarning}</div>}
              {pngWarning && <div className="eg-figure-warning" role="status">{pngWarning}</div>}
              <Preview figure={figure} transparent={style.background === "Transparent"} />
            </>
          ) : <p className="eg-panel-section" role="status">Choose at least one track to preview and download.</p>}
        </>
      ) : (
        <p className="eg-panel-section" role="status">
          {ready || empty ? "No tracks available for this figure." : "Preparing screenshot…"}
        </p>
      )}
    </div>
  );
}
