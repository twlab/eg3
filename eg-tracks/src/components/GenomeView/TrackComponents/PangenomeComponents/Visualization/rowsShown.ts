import { useSyncExternalStore } from "react";
import type { LinearLane, Row } from "./linearModel";
import { OWN_SITE_BP } from "./rowAlign";
import type { Jump } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   Which passes of a haplotype the linear view draws by default, and where
   (PLAN-copies-simple.md section 2 in eg3/claude-memory).

   A haplotype whose own sequence holds a stretch of the reference more than
   once comes through the band once per copy, and each pass is a row
   (linearModel.ts). By default the view draws the haplotype on one line;
   its legend's "+N copies" shows every pass as a row of its own (the user,
   2026-12-04: "there should NEVER be two rows when we are not showing
   copies"). The line is made of pieces, each a stretch of one pass, chosen
   at each reference position by a rule that gives the same pass in every
   band and at every zoom that holds the position (2026-12-04):

   1. A pass covers a position if it reads it - a base it anchors, or a block
      it reads on the other strand - or if a site of its own no longer than
      OWN_SITE_BP spans it (the site's white and its mark included). A longer
      site covers nothing, and nor does a walk white across the band from the
      search (a span).
      A band holding the position holds every pass that reads it, and the
      walk-on carries a pass cut at the band's edge on to where it comes
      back (walkOn.ts), so the band sees every such site with an anchor in
      it. Not yet one lying over the whole band while the haplotype has
      another pass in it: the fetch's reach is open (2026-12-04).
   2. Of the passes covering a position, one read on the reference's strand
      before one read on the other, then the contig's name (plain ascending
      string order), then the lowest own coordinate there (a site ranks by
      the own coordinate just after it), then the row's place, for exact
      ties. Nothing else: no width, no band. The name comes before the own
      coordinate since the evening of 2026-12-04: own coordinates of two
      contigs cannot be compared, and a contig's start (own 0) won over
      every other contig.
   3. Where no pass covers a position, the line is empty there. A longer
      site's white is not drawn: a band sees such a site only if it holds
      the walk on one side of it, and a band lying inside the site need not,
      so the white would come and go as the view is panned (2026-12-04).
      The empty stretch reads as a deletion; "+N copies" shows every pass
      whole, its whites included.

   Consecutive positions drawn from one pass are one piece. The pieces are
   drawn on one line, each pass clipped to its pieces (LinearView.tsx). Two
   pieces of different passes that meet are drawn side by side with nothing
   between them: until 2026-12-05 two slanted grey strokes, a break (the
   user: "what are the slanted grey lines suppose to show? remove it"). No
   base of one pass is laid on another's, each piece answers the pointer
   with its own pass, and where a pass ends because its path goes on as a
   further pass its end has a small mark (passEnds).
   Tube view reads every row, as before (tubeModel.ts).

   Until 2026-12-04 the widest pass in the band was drawn whole: which pass
   that was depended on the band, so a pan could swap the pass, and the
   stretch of a pass lying beside it was left blank.
   ══════════════════════════════════════════════════════════════════════════ */

/** A stretch of the reference [from, to) a pass covers, and how it ranks
    there: on which strand, and its own coordinate at `from` with the step
    a base along (0 for a site, which ranks by one own coordinate). */
export interface Cover {
  from: number;
  to: number;
  reverse: boolean;
  own: number;
  slope: number;
  contig: string;
}
/** A piece of the line: `row` is drawn over the reference [from, to). */
export interface Piece {
  row: number;
  from: number;
  to: number;
}

