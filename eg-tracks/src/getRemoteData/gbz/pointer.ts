/* ══════════════════════════════════════════════════════════════════════════
   The pointer: one pass over a walk's steps along a reference walk.

   The rule the linear view places every row by (PLAN-rows.md in
   eg3/claude-memory, 2026-11-03; rowAlign.ts has the full statement), kept
   here, apart from the drawing, so that the worker can run the same pass:
   rule D's versions at a site are tallied from the same bubbles the
   rows are drawn from (subgraph.ts, countCarriers).

   The pointer `p` is the next reference step not yet placed. A step whose
   node the reference reads at or after `p`, on the reference's strand, is
   an anchor: the pending steps before it close as a bubble over the
   reference from `p` to the anchor, `p` moves past it. Such a step on the
   other strand starts an inverted run, taken as far as its steps read the
   reference backwards (rule 2); the run's steps read back to front and
   flipped are a forward walk over the reference it covers, laid out by
   the same pass with `inversions` off. Every other step is pending.

   Passes (2026-12-04, the user's choice "Pass + small mark": copies are
   always passes, never insertion marks). The pass also knows how far along
   the reference it has reached: the first base of the reference node it
   last anchored, or of the first node of its last inverted run. A step that
   reads a reference node at or behind that place, on either strand, ends
   the pass: it and the steps after it are a further pass (`rest`), laid out
   afresh. So does a step of an inverted run that goes on down behind that
   place (the run ends before it), the mirror of the same rule for a pass
   read on the other strand. Nodes the reference reads off the band's walk
   count by where it reads them (`outside`, exact: walkOn.ts referenceRead):
   one ahead is passed over (it stays among the pending steps, at the head
   or the tail, where rule 4 closes a site past the band's edge), so a step
   back into the band after it is behind; one on the other strand ahead
   starts an inverted run that may go on into the band. So only steps that
   read no reference node are ever a site's own side.
   ══════════════════════════════════════════════════════════════════════════ */

/** The reference walk as the pointer reads it: its steps, and for each
    node id every index of the walk that reads it, ascending. */
export interface PointerAxis {
  steps: Array<{ id: string; reverse: boolean }>;
  indexes: Map<string, number[]>;
  /** The reference coordinate of each step's first base, and one more for
      the end: where a node read off the band's walk is compared with the
      band's. Without it the steps' indexes stand in, and nothing off the
      walk is placed. */
  pos?: number[];
  /** Where the reference reads a node off the band's walk: its first base,
      in the coordinates of `pos`; undefined for a node it does not read. The
      reference (CHM13) reads every node on its forward strand. */
  outside?: (id: string) => number | undefined;
}

/** What the pointer needs of a step: its node, and whether the walk reads
    it on the other strand. */
export interface PointerStep {
  node: string;
  reverse: boolean;
}

export type Piece<S extends PointerStep> =
  /** `at`: the step's index in the list that was laid out. */
  | { kind: "anchor"; step: S; k: number; at: number }
  | { kind: "bubble"; pending: S[]; ref: [number, number] }
  | { kind: "inverted"; steps: S[]; ref: [number, number] };

export interface Laid<S extends PointerStep> {
  /** Pending steps before the first anchor or inverted run. */
  head: S[];
  pieces: Piece<S>[];
  /** Pending steps after the last. */
  tail: S[];
  /** The steps from the first that reads reference the pass has passed:
      a further pass of the walk, laid out on its own. */
  rest?: S[];
}

/** The index map of a reference walk; with `pos` and `outside`, what the
    pointer needs to place nodes read off it (PointerAxis). */
export function axisOf(
  steps: Array<{ id: string; reverse: boolean }>,
  pos?: number[],
  outside?: (id: string) => number | undefined,
): PointerAxis {
  const indexes = new Map<string, number[]>();
  steps.forEach((s, k) => {
    const list = indexes.get(s.id);
    if (list) list.push(k);
    else indexes.set(s.id, [k]);
  });
  return { steps, indexes, ...(pos ? { pos } : {}), ...(pos && outside ? { outside } : {}) };
}

/** The first index at or after `from` and before `to` where the reference
    walk reads the node, or -1. */
export function indexAtOrAfter(axis: PointerAxis, id: string, from: number, to: number): number {
  const list = axis.indexes.get(id);
  if (!list) return -1;
  for (const k of list) if (k >= from && k < to) return k;
  return -1;
}

