/* What the graph panel draws from, kept and asked for as the view moves (claude-memory
   PLAN-graph-panel.md). Close in: a band of the graph from the worker, the panel's own request
   with a wider reach than the rows'. Zoomed out: a stretch of the files made ahead.
   No React here: the panel asks `sourceFor` on every frame and is told when something new came. */
import { queryLocalInterval, viewQuietFor } from "../../../../../getRemoteData/gbz/worker/gbzClient";
import { liveDatabase, pathBounds } from "../fetchPangenomeData";
import { GraphFiles, hostedGraphFiles, pickedGraphFiles } from "./graphFilesSource";
import type { FileSites, GraphBand, GraphSource } from "./types";

/** The widest view drawn from the graph itself where the graph files are there; wider ones are
    drawn from the files, which is at once. */
export const GRAPH_LIVE_MAX_BP = 150_000;
/** With no graph files the graph itself is all there is to draw from: the widest stretch drawn
    from it then. 150 kb, as with the files. For some hours of 2026-12-26 it was 1 Mb (the user:
    "currently its like 150 kb and too small to see"), and the user the same day: "why does
    loading view and counting take so long now?". The band asked is three times the stretch, and
    the worker answers one request at a time: 3 Mb of graph kept it 5 to 11 s (and 24 to 34 MB
    of a hosted database), and on the MHC the rows' sites were counted after 13 s where it had
    been 6 (testing/tools/browser/viewLimit.mjs). A wider stretch belongs to the graph files. */
export const GRAPH_NO_FILES_MAX_BP = 150_000;
/** The panel's band is asked only once the worker has had none of the view's own work (its
    rows' band, their tally) for this long, and looks again this often. */
const VIEW_QUIET_MS = 400;
const VIEW_LOOK_MS = 150;
/** The limit in force. In development a test may set another on the window, to time wider
    stretches (testing/tools/browser/viewLimit.mjs). */
const testLimit = (): number | undefined => ((import.meta as any).env?.DEV && typeof window !== "undefined" && (window as unknown as { __pgvGraphLiveMaxBp?: number }).__pgvGraphLiveMaxBp) || undefined;
export const graphLiveMaxBp = (): number => testLimit() ?? GRAPH_LIVE_MAX_BP;
export const graphNoFilesMaxBp = (): number => testLimit() ?? GRAPH_NO_FILES_MAX_BP;
/** How far off the reference the panel's band reaches, in bases. The rows' fetch reaches 32: a
    hidden haplotype's long insertion is cut there and would be missing from the panel. */
export const GRAPH_REACH_BP = 5_000;
/** The view has to rest this long before the worker is asked, so that the rows' own fetch and
    tally, asked for as a pan lands, go first. */
const ASK_AFTER_MS = 250;
const FILES_AFTER_MS = 60;
/** Bands and stretches kept. */
const KEPT = 4;

export interface PanelPangenome {
  /** The gbz worker's id for the opened database. */
  database: string;
  /** Where it is hosted, when it was opened from an address. */
  url?: string;
  /** The reference sample, e.g. CHM13. */
  sample: string;
  /** The reference contig the view is on. */
  contig: string;
  /** The reference path's range on its contig, when the start page measured it. */
  range?: { contig: string; start: number; end: number };
}

export type PanelState =
  /** `source` covers the view. */
  | "ready"
  /** Being fetched; `source` may hold an older band or stretch that covers part of the view. */
  | "loading"
  /** Past the live limit and no files for this pangenome and reference. */
  | "no-files"
  /** The request failed; `message` says how. */
  | "error";

export interface PanelSource {
  state: PanelState;
  source: GraphSource | null;
  /** True when the view is drawn from the files. */
  fromFiles: boolean;
  message?: string;
}

interface KeptBand {
  /** What was asked for, widened to what came back. */
  from: number;
  to: number;
  band: GraphBand | null;
}
interface KeptStretch {
  from: number;
  to: number;
  stretch: FileSites;
}

/* Files a user picked, by database and reference: they outlive the panel. */
const picked = new Map<string, GraphFiles>();
/* The hosted files of an address and reference, looked for once: null when they are not there. */
const hosted = new Map<string, Promise<GraphFiles | null>>();

export class GraphPanelData {
  private bands: KeptBand[] = [];
  private stretches: KeptStretch[] = [];
  private files: GraphFiles | null | undefined = undefined;
  private filesAsked = false;
  private bounds: { start: number; end: number } | null | undefined = undefined;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private busy = false;
  private failed: string | null = null;
  /** The view whose request failed: it is not asked again until the view moves. */
  private failedView = "";
  /** The view the last request was made for: what came is all there is for it, and it is never
      asked twice in a row (a reply that does not cover its view would be asked for without end). */
  private doneView = "";
  private gone = false;
  /** What the timer will ask for; replaced as the view moves. */
  private wanted: (() => Promise<void>) | null = null;
  private wantedAfterView = false;

