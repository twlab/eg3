import { useSyncExternalStore } from "react";
import type { LinearLane } from "./linearModel";

/* ══════════════════════════════════════════════════════════════════════════
   Which rows of a haplotype the linear view draws (PLAN-copies-simple.md in
   eg3/claude-memory).

   A haplotype whose own sequence holds a stretch of the reference more than
   once comes through the fetched band once per copy, and each pass is a row
   (linearModel.ts). By default the view draws a row only where it shows
   reference no drawn row shows already; the haplotype's legend has a control
   that shows every row, with a ruler of the haplotype's own coordinates
   (copyRuler.ts). The choice is made from the fetched rows alone: nothing is
   read beyond the fetch (the user, 2026-12-02: "If we only get one walk path
   then we know its not a copy. if we get multiple paths using the same
   nodeid in the same hap then we just draw one of them").

   A row's reference span is the stretch of the reference from the first to
   the last reference base it is placed on (`row.anchored`). Spans, not the
   bases read: copies differ from each other by small deletions, so counted
   base by base almost every copy would hold a base no other does.

   The rule, for one haplotype's rows in one band:
   1. one row: drawn;
   2. a row with no span (white over the whole band): drawn;
   3. a row is drawn when part of its span lies in no other row's span: that
      part is reference the haplotype reads once in the fetch. Of copies side
      by side, the row reaching farthest left and the row reaching farthest
      right are drawn by this;
   4. while part of the reference the rows span is in no drawn row, the row
      spanning the most of what is missing is added; on a tie a row read on
      the reference's strand before one read on the other, then the first in
      own order: where the fetch holds only copies, which one is drawn does
      not matter;
   5. every other row is hidden: all it spans is drawn in another row.

   Tube view reads every row, as before (tubeModel.ts).
   ══════════════════════════════════════════════════════════════════════════ */

/** A row's reference span, lowest first, both ends reference positions the
    row is placed on; null for a row placed on none. */
export type Span = readonly [number, number] | null;

type Range = [number, number];

/** Ranges joined where they touch or overlap, in order. */
function joined(ranges: ReadonlyArray<Range>): Range[] {
  const out: Range[] = [];
  for (const [from, to] of [...ranges].sort((p, q) => p[0] - q[0] || p[1] - q[1])) {
    const last = out[out.length - 1];
    if (last && from <= last[1]) last[1] = Math.max(last[1], to);
    else out.push([from, to]);
  }
  return out;
}

/** What of `ranges` lies in none of `taken`; both joined. */
function less(ranges: ReadonlyArray<Range>, taken: ReadonlyArray<Range>): Range[] {
  const out: Range[] = [];
  for (const [from, to] of ranges) {
    let at = from;
    for (const [t0, t1] of taken) {
      if (t1 <= at) continue;
      if (t0 >= to) break;
      if (t0 > at) out.push([at, t0]);
      at = Math.max(at, t1);
    }
    if (to > at) out.push([at, to]);
  }
  return out;
}

/** How much of `range` lies in `ranges`. */
const shared = (range: Range, ranges: ReadonlyArray<Range>): number => ranges.reduce((n, [from, to]) => n + Math.max(0, Math.min(to, range[1]) - Math.max(from, range[0])), 0);

/**
 * The rows drawn by default, as places among the rows given, in order.
 * `spans` are the rows' reference spans, in the lane's order (own order);
 * `reverse` says which rows read the reference on the other strand from end
 * to end (`row.flipped`).
 */
