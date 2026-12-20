import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { ArrowDownTrayIcon, ChevronLeftIcon, ChevronRightIcon, PauseIcon, PlayIcon } from "@heroicons/react/16/solid";
import type { ITrackModel } from "wuepgg3-track";
import type { MovieSource } from "wuepgg3-track/src/lib/MovieFrames";
import useMidSizeNavigationTab from "@/lib/hooks/useMidSizeNavigationTab";
import { useAppSelector } from "@/lib/redux/hooks";
import { selectCurrentSession, sessionPosition } from "@/lib/sessionPosition";
import { dynamicTypes } from "wuepgg3-track/src/lib/browserFeatures";
import { useMovieSource } from "@/lib/movieSources";
import { MAX_MOVIE_FRAMES, movieLocus, moviePainter, movieSize, visiblePlot, type Plot } from "@/lib/movieFrame";
import { encodeMovie, type MovieFormat } from "@/lib/movieEncoder";
import "./AppForms.css";
import "./DynamicRecord.css";

const nameOf = (track: ITrackModel) => track.options?.label || track.label || track.name || "Dynamic track";

function useVisiblePlot(source?: MovieSource) {
  const [plot, setPlot] = useState<Plot | null>(null);
  useLayoutEffect(() => {
    const update = () => setPlot(source ? visiblePlot(source) : null);
    update();
    if (!source) return;
    const row = source.canvas.closest("[data-eg-track-row]");
    const viewport = source.canvas.closest("[data-eg-scroll-root]");
    if (!row || !viewport) return;
    const resized = new ResizeObserver(update);
    resized.observe(viewport);
    resized.observe(source.canvas);
    const changed = new MutationObserver(update);
    changed.observe(row, { attributes: true, attributeFilter: ["aria-busy", "data-eg-legend-width"] });
    viewport.addEventListener("scroll", update);
    return () => {
      resized.disconnect();
      changed.disconnect();
      viewport.removeEventListener("scroll", update);
    };
  }, [source]);
  return plot;
}

function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}

