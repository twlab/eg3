import { binBpAt } from "./bins";
import { sequenceSize } from "./nodeDetail";
import { reverseComplement } from "./alignment";

/* ══════════════════════════════════════════════════════════════════════════
   The ref bar: what the graph's own row draws in the linear view.

   The reference's walk as the bars under it are drawn to it: a slate bar
   over the band, a light line where one node ends and the next begins,
   the reference's letters while a base has room for one. At a pixel a
   base or more, where the pointer reads a node, every node break has its
   line, however close. Under a pixel a base, where the pointer reads the
   stretch round it (RefBar.tsx: the hover's bin, the smallest grid bin at
   least SECTION_MIN_PX wide, on the grid from base 0), the walk is drawn
   in those sections, each like a node: a line at each section's edge, in
   the same light ink, and none at a node break (the user, 2026-12-08:
   "Remove node count view and logic, for ref walk zoomed out view,
   separate the ref walk into the split sections using the same style as
   separate nodes"). Until then a break kept its line only where the breaks
   either side were 2 px away or more, and the bins holding the rest took a
   stripe in the bar's middle half shaded by node breaks per kb
   (PLAN-zoomed-out.md, section 7, decided 2026-11-03).

   This file is the rule; RefBar.tsx paints it. Kept apart so the test
   harness can run the rule in node on a saved band and compare it with an
   independent predictor (claude-memory/testing/tools/refBarPredict.ts).
   ══════════════════════════════════════════════════════════════════════════ */

/** From this many pixels a base the pointer reads a node, and every node
    break has its line; under it the walk is drawn in sections. */
export const NODES_FROM_PX_PER_BASE = 1;
/** A section is the hover's bin: the smallest grid bin at least this wide. */
export const SECTION_MIN_PX = 16;
/** The bar's own slate, and a break's or a section edge's line. */
export const REF_INK = "#5b6b8c";
export const LINE_INK = "#c3cbdc";
/** Below this a letter is a smudge, so none is drawn (as BarCanvas.tsx). */
export const SEQUENCE_MIN_SIZE = 4;
/** The most of the bar's height a letter may take (the font's size; its
    ink is some two thirds of that). 0.7 until 2026-12-21, when the user
    asked for the letters as big and sharp as they can be. */
export const LETTER_OF_BAR = 0.9;

/** What the rule reads of a band: the reference walk's steps, where each
    starts along it (refOffset[k], from the band's first base; one more
    entry for its end), and the bases of each node. */
export interface RefWalk {
  origin: number;
  end: number;
  refSteps: ReadonlyArray<{ id: string; reverse: boolean }>;
  refOffset: ReadonlyArray<number>;
  graph: { seq: ReadonlyMap<string, string> };
}

/** The ref bar at one zoom, in reference coordinates. */
export interface RefBarDrawing {
  /** The band the bar covers. */
  origin: number;
  end: number;
  /** Under a pixel a base, the sections' size in bases; 0 at a pixel a base
      or more, where the bar is drawn node by node. */
  sectionBp: number;
  /** Where a line is drawn: the first base of each node but the first at a
      pixel a base or more; each section's first base inside the band
      under it. */
  lines: number[];
  /** Whether the reference's letters are drawn: while a base is at least
      SEQUENCE_MIN_SIZE / 0.6 pixels wide, as the bars' letters are. */
  letters: boolean;
  /** How big a letter is drawn, in CSS pixels, when `letters`. */
  letterSize: number;
}

/** Whether the reference's letters are drawn at `scale` pixels a base, and
    how big: the bars' rule (BarCanvas.tsx), capped by the row's height. */
export function refLetters(scale: number, height: number): { letters: boolean; letterSize: number } {
  const size = Math.min(sequenceSize(scale), height * LETTER_OF_BAR);
  return { letters: size >= SEQUENCE_MIN_SIZE, letterSize: size };
}

/** Where every node break is: the first base of each step but the first,
    along the reference, in order. A step of no bases makes no break. */
export function breaksOf(walk: RefWalk): number[] {
  const out: number[] = [];
  for (let k = 1; k < walk.refSteps.length; k++) {
    const at = walk.origin + walk.refOffset[k];
    if (walk.refOffset[k + 1] > walk.refOffset[k] && at < walk.end) out.push(at);
  }
  return out;
}

/** The sections' size at `scale` pixels a base: the hover's bin under a
    pixel a base, 0 (node by node) from it. */
export const sectionBpAt = (scale: number): number => (scale >= NODES_FROM_PX_PER_BASE ? 0 : binBpAt(scale, SECTION_MIN_PX));

/**
 * The ref bar as the rule gives it at `scale` pixels a base, for a bar
 * `height` CSS pixels tall. Sections sit on the grid from base 0, so the
 * drawing is the same wherever the band sits on the screen.
 */
export function refBarOf(walk: RefWalk, scale: number, height: number): RefBarDrawing {
  const sectionBp = sectionBpAt(scale);
  let lines: number[];
  if (!sectionBp) lines = breaksOf(walk);
  else {
    lines = [];
    for (let at = (Math.floor(walk.origin / sectionBp) + 1) * sectionBp; at < walk.end; at += sectionBp) lines.push(at);
  }
  return { origin: walk.origin, end: walk.end, sectionBp, lines, ...refLetters(scale, height) };
}

/** The reference's bases over [from, to), as the bar shows them: each
    node's on the reference's strand. */
export function refBases(walk: RefWalk, from: number, to: number): string {
  let out = "";
  for (let k = 0; k < walk.refSteps.length && out.length < to - from; k++) {
    const start = walk.origin + walk.refOffset[k];
    const end = walk.origin + walk.refOffset[k + 1];
    if (end <= from || start >= to) continue;
    const step = walk.refSteps[k];
    const raw = walk.graph.seq.get(step.id) ?? "";
    const shown = step.reverse ? reverseComplement(raw) : raw;
    out += shown.slice(Math.max(0, from - start), Math.min(shown.length, to - start));
  }
  return out;
}

/** The step of the reference walk that holds base `bp`, or -1 outside
    the band. The first of two steps at one place, where a step has no
    bases. */
export function refStepAt(walk: RefWalk, bp: number): number {
  if (bp < walk.origin || bp >= walk.end) return -1;
  const at = bp - walk.origin;
  let lo = 0;
  let hi = walk.refSteps.length - 1;
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1;
    if (walk.refOffset[mid] <= at) lo = mid;
    else hi = mid - 1;
  }
  return lo;
}

/** The steps of the reference walk with a base in [from, to): the first
    and one past the last, or null when none. */
export function refStepsIn(walk: RefWalk, from: number, to: number): [number, number] | null {
  const lo = Math.max(from, walk.origin);
  const hi = Math.min(to, walk.end);
  if (hi <= lo) return null;
  const first = refStepAt(walk, lo);
  let last = refStepAt(walk, hi - 1);
  if (first < 0 || last < 0) return null;
  /* A step of no bases at `lo` is before the first with one there. */
  let a = first;
  while (a < last && walk.refOffset[a + 1] <= lo - walk.origin) a++;
  return [a, last + 1];
}