export function rowsToShow(spans: ReadonlyArray<Span>, reverse: ReadonlyArray<boolean> = []): number[] {
  if (spans.length <= 1) return spans.map((_, n) => n);
  /* A span's last position is one the row is placed on, so it counts. */
  const ranges = spans.map((span): Range | null => (span ? [span[0], span[1] + 1] : null));
  const shown = new Set<number>();
  ranges.forEach((range, n) => {
    /* Rule 2. */
    if (!range) {
      shown.add(n);
      return;
    }
    /* Rule 3: part of it is in no other row's span. */
    const others = joined(ranges.filter((other, k): other is Range => k !== n && other !== null));
    if (less([range], others).length) shown.add(n);
  });
  /* Rule 4. */
  const all = joined(ranges.filter((range): range is Range => range !== null));
  for (;;) {
    const missing = less(all, joined([...shown].map((n) => ranges[n]).filter((range): range is Range => range !== null)));
    if (!missing.length) break;
    let best = -1;
    let most = 0;
    ranges.forEach((range, n) => {
      if (!range || shown.has(n)) return;
      const covers = shared(range, missing);
      if (covers > most || (covers === most && covers > 0 && !!reverse[best] && !reverse[n])) {
        most = covers;
        best = n;
      }
    });
    if (best < 0) break;
    shown.add(best);
  }
  return [...shown].sort((p, q) => p - q);
}

/* ── A lane as the view draws it ──────────────────────────────────────── */

const shownByLane = new WeakMap<LinearLane, number[]>();
/** The places of a lane's rows drawn by default. */
export function shownRows(lane: LinearLane): number[] {
  let shown = shownByLane.get(lane);
  if (!shown) shownByLane.set(lane, (shown = rowsToShow(
      lane.rows.map((row) => row.anchored),
      lane.rows.map((row) => row.flipped),
    )));
  return shown;
}
/** How many of a lane's rows the default view hides. */
export const hiddenRows = (lane: LinearLane): number => (lane.isReference ? 0 : lane.rows.length - shownRows(lane).length);

/* The haplotypes whose every row is shown, by lane key, for the session:
   the choice holds across pans and fetches. */
const open = new Set<string>();
const listeners = new Set<() => void>();
/** A test's switch, set on the window before the page loads: every
    haplotype's rows are shown (claude-memory/testing/tools/browser). */
const everyRow = (): boolean => (globalThis as { __pgvAllRows?: boolean }).__pgvAllRows === true;

/** Whether every row of a haplotype is shown. */
export const allRowsShown = (key: string): boolean => everyRow() || open.has(key);

/** Shows every row of a haplotype, or goes back to the default rows. */
export function toggleRows(key: string): void {
  if (open.has(key)) open.delete(key);
  else open.add(key);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
/** Whether every row of the haplotype is shown; the caller renders again
    when that changes. False for no haplotype. */
export function useAllRows(key: string | null | undefined): boolean {
  const read = () => !!key && allRowsShown(key);
  return useSyncExternalStore(subscribe, read, read);
}

const closedLanes = new WeakMap<LinearLane, LinearLane>();
const openLanes = new WeakMap<LinearLane, LinearLane>();

/**
 * A lane as the linear view draws it now. With no hidden row, the lane
 * itself. By default, the lane with only its drawn rows, each numbered by
 * its place among them (`index`; `pass` keeps its number among all the
 * haplotype's rows). With every row shown, the lane with a ruler asked for
 * above each contig that has a hidden row and more than one row (`ruled`):
 * a ruler over one row says nothing (the user, 2026-12-02: "drop the ruler
 * for a contig with one row"). Both carry the lane with every row as
 * `whole`. The same object for the same lane and state.
 */
export function laneInView(lane: LinearLane): LinearLane {
  if (hiddenRows(lane) === 0) return lane;
  const shown = shownRows(lane);
  if (allRowsShown(lane.key)) {
    let made = openLanes.get(lane);
    if (!made) {
      const kept = new Set(shown);
      const rowsOn = (contig: string) => lane.rows.filter((row) => row.contig === contig).length;
      const ruled = [...new Set(lane.rows.filter((_, n) => !kept.has(n)).map((row) => row.contig))].filter((contig) => rowsOn(contig) > 1);
      openLanes.set(lane, (made = { ...lane, whole: lane, ruled }));
    }
    return made;
  }
  let made = closedLanes.get(lane);
  if (!made) closedLanes.set(lane, (made = { ...lane, whole: lane, rows: shown.map((n, at) => ({ ...lane.rows[n], index: at })) }));
  return made;
}
