import type { HaplotypeSummary, PathBounds } from "wuepgg3-track";

import {
  HPRC_LAYERS,
  hprcReferenceOf,
  hprcTracksFor,
  trackPath,
} from "../../core/hprc/hprcCatalog";
import type { HprcTrack } from "../../core/hprc/hprcCatalog";

/* ══════════════════════════════════════════════════════════════════════════
   The pangenome home page's logic, apart from its drawing.

   Plain functions on plain data: no React, no page, no worker. So each can
   be checked with node alone - claude-memory/testing/tools/homeCheck.ts -
   and the page's components only draw what these work out.

   The rules are the approved mockup's (claude-memory/diagrams/
   pangenome-home-flow/logic.js) and the plan's (claude-memory/
   PLAN-pangenome-home.md): what the mockup made up is taken from the file
   and the HPRC catalog here.

   Where a rule is the one of the start page before this one, its place
   there is named: LocalDatabaseCard.tsx and HprcTrackPicker.tsx, which
   were in components/genome-picker and were removed on 2026-12-14, when
   this page replaced them. Their line numbers below are as they stood in
   git's history, last in commit 5380ce87.

   A place's two numbers are the ones the quick query takes and the view
   writes: handed to the graph's query as they are, nothing shifted. A
   range's start and end, and its pieces', are in the same numbers.
   ══════════════════════════════════════════════════════════════════════════ */

/* ── Numbers and places ──────────────────────────────────────────────── */

/** A number as the page writes it: 38,977,854. The same in every browser
    and in node, which toLocaleString is not promised to be. */
export const withCommas = (n: number) =>
  String(Math.round(n)).replace(/\B(?=(\d{3})+(?!\d))/g, ",");

/** Where to look: a stretch of one of the reference's contigs. */
export interface Place {
  contig: string;
  start: number;
  end: number;
}

/** One stretch of a reference contig that the graph holds - GBZ-base's
    fragment. */
export interface Piece {
  start: number;
  end: number;
}

/** A contig as the graph has it: from its first piece's start to its last
    piece's end. */
export interface ContigRange {
  start: number;
  end: number;
  pieces: Piece[];
}

/** The worker's answer for a path (bounds.ts pathBounds) as a range. */
export const rangeOf = (bounds: PathBounds): ContigRange => ({
  start: bounds.start,
  end: bounds.end,
  pieces: bounds.fragments.map((f) => ({ start: f.start, end: f.end })),
});

/** chr17:38,977,854-38,980,355. */
export const formatPlace = (place: Place) =>
  `${place.contig}:${withCommas(place.start)}-${withCommas(place.end)}`;

/** A place wider than this gets a line by its size: the view may be slow.
    Nothing is refused. */
export const WIDE_PLACE_BP = 1_000_000;

/** What the size tag says, and whether the place is a wide one. */
export const placeSize = (place: Place) => ({
  text: `${withCommas(place.end - place.start)} bp`,
  wide: place.end - place.start > WIDE_PLACE_BP,
});

/** Why a place cannot be opened: which check it failed, and the words shown
    under the field. */
export interface PlaceProblem {
  kind: "syntax" | "contig" | "order" | "outside" | "gap";
  text: string;
}

/* The quick query's own forms for a region's numbers (quickQuery.ts REGION):
   commas kept from a copied location, and "-", an en dash or ".." between. */
const PLACE = /^([^\s:]+)\s*:\s*([\d,]+)\s*(?:-|–|\.\.)\s*([\d,]+)$/;

/**
 * A typed place read: `contig:start-end`.
 *
 * The contig is one of the chosen reference's, whatever its case. One other
 * than the chip's is a place on that contig: the caller switches the chip.
 */
