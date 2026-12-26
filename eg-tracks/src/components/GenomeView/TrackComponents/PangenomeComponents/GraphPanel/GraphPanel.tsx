/* The graph panel (claude-memory PLAN-graph-panel.md): the pangenome's graph, as the pangenome
   view's navigator (the user, 2026-12-24: "The graph panel should basically act like the genome
   navigator, where the view don't follow the graph but its a zoomed out view and theres a
   highlighted area where the view region is, this will basically replaced the genome navigator in
   pangenome view. user can scroll zoom in and out and select an area to zoom in").

   A straight blue reference line; every site a loop on it. The panel has a stretch of its own:
   the whole reference contig to begin with. The tracks' view is a green box on it, which moves as
   the tracks are panned; the graph stays. As on the genome navigator (genomeNavigator/MainPane.tsx):
   the wheel zooms the panel in and out about the pointer, a drag with the left button selects a
   stretch that the tracks then show, a drag with the right button moves the panel, and an arrow
   at the edge brings the panel back to a view that left it.
   Up to GRAPH_LIVE_MAX_BP it is drawn from the graph itself, wider from the files made ahead. */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { GROUNDS } from "./constants";
import { fmt, sizeText } from "./geometry";
import { GRAPH_LIVE_MAX_BP, GraphPanelData } from "./graphPanelData";
import type { PanelPangenome, PanelState } from "./graphPanelData";
import { canvasMeasure, drawFrame, hitTest, layoutFrame, makeGraphModel } from "./index";
import type { Frame, GraphModel, GraphSource, Hit } from "./index";
import "./GraphPanel.css";

/** The tracks' view on the reference contig, in bases from 0, not rounded; and the contig's own
    stretch in the genome, which the panel shows whole to begin with. */
export interface PanelView {
  contig: string;
  start: number;
  end: number;
  contigStart: number;
  contigEnd: number;
}

interface GraphPanelProps {
  /** The opened pangenome and its reference sample; the contig comes with the view. */
  pangenome: Omit<PanelPangenome, "contig">;
  /** The data area's width in px: the tracks', without the legend column. */
  width: number;
  /** The legend column's width in px; 0 when the legends are inside the tracks. */
  legendWidth: number;
  darkTheme: boolean;
  /** Where the tracks' view is now; asked on every frame of a pan, to place its box. */
  getView: () => PanelView | null;
  /** A stretch of the contig selected on the panel, for the tracks to show. */
  onSelect: (contig: string, start: number, end: number) => void;
  /** The tracks' scrolling box: a pan is a scroll of it. */
  scrollRoot: React.RefObject<HTMLDivElement | null>;
}

/** The panel with nothing to draw yet, and its height when hidden. */
const EMPTY_H = 102;
/** The panel grows at once and gets lower only after the view rested this long, so that the
    tracks under it do not jump during a pan. */
const LOWER_AFTER_MS = 700;
const SHOWN_KEY = "eg-pangenome-graph-panel";
/** A notch of the wheel makes the panel's stretch this much wider or narrower (the navigator's). */
const WHEEL_ZOOM_SPEED = 0.2;
/** The narrowest stretch the panel zooms in to, in bases. */
const MIN_BASES = 200;
/** A drag under this many px selects nothing. */
const SELECT_FROM_PX = 4;
/** The view's box is never narrower than this, so it shows on a whole chromosome. */
const BOX_MIN_PX = 3;

/** The panel's own stretch of a contig. `auto`: not yet moved by the user. `near`: kept round
    the tracks' view, within what the graph itself can draw, since there are no files. */
interface Own {
  contig: string;
  start: number;
  end: number;
  lo: number;
  hi: number;
  auto: boolean;
  near: boolean;
}

/** A stretch as wide as asked (at least MIN_BASES, at most the contig), moved inside the contig. */
function fitted(own: Own, start: number, end: number): { start: number; end: number } {
  const whole = own.hi - own.lo;
  const bases = Math.min(whole, Math.max(Math.min(MIN_BASES, whole), end - start));
  const from = Math.min(own.hi - bases, Math.max(own.lo, start));
  return { start: from, end: from + bases };
}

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

