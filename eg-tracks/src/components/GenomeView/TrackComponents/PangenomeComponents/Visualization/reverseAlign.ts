import type { PlacedPart, RowBubble } from "./rowAlign";
import { chipKindOf } from "./chipKind";
import type { ChipKind } from "./chipKind";

/* ══════════════════════════════════════════════════════════════════════════
   A stretch read on the other strand, as the card shows it: the reference
   forward, the stretch flipped under it, column by column.

   The bars never flip anything (claude-memory/PLAN-remastered-2.md section
   4, the user, 2026-11-14): a stretch a walk reads on the other strand - an
   inverted run inside a row, or a whole reverse pass - is one block there,
   in the walk's own order. The flip lives here only. rowAlign.ts has
   already placed the run's steps, read back to front with every strand
   flipped, as a forward walk over the reference the run covers: the run is
   one `inverted` part, and the parts inside it are flagged `inverted`.
   Those parts, in the reference's order, are the card's segments.

   A column is a base of either row. A match, a mismatch and a replacement
   take their bases' columns on both rows; a white (reference the stretch
   skips) takes its reference bases' columns with none of the haplotype's;
   a mark (bases with no room on the reference) takes its own bases'
   columns with none of the reference's, before whatever starts at its
   place. So the card has room for what the bar has none for.
   ══════════════════════════════════════════════════════════════════════════ */

export type AlignKind = "match" | "mismatch" | "replaced" | "white" | "mark" | "none";

export interface AlignSeg {
  kind: AlignKind;
  /** Its first column, and one past its last. */
  c0: number;
  c1: number;
  /** The reference it stands on; a mark's is empty, at its place. */
  ref: number;
  refLen: number;
  /** Each row's bases, a column each; empty where the row has none. */
  refSeq: string;
  hapSeq: string;
  /** Its bases in the haplotype's own coordinates, lowest first: they fall
      along the columns, the stretch being read backward. Null for a white. */
  own: { from: number; to: number } | null;
  nodes: string[];
  /** Its bubble among the row's, null for a node both read. */
  bubble: number | null;
  /** A mismatch's kind, which its chip says by its colour (chipKind.ts). */
  chip?: ChipKind;
}

/** What differs inside the stretch, by bubble. */
export interface AlignCounts {
  snv: number;
  mnv: number;
  deletion: number;
  insertion: number;
  delins: number;
}

export interface ReverseAlignment {
  /** The reference the stretch covers. */
  ref: [number, number];
  /** Its own range, lowest first; read from `to` down to `from`. */
  own: { from: number; to: number } | null;
  cols: number;
  segs: AlignSeg[];
  counts: AlignCounts;
}

const INSIDE = new Set<PlacedPart["kind"]>(["match", "mismatch", "replaced", "white", "mark"]);

/**
 * The card's columns for one run of a row. `refSeq(from, to)` gives the
 * reference's bases over a stretch of the band.
 */
export function reverseAlignment(
  row: { parts: PlacedPart[]; bubbles: RowBubble[] },
  run: PlacedPart,
  refSeq: (from: number, to: number) => string,
): ReverseAlignment {
  const from = run.ref;
  const to = run.ref + run.len;
  const inside = row.parts
    .filter((part) => part.inverted && INSIDE.has(part.kind) && part.ref >= from && part.ref + (part.kind === "mark" ? 0 : part.len) <= to)
    /* A mark before whatever starts at its base. */
    .sort((a, b) => a.ref - b.ref || Number(b.kind === "mark") - Number(a.kind === "mark"));
  const segs: AlignSeg[] = [];
  let cols = 0;
  let at = from;
  const push = (seg: Omit<AlignSeg, "c0" | "c1">) => {
    const width = Math.max(seg.refSeq.length, seg.hapSeq.length);
    if (width <= 0) return;
    segs.push({ ...seg, c0: cols, c1: cols + width });
    cols += width;
  };
  /* Reference of the run no part stands on: nothing is claimed of it. */
  const unplaced = (until: number) => {
    if (until > at) push({ kind: "none", ref: at, refLen: until - at, refSeq: refSeq(at, until), hapSeq: "", own: null, nodes: [], bubble: null });
  };
  for (const part of inside) {
    const own = part.own ? { from: part.own.from, to: part.own.to } : null;
    if (part.kind === "mark") {
      unplaced(part.ref);
      at = Math.max(at, part.ref);
      push({ kind: "mark", ref: part.ref, refLen: 0, refSeq: "", hapSeq: part.seq ?? "", own, nodes: part.nodes, bubble: part.bubble });
      continue;
    }
    unplaced(part.ref);
    const bases = refSeq(part.ref, part.ref + part.len);
    const chip = chipKindOf(part, row.bubbles);
    push({
      kind: part.kind as AlignKind,
      ref: part.ref,
      refLen: part.len,
      refSeq: bases,
      hapSeq: part.kind === "white" ? "" : part.kind === "match" ? bases : (part.seq ?? ""),
      own,
      nodes: part.nodes,
      bubble: part.bubble,
      ...(chip ? { chip } : {}),
    });
    at = Math.max(at, part.ref + part.len);
  }
  unplaced(to);

  const counts: AlignCounts = { snv: 0, mnv: 0, deletion: 0, insertion: 0, delins: 0 };
  const seen = new Set<number>();
  for (const seg of segs) {
    if (seg.bubble === null || seg.kind === "match" || seen.has(seg.bubble)) continue;
    seen.add(seg.bubble);
    const bubble = row.bubbles[seg.bubble];
    if (!bubble) continue;
    if (bubble.cls === "deletion") counts.deletion += 1;
    else if (bubble.cls === "insertion") counts.insertion += 1;
    else if (bubble.cls === "substitution") counts[bubble.aligned && bubble.aligned.hapMiddle > 1 ? "mnv" : "snv"] += 1;
    else counts.delins += 1;
  }
  return { ref: [from, to], own: run.own ? { from: run.own.from, to: run.own.to } : null, cols, segs, counts };
}