export function parsePlace(
  text: string,
  file: {
    /** The chosen reference's contigs. */
    contigs: string[];
    /** The chosen reference, for the words. */
    reference: string;
    /** A place to show how one is written; the first contig's otherwise. */
    example?: string;
  },
): { place: Place; problem: null } | { place: null; problem: PlaceProblem } {
  const match = PLACE.exec(text.trim());
  const start = match ? Number(match[2].replace(/,/g, "")) : NaN;
  const end = match ? Number(match[3].replace(/,/g, "")) : NaN;
  if (!match || !Number.isSafeInteger(start) || !Number.isSafeInteger(end)) {
    const example =
      file.example ?? `${file.contigs[0] ?? "chr1"}:1,000-2,000`;
    return {
      place: null,
      problem: { kind: "syntax", text: `Write it as ${example}.` },
    };
  }
  const typed = match[1];
  const contig =
    file.contigs.find((name) => name === typed) ??
    file.contigs.find((name) => name.toLowerCase() === typed.toLowerCase());
  if (!contig) {
    return {
      place: null,
      problem: {
        kind: "contig",
        text: `${file.reference} has no ${typed} in this graph.`,
      },
    };
  }
  return { place: { contig, start, end }, problem: null };
}

/** The piece a position is in, if it is in one. */
const pieceAt = (range: ContigRange, at: number) =>
  range.pieces.find((piece) => at >= piece.start && at < piece.end) ?? null;

/** How far a stretch is from a piece: 0 where they overlap. */
const apart = (piece: Piece, start: number, end: number) =>
  end <= piece.start ? piece.start - end : start >= piece.end ? start - piece.end : 0;

/** The piece nearest a stretch; the range itself where it lists none. */
function nearestPiece(range: ContigRange, start: number, end: number): Piece {
  let best: Piece = range.pieces[0] ?? { start: range.start, end: range.end };
  for (const piece of range.pieces) {
    if (apart(piece, start, end) < apart(best, start, end)) best = piece;
  }
  return best;
}

/**
 * The first thing wrong with a place, or null: its end not after its start,
 * outside the contig's range - the old page's check and words (LocalDatabaseCard
 * 314 to 316) - or lying wholly between two pieces, where the graph has
 * none of the reference.
 *
 * With no range yet (it is still being measured) only the first is checked;
 * Open measures the range before it opens.
 */
export function checkPlace(
  place: Place,
  range: ContigRange | null,
  reference: string,
): PlaceProblem | null {
  if (!(place.end > place.start)) {
    return { kind: "order", text: "The end must come after the start." };
  }
  if (!range) return null;
  if (place.start < range.start || place.end > range.end) {
    return {
      kind: "outside",
      text: `Outside the region this file covers (${withCommas(range.start)}-${withCommas(range.end)}).`,
    };
  }
  if (range.pieces.length && !range.pieces.some((piece) => apart(piece, place.start, place.end) === 0)) {
    const near = nearestPiece(range, place.start, place.end);
    const where =
      near.start >= place.end
        ? `starts at ${withCommas(near.start)}`
        : `ends at ${withCommas(near.end)}`;
    return {
      kind: "gap",
      text: `${reference} has none of ${place.contig} in the graph here. The nearest piece ${where}.`,
    };
  }
  return null;
}

const clamp = (value: number, low: number, high: number) =>
  Math.min(Math.max(value, low), Math.max(low, high));

/**
 * The place on another contig: the same share of the way along as the place
 * before, and the same size, moved into the piece under it (the nearest
 * where it falls between two). A contig shorter than the place gives the
 * whole of its piece.
 *
 * The mockup's rule without its fixed numbers: it put every chromosome's
 * place 46.25% of the way along, which is where its chr17 place lies.
 */
export function placeOnContig(
  before: { place: Place; range: ContigRange },
  contig: string,
  range: ContigRange,
): Place {
  const size = before.place.end - before.place.start;
  const span = before.range.end - before.range.start;
  const share =
    span > 0 ? clamp((before.place.start - before.range.start) / span, 0, 1) : 0;
  const want = range.start + Math.round(share * (range.end - range.start));
  const piece = pieceAt(range, want) ?? nearestPiece(range, want, want);
  const length = Math.min(size, piece.end - piece.start);
  const start = clamp(want, piece.start, piece.end - length);
  return { contig, start, end: start + length };
}