  constructor(
    private pangenome: PanelPangenome,
    private changed: () => void,
  ) {
    this.files = picked.get(this.key()) ?? undefined;
  }

  private key() {
    return `${this.pangenome.database}|${this.pangenome.url ?? ""}|${this.pangenome.sample}`;
  }

  dispose() {
    this.gone = true;
    if (this.timer) clearTimeout(this.timer);
  }

  /** The three files, picked by the user. False when they are not this reference's three. */
  async pick(list: Iterable<File>): Promise<boolean> {
    const handles = pickedGraphFiles(list, this.pangenome.sample);
    if (!handles) return false;
    const files = new GraphFiles(handles);
    if (!(await files.check())) return false;
    picked.set(this.key(), files);
    this.files = files;
    this.stretches = [];
    this.doneView = "";
    this.failed = null;
    this.failedView = "";
    if (!this.gone) this.changed();
    return true;
  }

  /** What to draw the view [start, end) from, `width` pixels wide. Asks for what is missing. */
  sourceFor(start: number, end: number, width: number): PanelSource {
    const bases = end - start;
    if (!(bases > 0) || !(width > 0)) return { state: "loading", source: null, fromFiles: false };
    /* With no files (looked for and not found) the graph is asked for wider stretches too. */
    const limit = this.files === null ? graphNoFilesMaxBp() : graphLiveMaxBp();
    return Math.round(bases) > limit ? this.fromFiles(start, end, bases / width) : this.fromBand(start, end);
  }

  /* ── Close in: a band from the worker ───────────────────────────────────── */
  private fromBand(start: number, end: number): PanelSource {
    const bases = end - start;
    /* The part of the view the reference path has: nothing is asked or expected outside it. */
    const lo = this.bounds ? Math.max(start, this.bounds.start) : start;
    const hi = this.bounds ? Math.min(end, this.bounds.end) : end;
    const covering = this.bands.find((kept) => kept.from <= lo && kept.to >= hi);
    if (covering) {
      this.touch(this.bands, covering);
      return { state: "ready", source: covering.band, fromFiles: false };
    }
    if (hi <= lo && this.bounds) return { state: "ready", source: null, fromFiles: false };
    const asked = this.ask(ASK_AFTER_MS, `band ${Math.round(start)}-${Math.round(end)}`, () => this.fetchBand(Math.floor(start - bases), Math.ceil(end + bases)), true);
    /* Meanwhile: the kept band that holds most of the view. */
    let best: KeptBand | null = null;
    let most = 0;
    for (const kept of this.bands) {
      const shared = Math.min(kept.to, hi) - Math.max(kept.from, lo);
      if (kept.band && shared > most) {
        most = shared;
        best = kept;
      }
    }
    if (this.failed) return { state: "error", source: best?.band ?? null, fromFiles: false, message: this.failed };
    return { state: asked ? "loading" : "ready", source: best?.band ?? null, fromFiles: false };
  }

  private async fetchBand(from: number, to: number) {
    const { sample, contig, range } = this.pangenome;
    const database = await liveDatabase(this.pangenome);
    if (this.bounds === undefined) {
      this.bounds = range && range.contig === contig ? { start: range.start, end: range.end } : await pathBounds(database, sample, contig);
    }
    const a = Math.max(from, this.bounds?.start ?? 0);
    const b = Math.min(to, this.bounds?.end ?? Infinity);
    if (b <= a) {
      this.keep(this.bands, { from, to, band: null });
      return;
    }
    let band: GraphBand | null = null;
    try {
      const reply = await queryLocalInterval(database, { sample, contig, start: a, end: b, context: GRAPH_REACH_BP, haplotypes: [], walkOn: false, graphPanel: true });
      if (reply.graphPanel) band = { kind: "band", contig, ...reply.graphPanel };
    } catch (error) {
      /* A reference in pieces has stretches with no path: nothing is there to draw. Anything
         else is an error to show. */
      const text = error instanceof Error ? error.message : String(error);
      if (!/Cannot find a path covering|does not contain offset/.test(text)) throw error;
    }
    let bandEnd = band ? band.refStart : to;
    if (band) for (let k = 0; k < band.refLen.length; k++) bandEnd += band.refLen[k];
    this.keep(this.bands, { from: Math.min(from, band?.refStart ?? from), to: Math.max(to, bandEnd), band });
  }