export default function GraphPanel({ pangenome, width, legendWidth, darkTheme, getView, onSelect, scrollRoot }: GraphPanelProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  /* The panel's whole box hears the wheel and the presses: the canvas can be lower than it. */
  const panelRef = useRef<HTMLDivElement | null>(null);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const selRef = useRef<HTMLDivElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  /* This reference's graph files chosen so far, while the three are not all there. */
  const pickedSoFar = useRef<File[]>([]);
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
  /* The side the tracks' view has left the panel by. */
  const [away, setAway] = useState<"left" | "right" | null>(null);

  /* What a frame is drawn from, kept out of React's state. */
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
    own: null as Own | null,
    away: null as "left" | "right" | null,
    /* The view's box as drawn, when it is wider than the view itself (BOX_MIN_PX), and the
       view's middle base. */
    small: null as { left: number; right: number; mid: number } | null,
    /* A press held on the panel: a selection (left button) or a move of the panel (right). */
    press: null as { id: number; kind: "select" | "move"; x: number; at: number; start: number; end: number } | null,
    getView,
    onSelect,
    pangenome,
    width,
    darkTheme,
    shown,
  });
  live.current.getView = getView;
  live.current.onSelect = onSelect;
  live.current.pangenome = pangenome;
  live.current.width = width;
  live.current.darkTheme = darkTheme;
  live.current.shown = shown;

  /* The panel's stretch for the contig the tracks are on: the whole contig to begin with. */
  const ownOf = (view: PanelView): Own => {
    const now = live.current;
    if (!now.own || now.own.contig !== view.contig || now.own.lo !== view.contigStart || now.own.hi !== view.contigEnd) {
      now.own = { contig: view.contig, start: view.contigStart, end: view.contigEnd, lo: view.contigStart, hi: view.contigEnd, auto: true, near: false };
    }
    return now.own;
  };

  /* With no files, and until the user moves the panel: the widest stretch the graph itself can
     draw, round the tracks' view. True when the stretch was moved. */
  const keepNear = (own: Own, view: PanelView): boolean => {
    if (!own.near || !own.auto) return false;
    const inside = view.start >= own.start && view.end <= own.end;
    const wide = Math.min(GRAPH_LIVE_MAX_BP, own.hi - own.lo);
    if (inside && Math.round(own.end - own.start) === Math.round(wide)) return false;
    if (inside && view.end - view.start > wide) return false;
    const mid = (view.start + view.end) / 2;
    const next = fitted(own, mid - wide / 2, mid + wide / 2);
    if (next.start === own.start && next.end === own.end) return false;
    own.start = next.start;
    own.end = next.end;
    return true;
  };

  /* The tracks' view as a box on the panel; asked on every frame of a pan. */
  const place = useCallback(() => {
    const now = live.current;
    const box = boxRef.current;
    const view = now.shown && now.width > 0 ? now.getView() : null;
    if (!box || !view) return;
    const own = ownOf(view);
    if (keepNear(own, view)) schedule();
    const perBase = now.width / (own.end - own.start);
    const x0 = (view.start - own.start) * perBase;
    const x1 = (view.end - own.start) * perBase;
    const side = x1 <= 0 ? "left" : x0 >= now.width ? "right" : null;
    if (side !== now.away) {
      now.away = side;
      setAway(side);
    }
    now.small = null;
    if (side) {
      box.style.display = "none";
      return;
    }
    let left = Math.max(-2, x0);
    let wide = Math.min(now.width + 2, x1) - left;
    if (wide < BOX_MIN_PX) {
      left = Math.min(now.width - BOX_MIN_PX, Math.max(0, (x0 + x1) / 2 - BOX_MIN_PX / 2));
      wide = BOX_MIN_PX;
      now.small = { left, right: left + wide, mid: (view.start + view.end) / 2 };
    }
    box.style.display = "block";
    box.style.left = `${left}px`;
    box.style.width = `${wide}px`;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const draw = useCallback(() => {
    const now = live.current;
    now.raf = 0;
    const canvas = canvasRef.current;
    if (!canvas || !now.shown || !(now.width > 0)) return;
    const view = now.getView();
    if (!view) return;
    const began = performance.now();
    const own = ownOf(view);
    /* One data keeper per pangenome, reference and contig. */
    const p = now.pangenome;
    const key = `${p.database}|${p.url ?? ""}|${p.sample}|${view.contig}`;
    if (!now.data || now.dataKey !== key) {
      now.data?.dispose();
      now.data = new GraphPanelData({ ...p, contig: view.contig }, () => schedule());
      now.dataKey = key;
    }
    let got = now.data.sourceFor(own.start, own.end, now.width);
    if (got.state === "no-files" && own.auto && !own.near) {
      own.near = true;
      keepNear(own, view);
      got = now.data.sourceFor(own.start, own.end, now.width);
    }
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
    let fresh = false;
    if (got.source) {
      let model = now.models.get(got.source);
      if (!model) {
        model = makeGraphModel(got.source);
        now.models.set(got.source, model);
        fresh = true;
      }
      frame = layoutFrame(
        model,
        { start: own.start, bases: own.end - own.start, width: now.width },
        { ground, hot: now.hotModel === model ? now.hot : null, ruler: true, measure: canvasMeasure(ctx) },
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
    place();
    /* In development, what was drawn and how long it took: the browser check reads it
       (claude-memory/testing/tools/browser/graphPanel.mjs). `view` is the panel's own stretch,
       `tracks` the tracks' view. */
    if ((import.meta as any).env?.DEV) {
      const seen = window as unknown as { __pgvGraphPanel?: { frame: Frame | null; view: { contig: string; start: number; end: number }; tracks: PanelView; auto: boolean; near: boolean; state: string; fromFiles: boolean; ms: number; slowest: number; slowestWas: string; frames: number } };
      const ms = performance.now() - began;
      const before = seen.__pgvGraphPanel;
      const slower = ms > (before?.slowest ?? 0);
      const what = `${frame?.kind ?? "nothing"}, ${Math.round(own.end - own.start)} bases${fresh ? ", a source seen for the first time" : ""}`;
      seen.__pgvGraphPanel = { frame, view: { contig: own.contig, start: own.start, end: own.end }, tracks: view, auto: own.auto, near: own.near, state: got.state, fromFiles: got.fromFiles, ms, slowest: slower ? ms : (before?.slowest ?? 0), slowestWas: slower ? what : (before?.slowestWas ?? ""), frames: (before?.frames ?? 0) + 1 };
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

  /* Drawn again after every render of the tracks (a new region, a resize, the theme). */
  useEffect(() => {
    schedule();
  });

  /* On every scroll of the tracks, a pan, only the view's box moves. */
  const heard = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    /* The box is mounted after the panel and can be mounted anew: looked at after every render. */
    const root = scrollRoot.current;
    if (root === heard.current) return;
    heard.current?.removeEventListener("scroll", place);
    root?.addEventListener("scroll", place, { passive: true });
    heard.current = root;
  });

  useEffect(
    () => () => {
      const now = live.current;
      heard.current?.removeEventListener("scroll", place);
      heard.current = null;
      if (now.raf) cancelAnimationFrame(now.raf);
      if (now.lower) clearTimeout(now.lower);
      now.data?.dispose();
      now.data = null;
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  /* The panel's stretch moved or zoomed by the user: from then on it stays where it is put. */
  const moveOwn = (start: number, end: number) => {
    const own = live.current.own;
    if (!own) return;
    const next = fitted(own, start, end);
    own.start = next.start;
    own.end = next.end;
    own.auto = false;
    schedule();
  };

  /* The wheel zooms about the pointer. Heard natively: React's wheel cannot stop the page's scroll. */
  useEffect(() => {
    const panel = panelRef.current;
    if (!panel || !shown) return;
    const onWheel = (event: WheelEvent) => {
      const own = live.current.own;
      if (!own || !event.deltaY) return;
      event.preventDefault();
      const box = panel.getBoundingClientRect();
      const x = event.clientX - box.left;
      let at = Math.min(1, Math.max(0, x / box.width));
      const bases = own.end - own.start;
      const wide = bases * (event.deltaY > 0 ? 1 + WHEEL_ZOOM_SPEED : 1 - WHEEL_ZOOM_SPEED);
      let focus = own.start + at * bases;
      /* On the view's box where it is drawn wider than the view (a pixel of a whole chromosome
         is a hundred kb): about the view itself, or zooming in on the box would lose it. */
      const small = live.current.small;
      if (small && x >= small.left - 2 && x <= small.right + 2) {
        focus = small.mid;
        at = (focus - own.start) / bases;
      }
      if (card) point(null, null);
      moveOwn(focus - at * wide, focus + (1 - at) * wide);
    };
    panel.addEventListener("wheel", onWheel, { passive: false });
    return () => panel.removeEventListener("wheel", onWheel);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shown]);

  const showSelection = (x0: number | null, x1 = 0) => {
    const sel = selRef.current;
    const own = live.current.own;
    if (!sel) return;
    if (x0 === null || !own) {
      sel.style.display = "none";
      return;
    }
    const left = Math.max(0, Math.min(x0, x1));
    const right = Math.min(live.current.width, Math.max(x0, x1));
    sel.style.display = "block";
    sel.style.left = `${left}px`;
    sel.style.width = `${Math.max(0, right - left)}px`;
    sel.textContent = right - left >= 40 ? sizeText(Math.round(((right - left) / live.current.width) * (own.end - own.start))) : "";
  };

  const onDown = (event: React.PointerEvent<HTMLDivElement>) => {
    const now = live.current;
    const own = now.own;
    /* The press is the panel's own: it is not a pan of the tracks. */
    event.stopPropagation();
    if (!own || (event.button !== 0 && event.button !== 2) || (event.target as Element).closest("button, input")) return;
    const box = event.currentTarget.getBoundingClientRect();
    now.press = { id: event.pointerId, kind: event.button === 0 ? "select" : "move", x: event.clientX, at: event.clientX - box.left, start: own.start, end: own.end };
    event.currentTarget.setPointerCapture(event.pointerId);
    if (card) point(null, null);
  };

  const onMove = (event: React.PointerEvent<HTMLDivElement>) => {
    const now = live.current;
    const press = now.press;
    if (press && press.id === event.pointerId) {
      const dx = event.clientX - press.x;
      if (press.kind === "select") showSelection(press.at, press.at + dx);
      else moveOwn(press.start - (dx / now.width) * (press.end - press.start), press.end - (dx / now.width) * (press.end - press.start));
      return;
    }
    const frame = now.frame;
    if (!frame || event.buttons !== 0) {
      if (card) point(null, null);
      return;
    }
    const box = canvasRef.current?.getBoundingClientRect();
    const hit = box ? hitTest(frame, event.clientX - box.left, event.clientY - box.top) : null;
    point(hit, hit ? frame.model : null, event.clientX, event.clientY);
  };

  const onUp = (event: React.PointerEvent<HTMLDivElement>, cancelled = false) => {
    const now = live.current;
    const press = now.press;
    if (!press || press.id !== event.pointerId) return;
    now.press = null;
    if (event.currentTarget.hasPointerCapture(press.id)) event.currentTarget.releasePointerCapture(press.id);
    showSelection(null);
    const own = now.own;
    const dx = event.clientX - press.x;
    if (cancelled || press.kind !== "select" || !own || Math.abs(dx) < SELECT_FROM_PX) return;
    /* The stretch selected, on the stretch the panel showed when the press began. */
    const perPx = (press.end - press.start) / now.width;
    const x0 = Math.max(0, Math.min(press.at, press.at + dx));
    const x1 = Math.min(now.width, Math.max(press.at, press.at + dx));
    const from = Math.max(own.lo, Math.round(press.start + x0 * perPx));
    const to = Math.min(own.hi, Math.round(press.start + x1 * perPx));
    if (to > from) now.onSelect(own.contig, from, to);
  };

  /* The arrow at the edge: the panel goes to the tracks' view, as wide as it is unless the view
     is wider (the navigator's GOTO). */
  const goToView = () => {
    const now = live.current;
    const view = now.getView();
    const own = now.own;
    if (!view || !own) return;
    const bases = view.end - view.start;
    const half = bases < own.end - own.start ? (own.end - own.start) / 2 : bases * 3;
    const mid = (view.start + view.end) / 2;
    moveOwn(mid - half, mid + half);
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
    /* The three may be chosen one at a time: this reference's files chosen before are kept
       until all three are there. */
    const ends = ["large.bb", "sites.bb", "small.bw"].map((end) => `.${pangenome.sample}.graph.${end}`);
    const fresh = new Set(list.map((file) => file.name));
    const all = [...pickedSoFar.current.filter((file) => !fresh.has(file.name)), ...list].filter((file) => ends.some((end) => file.name.endsWith(end)));
    const missing = ends.filter((end) => !all.some((file) => file.name.endsWith(end)));
    const ok = missing.length === 0 && (await live.current.data.pick(all));
    pickedSoFar.current = ok ? [] : all;
    if (ok) setPickNote(null);
    else if (missing.length === 0) setPickNote("These three files could not be read.");
    else if (all.length === 0) setPickNote(`Not this reference's files. They end in ${ends.join(", ")}.`);
    else setPickNote(`${all.length} of 3 chosen. Still to choose: the file${missing.length > 1 ? "s" : ""} ending in ${missing.join(" and ")}.`);
    /* With the files the panel shows the whole contig, wherever it was: that is what they were
       chosen for. */
    const own = live.current.own;
    if (ok && own) {
      own.near = false;
      own.auto = true;
      own.start = own.lo;
      own.end = own.hi;
      schedule();
    }
  };

  const told = card ? cardLines(card.hit) : null;
  /* The card beside the pointer, kept on the page. */
  const cardLeft = card ? Math.min(card.x + 14, Math.max(0, (typeof window === "undefined" ? 0 : window.innerWidth) - 300)) : 0;
  const pickFiles = (
    <>
      <button type="button" onClick={() => fileInputRef.current?.click()}>
        Choose graph files
      </button>
      <input ref={fileInputRef} type="file" multiple accept=".bb,.bw" hidden onChange={onPick} />
      {pickNote && <span className="graph-panel-warn">{pickNote}</span>}
    </>
  );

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
        <div
          ref={panelRef}
          className="graph-panel-box"
          style={{ width, height }}
          onContextMenu={(event) => event.preventDefault()}
          onPointerDown={onDown}
          onPointerMove={onMove}
          onPointerUp={(event) => onUp(event)}
          onPointerCancel={(event) => onUp(event, true)}
          onMouseDown={(event) => event.stopPropagation()}
          onMouseLeave={() => point(null, null)}
        >
          <canvas ref={canvasRef} className="graph-panel-canvas" />
          <div ref={boxRef} className="graph-panel-view" />
          <div ref={selRef} className="graph-panel-selection" />
          {away && (
            <button type="button" className={`graph-panel-goto graph-panel-goto-${away}`} onClick={goToView} title="Bring the panel to the view">
              {away === "left" ? "◀ view" : "view ▶"}
            </button>
          )}
          {status.state === "no-files" && (
            <div className="graph-panel-note">
              <span>
                A stretch wider than {sizeText(GRAPH_LIVE_MAX_BP)} is drawn from this pangenome&apos;s graph files, which were not found. Zoom in with the wheel, or choose the three files.
              </span>
              {pickFiles}
            </div>
          )}
          {status.state !== "no-files" && live.current.own?.near && (
            <div className="graph-panel-note graph-panel-note-low">
              <span>The whole chromosome is drawn from this pangenome&apos;s graph files, which were not found.</span>
              {pickFiles}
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