/* ── The range bar ───────────────────────────────────────────────────── */

/** Where the bar draws things, in percent of its width from its left end:
    the place's two ends and middle, and each piece. Each marker is drawn at
    its end's true place (since 2026-12-15; they were held 14 px apart round
    the middle until then): on a place narrower than a pixel of the bar - nearly
    every place - the two lie on top of each other. */
export function barMarks(place: Place | null, range: ContigRange) {
  const span = range.end - range.start;
  const at = (x: number) => (span > 0 ? ((x - range.start) / span) * 100 : 0);
  return {
    from: place ? at(place.start) : 50,
    to: place ? at(place.end) : 50,
    mid: place ? at((place.start + place.end) / 2) : 50,
    pieces: (range.pieces.length ? range.pieces : [range]).map((piece) => ({
      left: at(piece.start),
      width: at(piece.end) - at(piece.start),
    })),
  };
}

/** The round number a dragged end is put on: the largest power of ten no
    more than a pixel's worth of bases, so nothing the bar can show is lost
    and the field reads cleanly. 94,000 bp a pixel rounds to 10,000. */
export function roundStep(bpPerPx: number): number {
  let step = 1;
  while (step * 10 <= bpPerPx) step *= 10;
  return step;
}

/** Which part of the bar is dragged: a marker, or the window between them. */
export type DragPart = "start" | "end" | "both";

/**
 * The place after a drag of `dxPx` from where it was at the press.
 *
 * By the pointer's travel, not to the pointer's spot: a marker is held by a
 * handle 16 px wide round it, so going to the pointer would make it jump at
 * the press.
 *
 * An end stays inside the range and a base from the other end: the two
 * markers may meet and overlap, never pass each other (the user,
 * 2026-12-15). The window moves the place whole, its size kept, and stops at
 * the range's ends. The arrow keys are a drag of one pixel, ten with Shift.
 */
export function dragPlace(
  atPress: Place,
  part: DragPart,
  dxPx: number,
  barPx: number,
  range: ContigRange,
): Place {
  if (!dxPx || !(barPx > 0)) return atPress;
  const bpPerPx = (range.end - range.start) / barPx;
  const step = roundStep(bpPerPx);
  const round = (value: number) => Math.round(value / step) * step;
  const moved = dxPx * bpPerPx;
  if (part === "start") {
    const start = clamp(round(atPress.start + moved), range.start, atPress.end - 1);
    return { ...atPress, start };
  }
  if (part === "end") {
    const end = clamp(round(atPress.end + moved), atPress.start + 1, range.end);
    return { ...atPress, end };
  }
  const size = atPress.end - atPress.start;
  const start = clamp(atPress.start + round(moved), range.start, range.end - size);
  return { ...atPress, start, end: start + size };
}

/** How near, in px, the two markers are drawn for a press on one to be a
    press on both: a marker's handle is 16 px wide, so nearer than half of
    it the two handles lie over each other. */
export const MARKS_TOUCH_PX = 8;

/**
 * The part a press on the bar drags, once the pointer has moved `dxPx` from
 * the press. Where the two markers are drawn `gapPx` apart, less than
 * MARKS_TOUCH_PX, a press cannot tell which end is meant - the one on top
 * could never move left past the other, nor the one under it be reached -
 * so the first movement does: left the start, right the end; until the
 * pointer has moved, neither (null). Markers further apart: the one pressed.
 * The window is the window.
 */
export function partForPress(pressed: DragPart, gapPx: number, dxPx: number): DragPart | null {
  if (pressed === "both" || gapPx >= MARKS_TOUCH_PX) return pressed;
  return dxPx < 0 ? "start" : dxPx > 0 ? "end" : null;
}

/**
 * The place as a drag is let go: an end dropped between two pieces goes to
 * the nearest piece's edge, unless that would bring it to the other end. A
 * place moved whole that touches no piece goes to the nearest one, its size
 * kept where the piece is long enough.
 */