export default function DynamicRecord() {
  useMidSizeNavigationTab();
  const session = useAppSelector(selectCurrentSession);
  const tracks = session?.tracks.filter(t => dynamicTypes.has((t.type || t.filetype || "").toLowerCase())) ?? [];
  const [choice, setChoice] = useState("");
  const track = tracks.find(t => String(t.id) === choice) || tracks.find(t => t.isSelected) || tracks[0];
  const id = track ? String(track.id) : "";
  const source = useMovieSource(id);
  const plot = useVisiblePlot(source);
  const [format, setFormat] = useState<MovieFormat>(() => typeof VideoEncoder === "undefined" ? "gif" : "mp4");
  const [speed, setSpeed] = useState(1);
  const [cycles, setCycles] = useState(1);
  const [labels, setLabels] = useState(true);
  const [frame, setFrame] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [progress, setProgress] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [frameName, setFrameName] = useState("");
  const [previewError, setPreviewError] = useState("");
  const preview = useRef<HTMLCanvasElement>(null);
  const job = useRef<AbortController | null>(null);
  const title = track && nameOf(track);
  const region = session?.selectedRegionSet
    ? session.selectedRegionSet.name || "Region set"
    : session && sessionPosition(session);
  const assembly = track?.querygenome || track?.metadata?.genome || track?.genome;
  const locus = movieLocus(session?.genomeId, assembly, region);
  const frames = source?.count ?? 0;
  const count = frames * (format === "gif" ? 1 : cycles);
  const fps = (source?.fps || 1) * speed;
  const busy = progress !== null;
  const ready = !!plot && frames > 1;
  const index = frame < frames ? frame : 0;
  const size = plot && movieSize(plot, labels);

  useEffect(() => () => job.current?.abort(), []);
  useEffect(() => {
    setFrame(0);
    setPlaying(false);
    setError("");
  }, [source]);
  useEffect(() => {
    if (!playing || !ready) return;
    const timer = window.setInterval(() => setFrame(i => (i + 1) % frames), 1000 / fps);
    return () => window.clearInterval(timer);
  }, [playing, ready, frames, fps]);
  useLayoutEffect(() => {
    if (!source || !plot || !preview.current) return;
    try {
      moviePainter(preview.current, source, plot, labels, title, locus)(index);
      setFrameName(source.label(index) || "Frame " + (index + 1));
      setPreviewError("");
    } catch {
      setPreviewError("Waiting for the track to finish drawing.");
    }
  }, [source, plot, index, title, locus, labels]);

  function step(delta: number) {
    setPlaying(false);
    setFrame((index + delta + frames) % frames);
  }

  async function save() {
    if (!source || !plot || !session || job.current || !ready) return;
    const controller = new AbortController();
    job.current = controller;
    setPlaying(false);
    setError("");
    setProgress(0);
    try {
      const canvas = document.createElement("canvas");
      const draw = moviePainter(canvas, source, plot, labels, title, locus);
      const blob = await encodeMovie({ format, canvas, count, fps, draw,
        signal: controller.signal, progress: setProgress });
      if (!controller.signal.aborted) {
        const filename = [session.genomeId, title].join("-").replace(/[^a-z0-9._-]+/gi, "-").slice(0, 110);
        download(blob, filename + "." + format);
      }
    } catch (e) {
      if (!controller.signal.aborted) {
        setError(e instanceof Error ? e.message : "Could not create the movie. Please try again.");
      }
    } finally {
      job.current = null;
      setProgress(null);
    }
  }

  if (!track) return (
    <section className="eg-app-form eg-panel-section">
      <h3 className="eg-panel-heading">Add a dynamic track first</h3>
      <p>Shift-click two or more compatible tracks, then right-click one and choose <strong>Create dynamic plot</strong>, BED, Hi-C or long-range track.</p>
      <p>You can also load a dynamic bedGraph file or a hub with a dynamic track.</p>
      <a href="https://epgg.github.io/tracks/dynamic-tracks" target="_blank" rel="noopener noreferrer">Dynamic track guide and example data ↗</a>
    </section>
  );

  return (
    <div className="eg-app-form eg-movie">
      <section className="eg-panel-section">
        <label className="eg-app-field">Dynamic track
          <select value={id} onChange={e => setChoice(e.target.value)} disabled={busy}>
            {tracks.map((t, i) => <option key={t.id} value={String(t.id)}>{i + 1}. {nameOf(t)}</option>)}
          </select>
        </label>
        {ready ? (
          <div className="eg-movie-preview">
            <canvas ref={preview} aria-label="Movie preview" />
            <div className="eg-movie-transport">
              <strong title={frameName}>{frameName}</strong>
              <button type="button" className="eg-app-icon" disabled={busy}
                aria-label={playing ? "Pause preview" : "Play preview"} onClick={() => setPlaying(!playing)}>
                {playing ? <PauseIcon /> : <PlayIcon />}
              </button>
              <button type="button" className="eg-app-icon" aria-label="Previous frame" disabled={busy} onClick={() => step(-1)}><ChevronLeftIcon /></button>
              <input type="range" aria-label="Preview frame" min="1" max={frames} value={index + 1} disabled={busy}
                onChange={e => { setPlaying(false); setFrame(Number(e.target.value) - 1); }} />
              <button type="button" className="eg-app-icon" aria-label="Next frame" disabled={busy} onClick={() => step(1)}><ChevronRightIcon /></button>
              <span>{index + 1} / {frames}</span>
            </div>
          </div>
        ) : (
          <p role="status">{plot && frames < 2 ? "This view has fewer than two frames. Try another region or track."
            : "The selected track is unavailable or loading. Check the track in the browser."}</p>
        )}
      </section>
      <section className="eg-panel-section">
        <div className="eg-app-row">
          <div className="eg-app-field">Format
            <div className="eg-movie-format" role="group" aria-label="Movie format">
              {(["mp4", "gif"] as const).map(f => (
                <button type="button" key={f} aria-pressed={format === f} disabled={busy}
                  onClick={() => { setFormat(f); setError(""); }}>{f.toUpperCase()}</button>
              ))}
            </div>
          </div>
          <label className="eg-app-field">Speed
            <select value={speed} onChange={e => setSpeed(Number(e.target.value))} disabled={busy}>
              <option value="0.25">0.25×</option><option value="0.5">0.5×</option>
              <option value="1">Track speed</option><option value="2">2×</option><option value="4">4×</option>
            </select>
          </label>
          {format === "mp4" &&
            <label className="eg-app-field">Cycles
              <select value={cycles} disabled={busy} onChange={e => setCycles(Number(e.target.value))}>
                {[1, 2, 3, 5, 10].map(n => <option key={n} value={n}>{n}</option>)}
              </select>
            </label>}
        </div>
        <label className="eg-movie-labels">
          <input type="checkbox" checked={labels} onChange={e => setLabels(e.target.checked)} disabled={busy} />
          Include labels
        </label>
        <p>Exports the visible region from the first frame. {format === "gif" && "The GIF loops continuously. "}Data stays in this browser.</p>
      </section>
      <section className="eg-panel-section">
        {ready && size && <div className="eg-movie-summary">
          <span>{size.width} × {size.height} px</span><span>{count} frames</span><span>{(count / fps).toFixed(1)} s{format === "gif" ? " per loop" : ""}</span>
        </div>}
        {count > MAX_MOVIE_FRAMES && <p role="alert">Choose fewer cycles or a shorter sequence. The limit is {MAX_MOVIE_FRAMES} frames.</p>}
        {(previewError || error) && <p role="alert">{previewError || error}</p>}
        {busy ? (
          <div className="eg-app-row">
            <progress aria-label="Export progress" value={progress} max={count || 1} />
            <span role="status">{progress} / {count}</span>
            <button className="eg-action eg-outline" type="button" onClick={() => job.current?.abort()}>Cancel</button>
          </div>
        ) : (
          <button className="eg-action" type="button" onClick={save}
            disabled={!ready || !!previewError || count > MAX_MOVIE_FRAMES}>
            <ArrowDownTrayIcon width={16} /> Download {format.toUpperCase()}
          </button>
        )}
      </section>
    </div>
  );
}
