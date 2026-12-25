/* The graph panel under the genome navigator (claude-memory PLAN-graph-panel.md): the pangenome's
   graph over the view, on the tracks' own axis. A straight blue reference line; every site a loop
   on it. Close in it is drawn from the graph itself, zoomed out from the files made ahead.
   The panel never moves with the scroll: it is drawn again on every frame of it. */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { GROUNDS } from "./constants";
import { fmt, sizeText } from "./geometry";
import { GRAPH_LIVE_MAX_BP, GraphPanelData } from "./graphPanelData";
import type { PanelPangenome, PanelState } from "./graphPanelData";
import { canvasMeasure, drawFrame, hitTest, layoutFrame, makeGraphModel } from "./index";
import type { Frame, GraphModel, GraphSource, Hit } from "./index";
import "./GraphPanel.css";

/** The view on the reference contig, in bases from 0; not rounded. */
export interface PanelView {
  contig: string;
  start: number;
  end: number;
}

interface GraphPanelProps {
  /** The opened pangenome and its reference sample; the contig comes with the view. */
  pangenome: Omit<PanelPangenome, "contig">;
  /** The data area's width in px: the tracks', without the legend column. */
  width: number;
  /** The legend column's width in px; 0 when the legends are inside the tracks. */
  legendWidth: number;
  darkTheme: boolean;
  /** Where the view is now; asked on every frame. */
  getView: () => PanelView | null;
  /** The tracks' scrolling box: a pan is a scroll of it. */
  scrollRoot: React.RefObject<HTMLDivElement | null>;
}

/** The panel with nothing to draw yet, and its height when hidden. */
const EMPTY_H = 102;
/** The panel grows at once and gets lower only after the view rested this long, so that the
    tracks under it do not jump during a pan. */
const LOWER_AFTER_MS = 700;
const SHOWN_KEY = "eg-pangenome-graph-panel";

const sameHit = (a: Hit | null, b: Hit | null) => {
  if (!a || !b) return a === b;
  if (a.kind !== b.kind) return false;
  if (a.kind === "node" || a.kind === "refNode") return a.seg === (b as typeof a).seg;
  if (a.kind === "loop") return a.key === (b as typeof a).key;
  return Math.round(a.from) === Math.round((b as typeof a).from);
};

/** A stretch of the contig as people read it: from 1, both ends counted. */
const stretch = (contig: string, from: number, to: number) =>
  to > from ? `${contig}:${fmt(from + 1)}-${fmt(to)}` : `${contig}:${fmt(from)}, between this base and the next`;

const haps = (n: number) => `${fmt(n)} haplotype${n === 1 ? "" : "s"}`;

/** What the card says of the thing under the pointer, a line each. */
function cardLines(hit: Hit): { title: string; lines: string[] } {
  if (hit.kind === "node") {
    return { title: `Node ${hit.id}`, lines: [`${sizeText(hit.bases)} off the reference`, `${haps(hit.haplotypes)} of ${fmt(hit.of)} read it`] };
  }
  if (hit.kind === "refNode") {
    return { title: `Reference node ${hit.id}`, lines: [stretch(hit.contig, hit.from, hit.to), sizeText(hit.bases)] };
  }
  if (hit.kind === "ridge") {
    const count = hit.count < 10 ? Math.round(hit.count * 10) / 10 : Math.round(hit.count);
    const lines = [`About ${fmt(count)} site${count === 1 ? "" : "s"} too small to draw one by one`];
    if (hit.largest !== null) lines.push(`The largest: ${sizeText(hit.largest)}`);
    else if (hit.listedFrom !== null) lines.push(`Each under ${sizeText(hit.listedFrom)}`);
    lines.push("Zoom in to see each");
    return { title: stretch(hit.contig, Math.round(hit.from), Math.round(hit.to)), lines };
  }
  const site = hit.site;
  if (!site) {
    const lines = hit.basesOff !== null ? [`${sizeText(hit.basesOff)} off the reference`] : [];
    if (hit.smaller > 0) lines.push(`${fmt(hit.smaller)} smaller site${hit.smaller === 1 ? "" : "s"} here`);
    return { title: stretch(hit.contig, hit.from, hit.to), lines };
  }
  const lines: string[] = [];
  lines.push(site.refBases > 0 ? `The reference has ${fmt(site.refBases)} base${site.refBases === 1 ? "" : "s"} here` : "The reference has no bases here");
  const shown = site.ways.slice(0, 4);
  for (const [bases, count] of shown) {
    /* Exact: two readings can differ by a base. */
    lines.push(`${haps(count)}: ${bases > 0 ? `${fmt(bases)} base${bases === 1 ? "" : "s"}` : "no bases (a deletion)"}`);
  }
  if (site.waysAll > shown.length) {
    const more = site.waysAll - shown.length;
    lines.push(`and ${fmt(more)} more reading${more === 1 ? "" : "s"}`);
  }
  if (site.straight !== null) lines.push(site.straight > 0 ? `${haps(site.straight)}: the same as the reference` : "No other haplotype reads it as the reference does");
  if (hit.smaller > 0) lines.push(`${fmt(hit.smaller)} smaller site${hit.smaller === 1 ? "" : "s"} under this loop`);
  return { title: stretch(hit.contig, site.from, site.to), lines };
}