export function snapToPieces(place: Place, part: DragPart, range: ContigRange): Place {
  if (!range.pieces.length) return place;
  if (part === "both") {
    if (range.pieces.some((piece) => apart(piece, place.start, place.end) === 0)) return place;
    const near = nearestPiece(range, place.start, place.end);
    const size = Math.min(place.end - place.start, near.end - near.start);
    return near.start >= place.end
      ? { ...place, start: near.start, end: near.start + size }
      : { ...place, start: near.end - size, end: near.end };
  }
  const edges = range.pieces.flatMap((piece) => [piece.start, piece.end]);
  const nearestEdge = (at: number) =>
    edges.reduce((best, edge) => (Math.abs(edge - at) < Math.abs(best - at) ? edge : best));
  if (part === "start") {
    if (pieceAt(range, place.start)) return place;
    const start = nearestEdge(place.start);
    return start < place.end ? { ...place, start } : place;
  }
  /* An end is the first base not read, so it is in a piece when the base
     before it is. */
  if (pieceAt(range, place.end - 1)) return place;
  const end = nearestEdge(place.end);
  return end > place.start ? { ...place, end } : place;
}

/* ── What is in the file ─────────────────────────────────────────────── */

const byName = (a: string, b: string) =>
  a.localeCompare(b, "en", { numeric: true });

/** `sample#haplotype`, as the graph and the quick query name a haplotype. */
export const hapKey = (sample: string, haplotype: number) =>
  `${sample}#${haplotype}`;

/** The references: the samples with an indexed path, which a query can
    start from, in the file's order (LocalDatabaseCard 107 to 110). */
export const referencesOf = (haplotypes: HaplotypeSummary[]) => [
  ...new Set(haplotypes.filter((h) => h.isReference).map((h) => h.sample)),
];

/** A reference's contigs for the chips: 1 to 22, X, Y, M, then any other
    by name. */
export function contigsOf(haplotypes: HaplotypeSummary[], reference: string): string[] {
  const LAST = ["x", "y", "m", "mt"];
  const rank = (name: string): [number, number] => {
    const short = name.replace(/^chr/i, "").toLowerCase();
    if (/^\d+$/.test(short)) return [0, Number(short)];
    const late = LAST.indexOf(short);
    return late >= 0 ? [1, late] : [2, 0];
  };
  const names = [
    ...new Set(
      haplotypes
        .filter((h) => h.isReference && h.sample === reference)
        .map((h) => h.contig),
    ),
  ];
  return names.sort((a, b) => {
    const [ra, na] = rank(a);
    const [rb, nb] = rank(b);
    return ra - rb || na - nb || byName(a, b);
  });
}

/** A chip's word: the contig without its "chr". */
export const chipLabel = (contig: string) => contig.replace(/^chr/, "");

/** A sample in the list, with its haplotypes' numbers. */
export interface SampleRow {
  sample: string;
  haplotypes: number[];
}

/** The samples to pick haplotypes from, by name: every sample of the file
    but its references, each with its haplotypes once, however many contigs
    one is assembled as. */
export function samplesOf(haplotypes: HaplotypeSummary[]): SampleRow[] {
  const references = new Set(referencesOf(haplotypes));
  const bySample = new Map<string, Set<number>>();
  for (const h of haplotypes) {
    if (references.has(h.sample)) continue;
    if (!bySample.has(h.sample)) bySample.set(h.sample, new Set());
    bySample.get(h.sample)!.add(h.haplotype);
  }
  return [...bySample.entries()]
    .map(([sample, numbers]) => ({
      sample,
      haplotypes: [...numbers].sort((a, b) => a - b),
    }))
    .sort((a, b) => byName(a.sample, b.sample));
}

/** What a card and the folded line say of a file: how many haplotypes it
    has to pick from, and its references. */
export function countsOf(haplotypes: HaplotypeSummary[]) {
  return {
    haplotypes: samplesOf(haplotypes).reduce((n, row) => n + row.haplotypes.length, 0),
    references: referencesOf(haplotypes),
  };
}

