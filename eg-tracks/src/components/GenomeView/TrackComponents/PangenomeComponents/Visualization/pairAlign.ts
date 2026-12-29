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
/** The columns once a pixel holds more bases (the user, 2026-12-28: "is it
    possible to implement the genome align allele comparison for the full
    limit of 500kb view? You can extend the amount of alleles compared"):
    41 from six bases a pixel, 61 from twenty-six, so the pointer's bases
    keep eight or more of the others either side while they fit. Three
    widths, so the card changes width at two zooms and nowhere else. */
export const PAIR_COLS_WIDE = 41;
export const PAIR_COLS_MOST = 61;
export const pairCols = (bases: number) => (bases <= PAIR_COLS - 16 ? PAIR_COLS : bases <= PAIR_COLS_WIDE - 16 ? PAIR_COLS_WIDE : PAIR_COLS_MOST);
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
  /** The highlighted bases are more than the window holds: every column
      shown is one of them. The window is then on the first place among
      them where the two rows differ, in its middle; where they do not
      differ, on their middle. */
  cut: boolean;
}

interface Column {
  ref: string;
  hap: string;
  /** The reference base's coordinate, or the haplotype's own; null where
      the row has no base in the column. */
  at: number | null;
  own: number | null;
  /** An inserted base: the mark it is of, and which of its bases. */
  mark?: PlacedPart;
  k?: number;
}

/** The pointer on an insertion's own bases, which stand on no base of the
    reference: the mark, and which of its bases, from `from` to before
    `to`. */
export interface PairInsert {
  part: PlacedPart;
  from: number;
  to: number;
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
 *
 * With `insert` the pointer is on an insertion's own bases instead (drawn
 * in the gap opened for them, or all of them under a marker): those are the
 * highlighted columns, gaps in the reference's row, and `from` and `to`
 * are not read.
 */
export function pairWindow(
  parts: ReadonlyArray<PlacedPart>,
  from: number,
  to: number,
  refSeq: (from: number, to: number) => string,
  band: [number, number],
  cols: number = PAIR_COLS,
  insert?: PairInsert,
): PairWindow | null {
  if (insert && (insert.part.ref < band[0] || insert.part.ref > band[1] || !(insert.to > insert.from))) return null;
  /* An insertion is at a place between two bases: no base of the reference
     is the pointer's. */
  const a = insert ? insert.part.ref : Math.max(band[0], from);
  const b = insert ? a : Math.min(band[1], Math.max(to, from + 1));
  if (!insert && !(b > a)) return null;
  /* Every reference base is a column or more, so `cols` bases either side
     hold every column the window can show. */
  const lo = Math.max(band[0], a - cols);
  const hi = Math.min(band[1], b + cols);
  const inside = parts
    .filter((part) => PLACED.has(part.kind) && !part.span && (part.kind === "mark" ? part === insert?.part || (part.ref >= lo && part.ref < hi) : part.ref < hi && part.ref + part.len > lo))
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
  /* In the columns' order, whether the pointer's own columns are passed. */
  let passed = false;
  for (const part of inside) {
    if (part.kind === "mark") {
      unplaced(part.ref);
      const seq = part.seq ?? "";
      /* Only the bases the window can reach: an insertion can be tens of
         kilobases. The pointer's own, `cols` either side of its bases; one
         before the pointer's columns, its last `cols`; one after, its first. */
      let k0 = 0;
      let k1 = seq.length;
      if (insert && part === insert.part) {
        k0 = Math.max(0, insert.from - cols);
        k1 = Math.min(seq.length, insert.to + cols);
        passed = true;
      } else if (insert ? !passed : part.ref <= a) k0 = Math.max(0, seq.length - cols);
      else k1 = Math.min(seq.length, cols);
      for (let k = k0; k < k1; k++) columns.push({ ref: GAP, hap: seq[k], at: null, own: ownAt(part, k), mark: part, k });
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
  const mine = (column: Column) => (insert ? column.mark === insert.part && column.k! >= insert.from && column.k! < insert.to : column.at !== null && column.at >= a && column.at < b);
  const c0 = columns.findIndex(mine);
  let c1 = c0;
  for (let c = c0; c >= 0 && c < columns.length; c++) if (mine(columns[c])) c1 = c + 1;
  if (c0 < 0 || c1 <= c0) return null;
  const marked = c1 - c0;
  const cut = marked > cols;
  const width = Math.min(cols, columns.length);
  /* More of the pointer's bases than columns (zoomed out, a pixel holds
     hundreds): the window on their first difference, which is what there
     is to see among them, else on their middle. */
  const differs = (column: Column) => column.hap !== NONE && column.ref.toUpperCase() !== column.hap.toUpperCase();
  let onto = -1;
  if (cut) for (let c = c0; c < c1 && onto < 0; c++) if (differs(columns[c])) onto = c;
  /* The highlight in the middle; the odd column goes to the right. */
  const start = cut
    ? Math.max(c0, Math.min(c1 - width, (onto < 0 ? c0 + Math.floor(marked / 2) : onto) - Math.floor(width / 2)))
    : Math.max(0, Math.min(columns.length - width, c0 - Math.floor((width - marked) / 2)));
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
    mark: [Math.max(0, c0 - start), Math.min(width, c1 - start)],
    refEnds: ends((column) => column.at, shown),
    ownEnds: ends((column) => column.own, shown),
    refMark: range((column) => column.at),
    ownMark: range((column) => column.own),
    cut,
  };
}
