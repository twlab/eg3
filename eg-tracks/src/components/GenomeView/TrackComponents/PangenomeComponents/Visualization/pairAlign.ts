import type { PlacedPart } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   The bases round the pointer as a comparison: the reference over the
   haplotype, column by column, a set number of columns in one row.

   The look is eg3's genomealign popup (AlignmentCoordinate.tsx; the user,
   2026-12-26: "I want the alleles in the popup to look like the genomealign
   ... theres a set amount of alleles visible in the popup. I want the
   comparison between the ref and hap also, top shows the ref region its
   alleles and end, and bottom row shows the hap"). The bases under the
   pointer's pixel are the highlighted columns, in the middle: one from a
   pixel a base up, two at two bases a pixel, four at four.

   A column is a base of either row, from the row's own parts (rowAlign.ts)
   and nothing else:
   - a part both read, or a changed base: a base in both rows;
   - a white (a deletion): the reference's bases over GAP;
   - a mark (an insertion): GAP over the haplotype's bases, before the base
     at its place;
   - reference no part of the row stands on: the reference's base over
     NONE. Nothing is claimed there, so it is not a deletion.
   A stretch read on the other strand is on the reference's strand, as the
   bar draws it; its own coordinates then fall from left to right.
   ══════════════════════════════════════════════════════════════════════════ */

/** How many columns the card shows: genomealign's ten either side of one. */
export const PAIR_COLS = 21;
/** A base one row lacks where the other has one. */
export const GAP = "-";
/** The haplotype's row where the row has no part: nothing is claimed. */
export const NONE = " ";
/** A base both rows hold the same, between the two rows. */
export const SAME = "|";

export interface PairWindow {
  /** The two rows and the marks between them, a character a column. */
  ref: string;
  hap: string;
  ticks: string;
  /** The highlighted columns: the first, and one past the last. */
  mark: [number, number];
  /** The coordinates of the first and the last base each row shows, left
      to right; null where the row shows no base. The haplotype's fall
      where the stretch is read on the other strand. */
  refEnds: [number, number] | null;
  ownEnds: [number, number] | null;
  /** The highlighted bases' coordinates, lowest and highest: the whole of
      the pointer's bases, also where the window shows only some. */
  refMark: [number, number] | null;
  ownMark: [number, number] | null;
  /** The highlighted bases are more than the window holds: their first
      columns are shown. */
  cut: boolean;
}

interface Column {
  ref: string;
  hap: string;
  /** The reference base's coordinate, or the haplotype's own; null where
      the row has no base in the column. */
  at: number | null;
  own: number | null;
}

const PLACED = new Set<PlacedPart["kind"]>(["match", "mismatch", "replaced", "white", "mark"]);

/** The haplotype's own coordinate of the k-th base a part holds, along the
    bar. */
const ownAt = (part: PlacedPart, k: number): number | null =>
  part.own ? (part.own.reverse ? part.own.to - 1 - k : part.own.from + k) : null;

/**
 * The comparison round the reference bases [from, to) the pointer's pixel
 * covers on a row. `refSeq(a, b)` gives the reference's bases over a
 * stretch of the band, `band` is the band's own stretch: the window stops
 * at its ends. Null where the pointer's bases are outside the band.
 */