/** The greatest index in [from, before) where the reference walk reads
    the node, or -1: the next node of an inverted run, which goes down. */
export function indexBelow(axis: PointerAxis, id: string, from: number, before: number): number {
  const list = axis.indexes.get(id);
  if (!list) return -1;
  let best = -1;
  for (const k of list) if (k >= from && k < before) best = k;
  return best;
}

/** One pass of the pointer over `steps`, over the reference steps
    [refFrom, refTo). A bubble piece is pushed only where there is
    something to close: pending steps, or reference between the pointer
    and the anchor. Two anchors in a row with neither read the reference
    straight across. With `inversions` on (the walk's own level) the pass
    ends at a step behind where it has reached (`rest`); inside an inverted
    run, with it off, it never does: the run holds no such step. */
export function layOut<S extends PointerStep>(axis: PointerAxis, steps: S[], refFrom: number, refTo: number, inversions: boolean): Laid<S> {
  let p = refFrom;
  /* Where the pass has reached along the reference: the first base of the
     node it last anchored, or of its last run's first node. */
  let reached = -Infinity;
  const at = (k: number) => (axis.pos ? axis.pos[k] : k);
  const outside = inversions ? axis.outside : undefined;
  let pending: S[] = [];
  const pieces: Piece<S>[] = [];
  let head: S[] = [];
  let placed = false;
  const closeBubble = (k: number) => {
    if (!placed) head = pending;
    else if (pending.length || k > p) pieces.push({ kind: "bubble", pending, ref: [p, k] });
    pending = [];
    placed = true;
  };
  /** Whether the band's walk reads the node anywhere in [refFrom, refTo). */
  const readHere = (id: string) => (axis.indexes.get(id) ?? []).some((k) => k >= refFrom && k < refTo);
  /** The greatest index of the band's walk reading the node strictly
      between where the pass has reached and `below`, or -1. */
  const bandBelow = (id: string, below: number) => {
    let best = -1;
    for (const k of axis.indexes.get(id) ?? []) if (k >= refFrom && k < refTo && at(k) < below && at(k) > reached) best = k;
    return best;
  };
  let i = 0;
  while (i < steps.length) {
    const s = steps[i];
    let k = indexAtOrAfter(axis, s.node, p, refTo);
    /* Past a node read off the band ahead of it, the band is behind. */
    if (k >= 0 && at(k) <= reached) k = -1;
    const off = k < 0 && outside && !readHere(s.node) ? outside(s.node) : undefined;
    if (k < 0) {
      if (inversions && (readHere(s.node) || (off !== undefined && off <= reached))) {
        /* Reference the pass has passed: the rest is a further pass. */
        return { head: placed ? head : pending, pieces, tail: placed ? pending : [], rest: steps.slice(i) };
      }
      if (off === undefined || !s.reverse) {
        /* A node the reference does not read, or one it reads off the band
           ahead: pending, the latter at the head or the tail. */
        pending.push(s);
        if (off !== undefined) reached = off;
        i += 1;
        continue;
      }
    } else if (s.reverse === axis.steps[k].reverse) {
      closeBubble(k);
      pieces.push({ kind: "anchor", step: s, k, at: i });
      p = k + 1;
      reached = at(k);
      i += 1;
      continue;
    } else if (!inversions) {
      pending.push(s);
      i += 1;
      continue;
    }
    /* An inverted run: from this step, read on the other strand ahead, down
       along the reference while every step the reference reads is on the
       other strand, lower than the one before and ahead of where the pass
       had reached; steps it does not read may lie between. Its first node
       may be read off the band (past its end), and its last ones too (before
       its start): the run's steps the band reads are its block. */
    const top = k >= 0 ? at(k) : off!;
    let low = top;
    let high = k;
    let bottom = k;
    let lastAt = i;
    for (let t = i + 1; t < steps.length; t++) {
      const st = steps[t];
      const kt = bandBelow(st.node, low);
      if (kt >= 0) {
        if (st.reverse === axis.steps[kt].reverse) break;
        low = at(kt);
        bottom = kt;
        if (high < 0) high = kt;
        lastAt = t;
        continue;
      }
      /* Read on the band's walk, but not below the run and ahead of the
         pass: the run ends (a step behind the pass is a further pass). */
      if (readHere(st.node)) break;
      const there = outside ? outside(st.node) : undefined;
      if (there === undefined) continue;
      if (!st.reverse || there >= low || there <= reached) break;
      low = there;
      lastAt = t;
    }
    const run = steps.slice(i, lastAt + 1);
    if (high < 0) {
      /* A run read wholly off the band: pending, as a node read there is. */
      pending.push(...run);
    } else {
      closeBubble(bottom);
      pieces.push({ kind: "inverted", steps: run, ref: [bottom, high + 1] });
      p = high + 1;
    }
    reached = top;
    i = lastAt + 1;
  }
  if (!placed) head = pending;
  return { head, pieces, tail: placed ? pending : [] };
}