/** The segment standing on a reference base: never a mark, which takes no
    room there. -1 outside the stretch. */
export function segAt(alignment: ReverseAlignment, bp: number): number {
  const { segs } = alignment;
  let lo = 0;
  let hi = segs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].ref + segs[mid].refLen > bp) hi = mid;
    else lo = mid + 1;
  }
  return lo < segs.length && segs[lo].ref <= bp ? lo : -1;
}

/** The first segment reaching past a column. */
export function segAtColumn(alignment: ReverseAlignment, column: number): number {
  const { segs } = alignment;
  let lo = 0;
  let hi = segs.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (segs[mid].c1 > column) hi = mid;
    else lo = mid + 1;
  }
  return Math.min(lo, segs.length - 1);
}

/** The own coordinate of the haplotype's base in a segment's k-th column:
    the stretch is read backward, so they fall. */
export const ownAtColumn = (seg: AlignSeg, k: number): number | null => (seg.own && k < seg.hapSeq.length ? seg.own.to - 1 - k : null);

/* ── The hover outline inside a block ─────────────────────────────────── */

/**
 * The stretch of the reference a pointer on a base of the run is about:
 * the segment standing on that base - a node both read, a change, a
 * deletion, or reference the run was not placed on. Null outside the run.
 *
 * The block is one block still, and the pointer reads it whole for its
 * card; only the outline is this piece (the user, 2026-12-07: "highlight
 * just the correct area of the is_reversed instead of hovering the whole
 * is_reversed stretch ... We are not messing with the data, just the hover
 * area"). It is the piece the card's alignment marks as under the pointer.
 */
export function segSpan(alignment: ReverseAlignment, bp: number): [number, number] | null {
  const index = segAt(alignment, bp);
  if (index < 0) return null;
  const seg = alignment.segs[index];
  return [seg.ref, seg.ref + seg.refLen];
}

/**
 * Zoomed out, what a pointer on a base of the run is about: as on a
 * stretch read forward (the user, 2026-12-07: "it should follow the same
 * rule as hovering for forward"), a deletion's white gap under the pointer
 * is that gap, and anywhere else it is the chunk of the bar round the
 * pointer - `chunkBp` bases on the one grid from base 0, the forward
 * stretches' own (LinearView.tsx binAt). The chunk is cut at the run's
 * ends, the card being the run's.
 */
export function chunkSpan(alignment: ReverseAlignment | null, run: { ref: number; len: number }, bp: number, chunkBp: number): [number, number] {
  const index = alignment ? segAt(alignment, bp) : -1;
  const seg = index < 0 ? null : alignment!.segs[index];
  if (seg && seg.kind === "white" && seg.refLen > 0) return [seg.ref, seg.ref + seg.refLen];
  const k = Math.floor(bp / chunkBp);
  return [Math.max(run.ref, k * chunkBp), Math.min(run.ref + run.len, (k + 1) * chunkBp)];
}

/**
 * A piece of a block as its outline's sides, in the bar's pixels: never
 * past the block's ends (with the gaps shown a block is cut at a gap, and a
 * piece may go on past it), and at least `minPx` wide where the block has
 * the room, round the piece's middle, so a piece under a pixel can be seen.
 */
export function spanInBlock(block: { left: number; right: number }, left: number, right: number, minPx: number): { x: number; width: number } {
  let a = Math.max(block.left, Math.min(left, right));
  let b = Math.min(block.right, Math.max(left, right));
  if (b - a < minPx) {
    a = Math.round((a + b) / 2 - minPx / 2);
    b = a + minPx;
    if (a < block.left) {
      a = block.left;
      b = a + minPx;
    }
    if (b > block.right) {
      b = block.right;
      a = Math.max(block.left, b - minPx);
    }
  }
  return { x: a, width: b - a };
}