/** Every haplotype but the reference's own, by name - the quick query's
    "all" (LocalDatabaseCard 131 to 139). The other reference is one of
    them, as it is today. */
export function alternatesOf(haplotypes: HaplotypeSummary[], reference: string): string[] {
  const keys = new Set<string>();
  for (const h of haplotypes) {
    if (h.sample !== reference) keys.add(hapKey(h.sample, h.haplotype));
  }
  return [...keys].sort(byName);
}

/* ── Search, sort, pages ─────────────────────────────────────────────── */

const needleOf = (query: string) => query.trim().toLowerCase();

/** The samples a search finds: those whose name holds the text, in any
    case. Text with a "#" is a haplotype's name, HG002#1, and finds the
    samples with such a haplotype. */
export function searchSamples(samples: SampleRow[], query: string): SampleRow[] {
  const needle = needleOf(query);
  if (!needle) return samples;
  if (needle.includes("#")) {
    return samples.filter((row) =>
      row.haplotypes.some((n) => hapKey(row.sample, n).toLowerCase().includes(needle)),
    );
  }
  return samples.filter((row) => row.sample.toLowerCase().includes(needle));
}

/** By name, a number in a name read as a number: HG002 before HG00099. */
export const sortSamples = (samples: SampleRow[], descending: boolean) =>
  [...samples].sort((a, b) =>
    descending ? byName(b.sample, a.sample) : byName(a.sample, b.sample),
  );

/** One page of a list: the page asked for, pulled back to the last when the
    list got shorter. */
export function pageOf<T>(list: T[], page: number, per: number) {
  const pageCount = Math.max(1, Math.ceil(list.length / per));
  const at = Math.min(Math.max(0, page), pageCount - 1);
  return { page: at, pageCount, rows: list.slice(at * per, at * per + per) };
}

/** The page that holds the same first row once the page's size changes. */
export const pageAfterResize = (page: number, per: number, nextPer: number) =>
  Math.floor((page * per) / nextPer);

/** The pager's buttons: page numbers from 0, and null for a gap. Seven
    pages or fewer are all shown; more show the first, the last and the
    pages round the current one. */
export function pagerItems(page: number, pageCount: number): Array<number | null> {
  if (pageCount <= 7) return Array.from({ length: pageCount }, (_, i) => i);
  const items: Array<number | null> = [0];
  const from = Math.max(1, Math.min(page - 1, pageCount - 4));
  const to = Math.min(pageCount - 2, Math.max(page + 1, 3));
  if (from > 1) items.push(null);
  for (let i = from; i <= to; i++) items.push(i);
  if (to < pageCount - 2) items.push(null);
  items.push(pageCount - 1);
  return items;
}

/** One line of the search's dropdown. */
export interface MenuOption {
  key: string;
  sample: string;
  haplotype: number;
}

/** The dropdown under the search: the found samples' haplotypes not yet
    picked, in the list's order, eight at most. Text with a "#" offers only
    the haplotypes whose own name holds it. */
export function menuOptions(
  found: SampleRow[],
  haps: string[],
  query: string,
  most = 8,
): MenuOption[] {
  const needle = needleOf(query);
  const options: MenuOption[] = [];
  if (!needle) return options;
  for (const row of found) {
    for (const haplotype of row.haplotypes) {
      const key = hapKey(row.sample, haplotype);
      if (haps.includes(key)) continue;
      if (needle.includes("#") && !key.toLowerCase().includes(needle)) continue;
      if (options.length < most) options.push({ key, sample: row.sample, haplotype });
    }
  }
  return options;
}

/** What the dropdown says when it has nothing to offer. */
export const menuEmptyText = (found: SampleRow[]) =>
  found.length ? "Every matching haplotype is picked" : "No sample matches";

/* ── Picking haplotypes ──────────────────────────────────────────────── */

/** A haplotype picked, or taken off when it was. New ones go last: the
    list is the rows' order. */
export const toggleHaplotype = (haps: string[], key: string) =>
  haps.includes(key) ? haps.filter((h) => h !== key) : [...haps, key];