export default function GraphPanel({ pangenome, width, legendWidth, darkTheme, getView, scrollRoot }: GraphPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [shown, setShown] = useState(() => {
    try {
      return localStorage.getItem(SHOWN_KEY) !== "hidden";
    } catch {
      return true;
    }
  });
  const [height, setHeight] = useState(EMPTY_H);
  const [status, setStatus] = useState<{ state: PanelState; message?: string; fromFiles: boolean }>({ state: "ready", fromFiles: false });
  const [card, setCard] = useState<{ hit: Hit; x: number; y: number } | null>(null);
  const [pickNote, setPickNote] = useState<string | null>(null);

  /* What a frame is drawn from, kept out of React's state: a frame is drawn on every scroll. */
  const live = useRef({
    data: null as GraphPanelData | null,
    dataKey: "",
    models: new WeakMap<GraphSource, GraphModel>(),
    frame: null as Frame | null,
    hot: null as Hit | null,
    hotModel: null as GraphModel | null,
    raf: 0,
    height: EMPTY_H,
    lower: null as ReturnType<typeof setTimeout> | null,
    status: "ready|false|",
    getView,
    pangenome,
    width,
    darkTheme,
    shown,
  });
  live.current.getView = getView;
  live.current.pangenome = pangenome;
  live.current.width = width;
  live.current.darkTheme = darkTheme;
  live.current.shown = shown;

  const draw = useCallback(() => {
    const now = live.current;
    now.raf = 0;
    const canvas = canvasRef.current;
    if (!canvas || !now.shown || !(now.width > 0)) return;
    const view = now.getView();
    if (!view) return;
    const began = performance.now();
    /* One data keeper per pangenome, reference and contig. */
    const p = now.pangenome;
    const key = `${p.database}|${p.url ?? ""}|${p.sample}|${view.contig}`;
    if (!now.data || now.dataKey !== key) {
      now.data?.dispose();
      now.data = new GraphPanelData({ ...p, contig: view.contig }, () => schedule());
      now.dataKey = key;
    }
    const got = now.data.sourceFor(view.start, view.end, now.width);
    const said = `${got.state}|${got.fromFiles}|${got.message ?? ""}`;
    if (said !== now.status) {
      now.status = said;
      setStatus({ state: got.state, message: got.message, fromFiles: got.fromFiles });
    }
    const ctx = canvas.getContext("2d");
    if (!ctx) return;
    const dpr = window.devicePixelRatio || 1;
    const ground = now.darkTheme ? "dark" : "light";
    let frame: Frame | null = null;
    if (got.source) {
      let model = now.models.get(got.source);
      if (!model) {
        model = makeGraphModel(got.source);
        now.models.set(got.source, model);
      }
      frame = layoutFrame(
        model,
        { start: view.start, bases: view.end - view.start, width: now.width },
        { ground, hot: now.hotModel === model ? now.hot : null, ruler: false, measure: canvasMeasure(ctx) },
      );
    }
    now.frame = frame;
    const tall = frame ? frame.height : EMPTY_H;
    const pxW = Math.round(now.width * dpr);
    const pxH = Math.round(tall * dpr);
    if (canvas.width !== pxW || canvas.height !== pxH) {
      canvas.width = pxW;
      canvas.height = pxH;
    }
    canvas.style.width = `${now.width}px`;
    canvas.style.height = `${tall}px`;
    if (frame) {
      drawFrame(ctx, frame, dpr);
    } else {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = GROUNDS[ground].ground;
      ctx.fillRect(0, 0, pxW, pxH);
    }
    /* In development, what was drawn and how long it took: the browser check reads it
       (claude-memory/testing/tools/browser/graphPanel.mjs). */
    if ((import.meta as any).env?.DEV) {
      const seen = window as unknown as { __pgvGraphPanel?: { frame: Frame | null; view: PanelView; state: string; fromFiles: boolean; ms: number; slowest: number; frames: number } };
      const ms = performance.now() - began;
      const before = seen.__pgvGraphPanel;
      seen.__pgvGraphPanel = { frame, view, state: got.state, fromFiles: got.fromFiles, ms, slowest: Math.max(ms, before?.slowest ?? 0), frames: (before?.frames ?? 0) + 1 };
    }
    /* The box: taller at once, lower only after a rest. */
    if (tall > now.height) {
      if (now.lower) clearTimeout(now.lower);
      now.lower = null;
      now.height = tall;
      setHeight(tall);
    } else if (tall < now.height) {
      if (now.lower) clearTimeout(now.lower);
      now.lower = setTimeout(() => {
        now.lower = null;
        const rested = now.frame ? now.frame.height : EMPTY_H;
        if (rested < now.height) {
          now.height = rested;
          setHeight(rested);
        }
      }, LOWER_AFTER_MS);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const schedule = useCallback(() => {
    const now = live.current;
    if (now.raf) return;
    now.raf = requestAnimationFrame(draw);
  }, [draw]);

  /* Drawn again after every render of the tracks (a new region, a zoom, a resize, the theme). */
  useEffect(() => {
    schedule();
  });

  /* And on every scroll of the tracks: a pan. */
  const heard = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    /* The box is mounted after the panel and can be mounted anew: looked at after every render. */
    const root = scrollRoot.current;
    if (root === heard.current) return;
    heard.current?.removeEventListener("scroll", schedule);
    root?.addEventListener("scroll", schedule, { passive: true });
    heard.current = root;
  });

  useEffect(
    () => () => {
      const now = live.current;
      heard.current?.removeEventListener("scroll", schedule);
      heard.current = null;
      if (now.raf) cancelAnimationFrame(now.raf);
      if (now.lower) clearTimeout(now.lower);
      now.data?.dispose();
      now.data = null;
    },
    [],
  );

  const point = (hit: Hit | null, model: GraphModel | null, x = 0, y = 0) => {
    const now = live.current;
    if (!sameHit(hit, now.hot) || model !== now.hotModel) {
      now.hot = hit;
      now.hotModel = model;
      schedule();
    }
    setCard(hit ? { hit, x, y } : null);
  };

  const onMove = (event: React.MouseEvent<HTMLCanvasElement>) => {
    const frame = live.current.frame;
    /* A drag is a pan or a selection, never a hover. */
    if (!frame || event.buttons !== 0) {
      if (card) point(null, null);
      return;
    }
    const box = event.currentTarget.getBoundingClientRect();
    const hit = hitTest(frame, event.clientX - box.left, event.clientY - box.top);
    point(hit, hit ? frame.model : null, event.clientX, event.clientY);
  };

  const toggle = () => {
    const next = !shown;
    setShown(next);
    try {
      localStorage.setItem(SHOWN_KEY, next ? "shown" : "hidden");
    } catch {
      /* A browser that keeps nothing: the choice lasts the session. */
    }
  };

  const onPick = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const list = Array.from(event.target.files ?? []);
    event.target.value = "";
    if (!list.length || !live.current.data) return;
    const ok = await live.current.data.pick(list);
    setPickNote(ok ? null : `Not this reference's three files. They end in .${pangenome.sample}.graph.large.bb, .graph.sites.bb and .graph.small.bw.`);
  };

  const told = card ? cardLines(card.hit) : null;
  /* The card beside the pointer, kept on the page. */
  const cardLeft = card ? Math.min(card.x + 14, Math.max(0, (typeof window === "undefined" ? 0 : window.innerWidth) - 300)) : 0;

  return (
    <div className={`graph-panel${darkTheme ? " graph-panel-dark" : ""}`} style={{ width: width + legendWidth }} data-graph-panel={status.state}>
      <div className="graph-panel-legend" style={{ width: legendWidth, display: legendWidth > 0 ? undefined : "none" }}>
        <span className="graph-panel-name">Graph</span>
        <button type="button" className="graph-panel-toggle" onClick={toggle} title={shown ? "Hide the graph panel" : "Show the graph panel"}>
          {shown ? "hide" : "show"}
        </button>
        {shown && status.state === "loading" && <span className="graph-panel-chip">loading</span>}
        {shown && status.state === "ready" && <span className="graph-panel-from">{status.fromFiles ? "from the graph files" : "from the graph"}</span>}
      </div>
      {shown ? (
        <div className="graph-panel-box" style={{ width, height }}>
          <canvas ref={canvasRef} className="graph-panel-canvas" onMouseMove={onMove} onMouseLeave={() => point(null, null)} />
          {status.state === "no-files" && (
            <div className="graph-panel-note">
              <span>
                A view wider than {sizeText(GRAPH_LIVE_MAX_BP)} is drawn from this pangenome&apos;s graph files, which were not found. Zoom in, or choose the three files.
              </span>
              <button type="button" onClick={() => fileInputRef.current?.click()}>
                Choose graph files
              </button>
              <input ref={fileInputRef} type="file" multiple accept=".bb,.bw" hidden onChange={onPick} />
              {pickNote && <span className="graph-panel-warn">{pickNote}</span>}
            </div>
          )}
          {status.state === "error" && (
            <div className="graph-panel-note">
              <span className="graph-panel-warn">The graph could not be read here: {status.message}</span>
            </div>
          )}
        </div>
      ) : legendWidth > 0 ? null : (
        <button type="button" className="graph-panel-toggle" onClick={toggle}>
          show the graph panel
        </button>
      )}
      {card && told && shown && (
        <div className="graph-panel-card" style={{ left: cardLeft, top: card.y + 16 }}>
          <div className="graph-panel-card-title">{told.title}</div>
          {told.lines.map((line, i) => (
            <div key={i}>{line}</div>
          ))}
        </div>
      )}
    </div>
  );
}