/** An inverted run's steps as the reference sees them: back to front,
    each on the other strand. */
export function flipRun<S extends PointerStep>(run: S[]): S[] {
  return [...run].reverse().map((s) => ({ ...s, reverse: !s.reverse }));
}

/** Where a walk anchors a reference step: `i` the index of the anchoring
    step in the list it was read from, which is the walk's own steps when
    `run` is null, or the flipped steps of the inverted run `run` (an
    index into `runs`) when the anchor lies inside one. A walk stored on
    the other strand is one inverted run over everything it covers, so all
    of its anchors are of that second kind (2026-11-08). */
export interface AnchorAt {
  i: number;
  run: number | null;
  /** Which pass of the walk (0 the first) the anchor is in. */
  pass: number;
}

export interface SiteReads<S extends PointerStep> {
  anchors: Set<number>;
  anchorAt: Map<number, AnchorAt>;
  /** Each inverted run's steps, flipped: as the reference reads them. */
  runs: S[][];
  bubbles: Array<{ k0: number; k1: number; version: S[] }>;
}

/** Every bubble of a walk, with the anchor before and the anchor after
    (PLAN-bubble-sites.md): `k0` and `k1` are the two anchors' reference
    step indexes, `version` the pending steps between them (none for a
    deletion), on the reference's strand (flipped inside an inverted
    run). `anchors` are every reference step the walk anchors, and
    `anchorAt` where, at either level. Both levels of the layout are
    read: the walk's own, and the inside of each inverted run. An
    insertion site is the case k1 = k0 + 1. */
export function siteReads<S extends PointerStep>(axis: PointerAxis, steps: S[]): SiteReads<S> {
  const anchors = new Set<number>();
  const anchorAt = new Map<number, AnchorAt>();
  const runs: S[][] = [];
  const bubbles: Array<{ k0: number; k1: number; version: S[] }> = [];
  const read = (laid: Laid<S>, run: number | null) => {
    /* An anchor's place in the list that was laid out - the walk's steps, or
       an inverted run's flipped ones - is the index the pointer laid it out
       at (`at`). Until 2026-12 it was searched for in the list for every
       anchor, the walk's length squared (PLAN-speed.md). */
    for (const piece of laid.pieces) {
      if (piece.kind === "anchor") {
        anchors.add(piece.k);
        if (!anchorAt.has(piece.k)) anchorAt.set(piece.k, { i: run === null ? base + piece.at : piece.at, run, pass });
      } else if (piece.kind === "bubble") bubbles.push({ k0: piece.ref[0] - 1, k1: piece.ref[1], version: piece.pending });
      else {
        const flipped = flipRun(piece.steps);
        const r = runs.push(flipped) - 1;
        read(layOut(axis, flipped, piece.ref[0], piece.ref[1], false), r);
      }
    }
  };
  /* Each pass of the walk on its own, as the rows are (linearModel.ts):
     a site's two anchors are in one pass. */
  let pass = 0;
  let base = 0;
  let laid = layOut(axis, steps, 0, axis.steps.length, true);
  for (;;) {
    read(laid, null);
    if (!laid.rest) break;
    base = steps.length - laid.rest.length;
    pass += 1;
    laid = layOut(axis, laid.rest, 0, axis.steps.length, true);
  }
  return { anchors, anchorAt, runs, bubbles };
}

/** The walk's steps between two reference steps it anchors, on the
    reference's strand: its own steps when both anchors are at its own
    level, the flipped run's when both lie inside the same inverted run.
    Null when it anchors one or neither, the two in the other order, or
    the two in different runs. */