/** A sample's name clicked: all its haplotypes picked, or all taken off
    when all were. */
export function toggleSample(haps: string[], row: SampleRow): string[] {
  const keys = row.haplotypes.map((n) => hapKey(row.sample, n));
  return keys.every((key) => haps.includes(key))
    ? haps.filter((h) => !keys.includes(h))
    : [...haps, ...keys.filter((key) => !haps.includes(key))];
}

/** How a sample's cell is drawn: every haplotype picked, some, or none. */
export function sampleState(haps: string[], row: SampleRow): "full" | "picked" | "" {
  const chosen = row.haplotypes.filter((n) => haps.includes(hapKey(row.sample, n))).length;
  return chosen === row.haplotypes.length ? "full" : chosen ? "picked" : "";
}

/** The six colours a picked haplotype's dot and row take. The page's own:
    the view gives its rows theirs. */
export const HOME_COLOURS = [
  "#a18cd4",
  "#a6d07a",
  "#f0b27a",
  "#8fc3e8",
  "#e8a0bf",
  "#9fd6c9",
];

/**
 * Each picked haplotype's colour number. One already picked keeps its own,
 * wherever its row moves; a new one takes the first number free. A number
 * past the sixth colour goes round again (colourOf).
 */
export function assignColours(
  before: Record<string, number>,
  haps: string[],
): Record<string, number> {
  const used = new Set<number>();
  const colours: Record<string, number> = {};
  for (const hap of haps) {
    const kept = before[hap];
    if (kept !== undefined && !used.has(kept)) {
      colours[hap] = kept;
      used.add(kept);
    }
  }
  for (const hap of haps) {
    if (colours[hap] !== undefined) continue;
    let free = 0;
    while (used.has(free)) free++;
    colours[hap] = free;
    used.add(free);
  }
  return colours;
}

export const colourOf = (colours: Record<string, number>, hap: string) =>
  HOME_COLOURS[(colours[hap] ?? 0) % HOME_COLOURS.length];

/** A row moved from one place in the order to another - an arrow's step or
    a drop. The same list back when there is nowhere to move it. */
export function moveRow<T>(rows: T[], from: number, to: number): T[] {
  if (from === to || from < 0 || to < 0 || from >= rows.length || to >= rows.length) {
    return rows;
  }
  const next = [...rows];
  const [moved] = next.splice(from, 1);
  next.splice(to, 0, moved);
  return next;
}

/* ── Track kinds and cells ───────────────────────────────────────────── */

/* The mockup's wording for the HPRC's four layers; ids and platforms are
   the catalog's own (hprcCatalog.ts HPRC_LAYERS). */
const KIND_NAMES: Record<string, string> = {
  methylation: "DNA methylation",
  expression: "Expression",
  chromatin_accessibility: "Chromatin accessibility",
  chromatin_conformation: "Chromatin conformation",
};

/** The grid's columns. */
export const HOME_KINDS = HPRC_LAYERS.map((layer) => ({
  id: layer.id as string,
  name: KIND_NAMES[layer.id] ?? layer.title,
  platform: layer.platform as string,
}));

const ALL_KINDS: ReadonlySet<string> = new Set(HOME_KINDS.map((kind) => kind.id));

/** A cell: one haplotype under one kind. */
export const cellKey = (hap: string, kind: string) => `${hap}|${kind}`;

const cellHap = (cell: string) => cell.slice(0, cell.lastIndexOf("|"));
const cellKind = (cell: string) => cell.slice(cell.lastIndexOf("|") + 1);

/** A repeat track - RepeatMasker - which starts off for every haplotype
    (HprcTrackPicker 93 to 94 and 110): on by the site's rules, it came on
    with each one and buried the bars. */
export const isRepeat = (track: HprcTrack) =>
  /repeat/i.test(track.name) || /repeat/i.test(track.dataType);

/** The tracks a haplotype gets for some kinds: those in its own
    coordinates that the HPRC site starts on, repeat tracks left out.
    Methylation brings its CpG islands track, as the site does. */