export function pairWindow(
  parts: ReadonlyArray<PlacedPart>,
  from: number,
  to: number,
  refSeq: (from: number, to: number) => string,
  band: [number, number],
  cols: number = PAIR_COLS,
): PairWindow | null {
  const a = Math.max(band[0], from);
  const b = Math.min(band[1], Math.max(to, from + 1));
  if (!(b > a)) return null;
  /* Every reference base is a column or more, so `cols` bases either side
     hold every column the window can show. */
  const lo = Math.max(band[0], a - cols);
  const hi = Math.min(band[1], b + cols);
  const inside = parts
    .filter((part) => PLACED.has(part.kind) && !part.span && (part.kind === "mark" ? part.ref >= lo && part.ref < hi : part.ref < hi && part.ref + part.len > lo))
    /* A mark before whatever starts at its base. */
    .sort((x, y) => x.ref - y.ref || Number(y.kind === "mark") - Number(x.kind === "mark"));
  const bases = refSeq(lo, hi);
  const base = (at: number) => bases[at - lo] ?? "N";
  const columns: Column[] = [];
  let at = lo;
  /* Reference no part stands on. */
  const unplaced = (until: number) => {
    for (; at < Math.min(until, hi); at++) columns.push({ ref: base(at), hap: NONE, at, own: null });
  };
  for (const part of inside) {
    if (part.kind === "mark") {
      unplaced(part.ref);
      const seq = part.seq ?? "";
      for (let k = 0; k < seq.length; k++) columns.push({ ref: GAP, hap: seq[k], at: null, own: ownAt(part, k) });
      continue;
    }
    unplaced(part.ref);
    /* The part's bases from where the columns have got to: nothing twice. */
    const start = Math.max(part.ref, at);
    const end = Math.min(part.ref + part.len, hi);
    for (let p = start; p < end; p++) {
      const k = p - part.ref;
      if (part.kind === "white") columns.push({ ref: base(p), hap: GAP, at: p, own: null });
      else if (part.kind === "match") columns.push({ ref: base(p), hap: base(p), at: p, own: ownAt(part, k) });
      else {
        /* Changed bases over the reference they stand on; a replacement
           shorter than its reference leaves the rest without a base. */
        const letter = part.seq?.[k];
        columns.push({ ref: base(p), hap: letter ?? GAP, at: p, own: letter ? ownAt(part, k) : null });
      }
    }
    at = Math.max(at, end);
    /* A replacement longer than its reference: the rest has none over it. */
    if (part.kind === "replaced" && part.seq && part.seq.length > part.len && end === part.ref + part.len)
      for (let k = part.len; k < part.seq.length; k++) columns.push({ ref: GAP, hap: part.seq[k], at: null, own: ownAt(part, k) });
  }
  unplaced(hi);

  /* The pointer's columns: from its first reference base to its last, with
     whatever is inserted between them. */
  const c0 = columns.findIndex((column) => column.at !== null && column.at >= a);
  let c1 = c0;
  for (let c = c0; c >= 0 && c < columns.length; c++) if (columns[c].at !== null && columns[c].at! < b) c1 = c + 1;
  if (c0 < 0 || c1 <= c0) return null;
  const marked = c1 - c0;
  const cut = marked > cols;
  const width = Math.min(cols, columns.length);
  /* The highlight in the middle; the odd column goes to the right. */
  const start = cut ? c0 : Math.max(0, Math.min(columns.length - width, c0 - Math.floor((width - marked) / 2)));
  const shown = columns.slice(start, start + width);
  const ends = (pick: (column: Column) => number | null, list: Column[]): [number, number] | null => {
    const held = list.map(pick).filter((value): value is number => value !== null);
    return held.length ? [held[0], held[held.length - 1]] : null;
  };
  const range = (pick: (column: Column) => number | null): [number, number] | null => {
    const held = columns.slice(c0, c1).map(pick).filter((value): value is number => value !== null);
    return held.length ? [Math.min(...held), Math.max(...held)] : null;
  };
  return {
    ref: shown.map((column) => column.ref).join(""),
    hap: shown.map((column) => column.hap).join(""),
    ticks: shown.map((column) => (column.ref !== GAP && column.hap !== GAP && column.hap !== NONE && column.ref.toUpperCase() === column.hap.toUpperCase() ? SAME : " ")).join(""),
    mark: [c0 - start, Math.min(width, c1 - start)],
    refEnds: ends((column) => column.at, shown),
    ownEnds: ends((column) => column.own, shown),
    refMark: range((column) => column.at),
    ownMark: range((column) => column.own),
    cut,
  };
}