export function stepsBetween<S extends PointerStep>(reads: SiteReads<S>, steps: S[], k0: number, k1: number): S[] | null {
  return stepsBetweenOf(reads, (from, to) => steps.slice(from, to), k0, k1);
}

/** `stepsBetween` for a walk whose steps are not at hand as a list: `own`
    gives its own steps from one index up to another when they are asked
    for. The band's tally asks this of every walk of every haplotype, and
    most answers are null or a few steps: the whole list need not be made
    for each (PLAN-speed.md). */
export function stepsBetweenOf<S extends PointerStep>(reads: SiteReads<S>, own: (from: number, to: number) => S[], k0: number, k1: number): S[] | null {
  const a = reads.anchorAt.get(k0);
  const b = reads.anchorAt.get(k1);
  if (!a || !b || a.run !== b.run || a.pass !== b.pass || b.i <= a.i) return null;
  return a.run === null ? own(a.i + 1, b.i) : reads.runs[a.run].slice(a.i + 1, b.i);
}

/** How a walk's reads stand to a site: "own", it reads the site's own
    pair of anchors with a bubble between; "others", it has a bubble over
    the stretch with other anchors; "straight", it anchors every reference
    step from the one anchor to the other; "none", it does not reach. */
export function readsSite(reads: { anchors: Set<number>; bubbles: Array<{ k0: number; k1: number }> }, k0: number, k1: number): "own" | "straight" | "others" | "none" {
  if (hasBubble(reads.bubbles, k0, k1)) return "own";
  if (overBubble(reads.bubbles, k0, k1)) return "others";
  for (let k = k0; k <= k1; k++) if (!reads.anchors.has(k)) return "none";
  return "straight";
}

/* A walk's bubbles as the two questions below ask of them, made once a
   list: every site of the band is asked of every walk, and each question
   went over all the walk's bubbles (2026-12-15: half of the tally's time on
   a band of 2,800 sites and walks of 1,300 bubbles). `pairs` holds each
   bubble's two anchors; `starts` the bubbles' left anchors in rising order
   and `reach` the highest right anchor among the bubbles up to each. A
   bubble with an anchor that is not a number answers neither question (no
   comparison holds for it) and is left out. */
interface BubbleIndex {
  size: number;
  pairs: Map<number, Set<number>>;
  starts: number[];
  reach: number[];
}
const bubbleIndexes = new WeakMap<object, BubbleIndex>();
function bubbleIndexOf(bubbles: ReadonlyArray<{ k0: number; k1: number }>): BubbleIndex {
  const known = bubbleIndexes.get(bubbles);
  /* A list that has grown since is indexed again. */
  if (known && known.size === bubbles.length) return known;
  const pairs = new Map<number, Set<number>>();
  const held: Array<{ k0: number; k1: number }> = [];
  for (const b of bubbles) {
    if (Number.isNaN(b.k0) || Number.isNaN(b.k1)) continue;
    held.push(b);
    const ends = pairs.get(b.k0);
    if (ends) ends.add(b.k1);
    else pairs.set(b.k0, new Set([b.k1]));
  }
  held.sort((a, b) => a.k0 - b.k0);
  const starts: number[] = [];
  const reach: number[] = [];
  let highest = -Infinity;
  for (const b of held) {
    if (b.k1 > highest) highest = b.k1;
    starts.push(b.k0);
    reach.push(highest);
  }
  const index = { size: bubbles.length, pairs, starts, reach };
  bubbleIndexes.set(bubbles, index);
  return index;
}

/** Whether one of a walk's bubbles lies between exactly these two anchors. */
export function hasBubble(bubbles: ReadonlyArray<{ k0: number; k1: number }>, k0: number, k1: number): boolean {
  return bubbleIndexOf(bubbles).pairs.get(k0)?.has(k1) ?? false;
}

/** Whether one of a walk's bubbles lies over part of the stretch between
    two reference steps: it starts before k1 and ends after k0. */
export function overBubble(bubbles: ReadonlyArray<{ k0: number; k1: number }>, k0: number, k1: number): boolean {
  const { starts, reach } = bubbleIndexOf(bubbles);
  /* How many bubbles start before k1: the highest any of them reaches. */
  let lo = 0;
  let hi = starts.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (starts[mid] < k1) lo = mid + 1;
    else hi = mid;
  }
  return lo > 0 && reach[lo - 1] > k0;
}