function ownTracks(
  catalog: HprcTrack[],
  known: string,
  hap: string,
  kinds: ReadonlySet<string>,
): HprcTrack[] {
  return hprcTracksFor(catalog, known, [hap], kinds).filter(
    (track) => track.haplotype !== null && track.on && !isRepeat(track),
  );
}

/** The tracks one cell adds, for its hover's count. */
export function cellTracks(
  catalog: HprcTrack[],
  reference: string,
  hap: string,
  kind: string,
): HprcTrack[] {
  const known = hprcReferenceOf(reference);
  return known ? ownTracks(catalog, known, hap, new Set([kind])) : [];
}

/**
 * What a cell shows.
 *
 * - "none": no data - the reference is not one the catalog knows (an MHC or
 *   a mouse graph), or the catalog has no track of the kind, in the
 *   haplotype's own coordinates, that adding the cell would draw.
 * - "loading": the catalog is not in yet.
 * - "on" / "off": added, or there to add.
 */
export function cellState(
  catalog: HprcTrack[] | null,
  reference: string,
  hap: string,
  kind: string,
  cells: string[],
): "none" | "loading" | "on" | "off" {
  if (!hprcReferenceOf(reference)) return "none";
  if (!catalog) return "loading";
  const has = cellTracks(catalog, reference, hap, kind).some(
    (track) => track.dataType === kind,
  );
  if (!has) return "none";
  return cells.includes(cellKey(hap, kind)) ? "on" : "off";
}

/** A cell added, or taken off when it was. */
export const toggleCell = (cells: string[], cell: string) =>
  cells.includes(cell) ? cells.filter((c) => c !== cell) : [...cells, cell];

/** The cells left when haplotypes are taken off: theirs go with them. */
export const keepCells = (cells: string[], haps: string[]) =>
  cells.filter((cell) => haps.includes(cellHap(cell)));

/** A column's head: the picked haplotypes with data of the kind, whether
    every one of them is added, and what its button says and does. */
export function kindColumn(
  catalog: HprcTrack[] | null,
  reference: string,
  haps: string[],
  cells: string[],
  kind: string,
) {
  const can = haps
    .filter((hap) => {
      const state = cellState(catalog, reference, hap, kind, cells);
      return state === "on" || state === "off";
    })
    .map((hap) => cellKey(hap, kind));
  const all = can.length > 0 && can.every((cell) => cells.includes(cell));
  return {
    can,
    all,
    label: can.length === 0 ? "No data" : all ? "Remove from all" : "Add for all",
    /** The cells after the button: all of the column's off, or all on. */
    toggled: all
      ? cells.filter((cell) => !can.includes(cell))
      : [...cells, ...can.filter((cell) => !cells.includes(cell))],
  };
}

/** The cells a quick query asks for: each of its layers for each of its
    haplotypes. One with no data adds nothing. */
export const quickCells = (haps: string[], layers: string[]) =>
  haps.flatMap((hap) => layers.map((layer) => cellKey(hap, layer)));

/** Tracks a test asks for by name over what the cells give - the page reads
    it from `window.__pgvHomeTracks`. Each is a regular expression, case
    ignored, tried on a track's words: `HG002#1 hap1 gene refbed`, or
    `HG002 Hi-C hic` for a sample's track on the reference. And on the same
    words run together, `HG002#1hap1 generefbed`, as the old start page's
    list wrote a track: the tools' patterns were written for that. */
export interface TrackTweak {
  on?: string[];
  off?: string[];
}

/**
 * The tracks to draw for the cells added: for each haplotype in row order,
 * its own kinds' tracks.
 *
 * For a quick query, where every haplotype has the same kinds, these are
 * the tracks the page before this one chose (HprcTrackPicker 112 to 116).
 *
 * With a `tweak`, any track of the picked haplotypes that a pattern of its
 * `on` names is added - one that starts off, a repeat track, a sample's
 * track on the reference, which comes first - and any its `off` names is
 * left out.
 */