/** A pass's covers, from its placed parts and its sites. */
export function coversOf(row: Pick<Row, "contig" | "ownFrom" | "parts" | "bubbles" | "outOfBand">): Cover[] {
  const covers: Cover[] = [];
  const contig = row.contig;
  const anchors = row.parts.filter((part) => part.kind === "match" && part.bubble === null && !part.inverted && !part.span && part.own);
  /* A site ranks by the own coordinate just after it: the anchor after's
     first base, or past the anchor before by the site's own bases - the same
     number whichever anchor the band holds. */
  /* The anchors by where each starts and by where each ends on the
     reference, the first of them at a place: looked up for every site, so
     found once a pass (made at the first site that asks), not by going over
     all the anchors for each site (2026-12-15: a pass of 1,300 sites and
     3,400 anchors did that search 1,300 times). */
  let anchorStarting: Map<number, (typeof anchors)[number]> | null = null;
  let anchorEnding: Map<number, (typeof anchors)[number]> | null = null;
  const ownAfter = (from: number, to: number, bases: number): number => {
    if (!anchorStarting || !anchorEnding) {
      anchorStarting = new Map();
      anchorEnding = new Map();
      for (const part of anchors) {
        /* A place that is not a number matched nothing before (=== never
           does), so it is left out: a Map would find it. */
        const start = part.ref;
        const end = part.ref + part.len;
        if (!Number.isNaN(start) && !anchorStarting.has(start)) anchorStarting.set(start, part);
        if (!Number.isNaN(end) && !anchorEnding.has(end)) anchorEnding.set(end, part);
      }
    }
    const after = anchorStarting.get(to);
    if (after?.own) return after.own.from;
    const before = anchorEnding.get(from);
    if (before?.own) return before.own.to + bases;
    return row.ownFrom;
  };
  const site = (from: number, to: number, bases: number, own?: number) => {
    if (to <= from || to - from > OWN_SITE_BP) return;
    covers.push({ from, to, reverse: false, own: own ?? ownAfter(from, to, bases), slope: 0, contig });
  };
  for (const part of anchors) covers.push({ from: part.ref, to: part.ref + part.len, reverse: false, own: part.own!.from, slope: 1, contig });
  for (const part of row.parts) {
    /* An inversion found from bases (baseNames.ts) is a piece of a site of
       the walk's own nodes, not a stretch the walk reads on the other
       strand: the rows are chosen as with the check off. */
    if (part.kind === "inverted" && !part.byBases) covers.push({ from: part.ref, to: part.ref + part.len, reverse: true, own: part.own ? part.own.to : row.ownFrom, slope: -1, contig });
  }
  /* The sites at the walk's own level: inside an inverted run the block
     covers all. */
  /* A site the graph's edges cut into pieces (rowAlign.ts `within`) is one
     site here, whole: its pieces have no anchor between them to rank by. */
  const cutSites = new Map<string, { from: number; to: number; bases: number; own?: number }>();
  for (const bubble of row.bubbles) {
    if (bubble.inverted || (bubble.cls === "inversion" && !bubble.byBases)) continue;
    if (!bubble.within) {
      site(bubble.refAt, bubble.refAt + bubble.refLen, bubble.hapSeq.length, bubble.ownAfter);
      continue;
    }
    const key = `${bubble.within.refAt}:${bubble.within.refLen}:${bubble.within.steps[0]}:${bubble.within.steps[1]}`;
    const whole = cutSites.get(key) ?? { from: bubble.within.refAt, to: bubble.within.refAt + bubble.within.refLen, bases: 0, own: bubble.ownAfter };
    whole.bases += bubble.hapSeq.length;
    cutSites.set(key, whole);
  }
  for (const whole of cutSites.values()) site(whole.from, whole.to, whole.bases, whole.own);
  for (const out of row.outOfBand) if (!out.turns) site(out.refFrom, out.refTo, 0);
  return covers;
}

/** Rule 2's key at a place: whether `a` ranks before `b`. */
function ranksBefore(a: Cover, ra: number, b: Cover, rb: number, at: number): boolean {
  if (a.reverse !== b.reverse) return !a.reverse;
  if (a.contig !== b.contig) return a.contig < b.contig;
  const oa = a.own + a.slope * (at - a.from);
  const ob = b.own + b.slope * (at - b.from);
  if (oa !== ob) return oa < ob;
  return ra < rb;
}

/**
 * The line's pieces from each pass's covers (rules 1 to 3), in reference
 * order, consecutive stretches of one pass made one.
 */
export function piecesFrom(rows: ReadonlyArray<Cover[]>): Piece[] {
  const points = new Set<number>();
  const lists = rows.map((covers) => {
    for (const one of covers) {
      points.add(one.from);
      points.add(one.to);
    }
    return [...covers].sort((p, q) => p.from - q.from);
  });
  const at = [...points].sort((p, q) => p - q);
  const pieces: Piece[] = [];
  /* Each pass's covers are walked once along the reference: the first that
     may still hold a place. */
  const next = lists.map(() => 0);
  const holding = (list: Cover[], k: number, x: number): [Cover | null, number] => {
    while (k < list.length && list[k].to <= x) k += 1;
    return [k < list.length && list[k].from <= x ? list[k] : null, k];
  };
  for (let i = 0; i + 1 < at.length; i++) {
    const x = at[i];
    const xn = at[i + 1];
    const held: Array<{ row: number; cover: Cover }> = [];
    lists.forEach((list, row) => {
      const [cover, k] = holding(list, next[row], x);
      next[row] = k;
      if (cover) held.push({ row, cover });
    });
    if (!held.length) continue;
    /* No cover starts or ends inside [x, xn), but two passes' own
       coordinates there can cross - a base read and another pass's site,
       whose own coordinate stays - and the lowest changes where they do:
       the first place each pair's order turns starts a stretch of its own,
       so the pass drawn is the rule's at every place, whatever stretches a
       band cut the covers into. */
    const starts = new Set([x]);
    for (let p = 0; p < held.length; p++) {
      for (let q = p + 1; q < held.length; q++) {
        const a = held[p].cover;
        const b = held[q].cover;
        /* Only one contig's own coordinates are compared (rule 2). */
        if (a.reverse !== b.reverse || a.contig !== b.contig || a.slope === b.slope) continue;
        const cross = (b.own - b.slope * b.from - (a.own - a.slope * a.from)) / (a.slope - b.slope);
        for (const s of [Math.ceil(cross), Math.floor(cross) + 1]) if (s > x && s < xn) starts.add(s);
      }
    }
    const subs = [...starts].sort((p, q) => p - q);
    subs.forEach((from, k) => {
      const to = k + 1 < subs.length ? subs[k + 1] : xn;
      let best = held[0];
      for (const one of held) if (ranksBefore(one.cover, one.row, best.cover, best.row, from)) best = one;
      const last = pieces[pieces.length - 1];
      if (last && last.row === best.row && last.to === from) last.to = to;
      else pieces.push({ row: best.row, from, to });
    });
  }
  return pieces;
}