  /* ── Zoomed out: a stretch of the files ─────────────────────────────────── */
  private fromFiles(start: number, end: number, basesPerPixel: number): PanelSource {
    if (this.files === undefined) {
      if (!this.filesAsked) {
        this.filesAsked = true;
        void this.findHosted();
      }
      return { state: "loading", source: null, fromFiles: true };
    }
    if (this.files === null) return { state: "no-files", source: null, fromFiles: true };
    const bases = end - start;
    const lo = Math.max(0, start);
    /* Bins of at most a pixel and not under a quarter of one, unless they are the file's own. */
    const fits = (kept: KeptStretch) => kept.stretch.binBases === 128 || (kept.stretch.binBases <= basesPerPixel && kept.stretch.binBases >= basesPerPixel / 4);
    const covering = this.stretches.find((kept) => kept.from <= lo && kept.to >= end && fits(kept));
    if (covering) {
      this.touch(this.stretches, covering);
      return { state: "ready", source: covering.stretch, fromFiles: true };
    }
    const asked = this.ask(FILES_AFTER_MS, `files ${Math.round(start)}-${Math.round(end)}`, () => this.readStretch(Math.floor(start - bases), Math.ceil(end + bases), basesPerPixel));
    let best: KeptStretch | null = null;
    let most = 0;
    for (const kept of this.stretches) {
      const shared = Math.min(kept.to, end) - Math.max(kept.from, lo);
      if (shared > most) {
        most = shared;
        best = kept;
      }
    }
    if (this.failed) return { state: "error", source: best?.stretch ?? null, fromFiles: true, message: this.failed };
    return { state: asked ? "loading" : "ready", source: best?.stretch ?? null, fromFiles: true };
  }

  private async findHosted() {
    const { url, sample } = this.pangenome;
    let found: GraphFiles | null = null;
    if (url) {
      const key = `${url}|${sample}`;
      let looking = hosted.get(key);
      if (!looking) {
        looking = (async () => {
          const files = new GraphFiles(hostedGraphFiles(url, sample));
          return (await files.check()) ? files : null;
        })();
        hosted.set(key, looking);
      }
      found = await looking;
    }
    /* A pick made meanwhile stands. */
    if (this.files === undefined) this.files = found;
    if (!this.gone) this.changed();
  }

  private async readStretch(from: number, to: number, basesPerPixel: number) {
    const files = this.files;
    if (!files) return;
    const stretch = await files.read(this.pangenome.contig, from, to, basesPerPixel);
    /* The reader stops at the contig's end: what was asked past it is covered too. */
    this.keep(this.stretches, { from: Math.min(from, stretch.from), to: Math.max(to, stretch.to), stretch });
  }

  /* ── One request at a time, the latest wish only ────────────────────────── */
  /* False when nothing is asked: the view's own request was the last one made. */
  /** `afterView`: what is asked is the worker's to do, and waits for the view's own work. */
  private ask(after: number, view: string, run: () => Promise<void>, afterView = false): boolean {
    if (this.failed && view === this.failedView) return false;
    if (!this.busy && view === this.doneView) return false;
    this.wantedAfterView = afterView;
    this.wanted = async () => {
      this.failedView = view;
      await run();
      this.doneView = view;
    };
    if (this.busy) return true;
    if (this.timer) clearTimeout(this.timer);
    this.timer = setTimeout(() => void this.runWanted(), after);
    return true;
  }

  private async runWanted() {
    this.timer = null;
    const run = this.wanted;
    if (!run || this.busy || this.gone) return;
    /* The rows first, and their count: the panel looks again shortly. */
    if (this.wantedAfterView && viewQuietFor() < VIEW_QUIET_MS) {
      this.timer = setTimeout(() => void this.runWanted(), VIEW_LOOK_MS);
      return;
    }
    this.wanted = null;
    this.busy = true;
    try {
      await run();
      this.failed = null;
    } catch (error) {
      this.failed = error instanceof Error ? error.message : String(error);
    }
    this.busy = false;
    if (this.gone) return;
    /* The panel draws again; should the view have moved off what came, it asks again. */
    this.changed();
  }

  private keep<T>(list: T[], item: T) {
    list.unshift(item);
    if (list.length > KEPT) list.length = KEPT;
  }

  private touch<T>(list: T[], item: T) {
    const at = list.indexOf(item);
    if (at > 0) {
      list.splice(at, 1);
      list.unshift(item);
    }
  }
}