export function tracksForCells(
  catalog: HprcTrack[],
  reference: string,
  haps: string[],
  cells: string[],
  tweak?: TrackTweak,
): HprcTrack[] {
  const known = hprcReferenceOf(reference);
  if (!known) return [];
  const kindsOf = (hap: string) =>
    new Set(cells.filter((cell) => cellHap(cell) === hap).map(cellKind));
  const chosen = haps.flatMap((hap) => ownTracks(catalog, known, hap, kindsOf(hap)));
  if (!tweak) return chosen;

  const words = (track: HprcTrack, between: string) =>
    [trackPath(track) || track.sample, track.name, track.type].join(between);
  const named = (patterns: string[] | undefined, track: HprcTrack) =>
    (patterns ?? []).some((pattern) => {
      const asked = new RegExp(pattern, "i");
      return asked.test(words(track, " ")) || asked.test(words(track, ""));
    });
  const ids = new Set(chosen.map((track) => track.id));
  const every = hprcTracksFor(catalog, known, haps, ALL_KINDS);
  const wanted = every.filter(
    (track) => (ids.has(track.id) || named(tweak.on, track)) && !named(tweak.off, track),
  );
  return [
    ...wanted.filter((track) => track.haplotype === null),
    ...haps.flatMap((hap) => wanted.filter((track) => trackPath(track) === hap)),
  ];
}

/* ── The contents panel and Open ─────────────────────────────────────── */

/** A step of the contents panel. "optional" is the tracks' step while none
    is added: open, and not asked for. */
export interface HomeStep {
  n: number;
  label: string;
  state: "done" | "now" | "locked" | "optional";
  note: string;
}

/**
 * The contents panel's four steps, and whether Open can be pressed.
 *
 * Open needs a pangenome that has opened, a reference, at least one
 * haplotype, and a place with nothing wrong; `openNote` names the first of
 * these that is missing.
 */
export function stepStates(page: {
  /** A pangenome is chosen: opening, or open. */
  chosen: boolean;
  /** It is still opening. */
  opening: boolean;
  /** Its name, for the first step's note. */
  name: string;
  reference: string | null;
  contig: string | null;
  /** The place cannot be opened as it is typed. */
  placeProblem: boolean;
  haps: number;
  cells: number;
}): { steps: HomeStep[]; canOpen: boolean; openNote: string } {
  const ready = page.chosen && !page.opening;
  const hasRef = ready && !!page.reference;
  const hasHaps = hasRef && page.haps > 0;
  const placed = hasRef && !page.placeProblem;
  const steps: HomeStep[] = [
    {
      n: 1,
      label: "Data",
      state: ready ? "done" : "now",
      note: ready ? page.name : page.chosen ? "Opening…" : "Choose a pangenome",
    },
    {
      n: 2,
      label: "Where to look",
      state: !ready ? "locked" : placed ? "done" : "now",
      note: !ready
        ? "After data"
        : !hasRef
          ? "Pick a reference"
          : page.placeProblem
            ? "Fix the place"
            : `${page.reference} · ${page.contig ?? ""}`,
    },
    {
      n: 3,
      label: "Haplotypes",
      state: !hasRef ? "locked" : hasHaps ? "done" : "now",
      note: !hasRef
        ? "After a reference"
        : hasHaps
          ? `${page.haps} selected`
          : "Pick at least one",
    },
    {
      n: 4,
      label: "Tracks",
      state: !hasHaps ? "locked" : page.cells ? "done" : "optional",
      note: !hasHaps ? "After a haplotype" : page.cells ? `${page.cells} added` : "Optional",
    },
  ];
  const openNote = !page.chosen
    ? "Choose a pangenome first"
    : page.opening
      ? "Opening the pangenome…"
      : !page.reference
        ? "Pick a reference first"
        : !page.haps
          ? "Pick a haplotype first"
          : page.placeProblem
            ? "Fix the place first"
            : "";
  return { steps, canOpen: openNote === "", openNote };
}