/* ── A lane as the view draws it ──────────────────────────────────────── */

const piecesByLane = new WeakMap<LinearLane, Piece[]>();
/** A haplotype's line by default: its pieces, rows by their place in the lane. */
export function lanePieces(lane: LinearLane): Piece[] {
  let pieces = piecesByLane.get(lane);
  if (!pieces) piecesByLane.set(lane, (pieces = lane.isReference ? [] : piecesFrom(lane.rows.map(coversOf))));
  return pieces;
}
/** The places of a lane's rows that have a piece of the line, in order. */
export function shownRows(lane: LinearLane): number[] {
  return [...new Set(lanePieces(lane).map((piece) => piece.row))].sort((p, q) => p - q);
}
/** How many of a lane's passes the line leaves out: "+N copies". */
export const hiddenRows = (lane: LinearLane): number => (lane.isReference ? 0 : lane.rows.length - shownRows(lane).length);

/* ── Where a pass on the line ends ────────────────────────────────────── */

/** Where a pass drawn on the line ends because its path goes on as a
    further pass (2026-12-04, the user's "Pass + small mark"): the walk reads
    reference the pass has passed, or goes on to reference past the band and
    comes back (rowAlign.ts, a jump at the pass's right end). `pass` is the
    pass's number among the haplotype's (Row.pass.n), `next` the further
    pass's. */
export interface PassEnd {
  pass: number;
  next: number | null;
  at: number;
  jump: Jump;
}

/**
 * The pass ends a lane as the view draws it (laneInView) shows on its line:
 * a pass with a jump at its right end, where one of its pieces reaches that
 * place. Also where the piece that starts there is the further pass itself
 * (a copy read again from that place on): until 2026-12-05 the break drawn
 * between the two said it and there was no mark; the break is gone, and
 * without the mark nothing on the line would say the path turns back there.
 * None with every row shown: each pass is a row of its own there.
 */
export function passEnds(lane: LinearLane): PassEnd[] {
  if (lane.isReference || !lane.rows.some((row) => row.pieces)) return [];
  const all = lane.whole?.rows ?? lane.rows;
  const out: PassEnd[] = [];
  for (const row of lane.rows) {
    const jump = row.jumps.find((one) => one.side === "right" && !one.before);
    if (!jump || !(row.pieces ?? []).some(([from, to]) => from < jump.ref && jump.ref <= to)) continue;
    const after = all.find((one) => one.pass.n === row.pass.n + 1);
    /* The further pass itself, not a later one: a pass with nothing in the
       band between makes the next row a later pass. */
    const next = after && after.continued && !after.undrawnBefore ? after.pass.n : null;
    out.push({ pass: row.pass.n, next, at: jump.ref, jump });
  }
  return out.sort((p, q) => p.at - q.at);
}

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
 * A lane as the linear view draws it now. By default, the lane with the
 * passes that have a piece of the line, each numbered by its place among
 * them (`index`; `pass` keeps its number among all the haplotype's passes)
 * and carrying its `pieces`, which the view cuts it to - one pass too, so
 * what it draws past its pieces is not drawn; with more than one such pass,
 * `oneLine`. With every row shown, the lane itself when no pass is left out,
 * else the lane with a ruler asked for above each contig that has a pass
 * left out and more than one row (`ruled`): a ruler over one row says
 * nothing (the user, 2026-12-02: "drop the ruler for a contig with one
 * row"). Both made lanes carry the lane with every row as `whole`. The
 * reference's lane is itself. The same object for the same lane and state.
 */
export function laneInView(lane: LinearLane): LinearLane {
  if (lane.isReference) return lane;
  const shown = shownRows(lane);
  const hidden = hiddenRows(lane);
  if (hidden === 0 && allRowsShown(lane.key)) return lane;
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
  if (!made) {
    const pieces = lanePieces(lane);
    const rows = shown.map((n, at) => ({ ...lane.rows[n], index: at, pieces: pieces.filter((piece) => piece.row === n).map((piece): [number, number] => [piece.from, piece.to]) }));
    closedLanes.set(lane, (made = { ...lane, whole: lane, rows, ...(rows.length > 1 ? { oneLine: true } : {}) }));
  }
  return made;
}
