import type { OpenEnd, OutOfBand, PlacedPart, RowStep } from "./linearModel";
import { reverseComplement, stepSeq } from "./alignment";
import type { Graph } from "./alignment";
import { deletionText } from "./pangenomeModel";
import { coveredBases } from "./letters";
import type { NodeLetters } from "./letters";
import type { SiteMarkKind } from "./nestedMarks";
import type { SectionKind } from "./siteLines";
import { gapRoom, takesRoom } from "./gapAxis";
import type { AxisGap } from "./gapAxis";
import { pairRow } from "./pairRow";
import type { PairRow } from "./pairRow";
import { chipKindOf } from "./chipKind";
import type { ChipKind } from "./chipKind";
import type { RowBubble } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   One row's bar as an array with one entry per pixel.

   The arrangement eg-tracks' density tracks use: the drawing is reduced
   once to a value per pixel of the band, and everything afterwards reads
   that array - painting walks it, and a hover indexes it with the pointer's
   own x, so there is nothing to hit-test and the two cannot disagree.

   What a pixel holds is the part of the row drawn there (see rowAlign.ts:
   a run of matching bases, letters over the reference they replace, a
   replacement, an inverted stretch) and which of the part's
   bases. White - reference the haplotype skips - leaves the pixel empty
   and is listed with its size. Marks, the bases with no room, are a list
   of glyphs: each sits at a pixel and takes none. So are the bar's ends
   where a walk leaves the reference for good: a cap at the junction, and
   the empty stretch past it that says missing data.
   ══════════════════════════════════════════════════════════════════════════ */

/** A part placed on the band's pixels. */
export interface RasterPart extends PlacedPart {
  index: number;
  /** Where it starts and ends. A mark's len is its inserted bases, which
      take no room, so its right edge is its left. */
  left: number;
  right: number;
  /** Drawn arrowed, as read on the other strand: an inverted run, or a
      part inside one. */
  arrowed: boolean;
  /** With the gaps shown (gapAxis.ts): a mark whose inserted bases are
      drawn in the gap at its place, from `left` to `right`; how many of
      them, which is all of them. Absent on a mark the room there does not
      hold whole (an insertion longer than the view opens no gap, nor does a
      row shown with "+N copies"): that one is a mark at a point. */
  roomed?: number;
  /** A changed base's kind, which its chip says by its colour
      (chipKind.ts): an SNV, an MNV, or the paired bases of a
      deletion-insertion. Absent on every other part. */
  chip?: ChipKind;
}

/** With the gaps shown: a stretch of a gap the row has no bases in, though
    it has bases either side. Drawn as a thin line. */
export interface GapLine {
  left: number;
  right: number;
  /** The gap's place, and how many of its bases the stretch stands for. */
  ref: number;
  len: number;
}

/** What the raster needs of the axis when the gaps are shown. */
export interface RasterGaps {
  pxEnd: (bp: number) => number;
  gaps: ReadonlyArray<AxisGap>;
  /** Pixels a base. */
  scale: number;
}

/** A mark's glyph: one or more marks within a glyph's width of each other,
    drawn as one. Its label names the largest of them (markLabel). */
/** What a mark's bullet says by its colour (PLAN-site-bullets.md, the
    user, 2026-12-06): green an insertion, red a deletion, and at a site
    where the row's allele has as many bases as the reference's, the
    site mark's own colour: multiallelic or nested. */
export type MarkTone = "insertion" | "deletion" | "multiallelic" | "nested" | "copies";

/** A mark's tone by what the part is: an insertion green, at a site or
    not; inside a site (its kind given) a deletion red, and an SNV, an MNV
    or any other letters in the site's own colour, as its lines and its
    count say it. */
export const toneOf = (kind: PlacedPart["kind"], site: SectionKind | null | undefined): MarkTone =>
  kind === "mark" || !site ? "insertion" : kind === "white" ? "deletion" : site;

/** The parts that get a bullet inside a site. */
const SITE_KINDS = new Set<PlacedPart["kind"]>(["mark", "white", "mismatch", "replaced"]);

export interface MarkGlyph {
  /** An insertion's place; any other bullet's, over its part: the middle
      of what is on screen. */
  x: number;
  /** The site it is inside, by its key (nestedMarks.ts SiteSpan), if any. */
  site?: string;
  /** The copies stretch it is inside, by its key (copyStretch.ts CopySpan),
      where it is at no site: its changes are marked as a site's are (the
      user, 2026-12-07: "label everything accordingly in the hap in the
      copy stretch, like insertion, delins, subs"), an insertion keeping
      its size. */
  copies?: string;
  /** Zoomed out: drawn as a triangle with its label beside it, as before
      the bullets. */
  triangle?: boolean;
  /** Its plain insertions' bases: those at no multiallelic or nested
      site. Only they are sized in the label. */
  bp: number;
  /** Its largest plain insertion's bases. */
  largest: number;
  /** How many of its marks are plain insertions. A mark at a site says by
      its colour what the row has there and carries no number (the site's
      lines say which site it is), so it is not counted in the label. */
  sized: number;
  /** The bullet's colour. Several marks sharing it: green with any plain
      insertion; else what they all are; else their site mark's kind. */
  tone: MarkTone;
  /** The parts it stands for, as indices into `parts`. */
  parts: number[];
  /** Rule D: any of its marks is at an insertion site with two or more versions
      among the haplotypes counted (nestedMarks.ts): drawn in the nested
      ink and font. */
  nested: boolean;
  /** What its site mark says, where it has one (PLAN-site-marks.md): teal when any of its marks
      is nested, else violet. */
  kind?: SiteMarkKind;
  /** What the label says: a plain insertion's "+6"; several drawn as one,
      the largest and how many more (markLabel); nothing at a site. */
  label: string;
  /** A site glyph on a deletion-insertion's or a substitution's letters
      (PLAN-bubble-sites.md): the reference between the site's anchors, in
      bases. Absent on an insertion's mark. */
  refLen?: number;
}

/** White on the bar: a deletion inside the band, or one running out of it. */
export interface WhiteRun {
  left: number;
  right: number;
  bp: number;
  /** Which end runs out of the band; "span" both, the whole band white. */
  open: "left" | "right" | "span" | null;
  text: string;
  refFrom: number;
  refTo: number;
  /** The part, for a deletion inside the band. */
  part: number | null;
  /** Spanning: the haplotype's own bases in place of the reference. */
  instead?: number;
  /** Running out of the band: the node outside it the walk goes to or
      comes from, which the reference reads at the far end. */
  node?: string;
}

/** Where the bar stops because the walk leaves the reference for good
    (OpenEnd): the cap at the junction, and the empty stretch past it, up to
    the next thing drawn, that carries the words and answers the pointer. */
export interface EndCap {
  x: number;
  side: "left" | "right";
  end: OpenEnd;
  left: number;
  right: number;
}

export interface BarRaster {
  key: string;
  width: number;
  /** Index into `parts` per pixel, -1 where the bar is empty. */
  part: Int32Array;
  /** Which base of that part the pixel shows. */
  base: Int32Array;
  parts: RasterPart[];
  /** The stretches read on the other strand, each one block: the inverted
      runs among the parts, left to right. */
  runs: RasterPart[];
  marks: MarkGlyph[];
  whites: WhiteRun[];
  caps: EndCap[];
  /** With the gaps shown: the thin lines across the gaps. None otherwise. */
  gapLines: GapLine[];
  /** Whether the gaps are shown: a deletion is then a thin line too. */
  gapped: boolean;
  /** With the gaps shown: the reference's stretch above the row and the
      ticks between the two (pairRow.ts). Null otherwise. */
  pair: PairRow | null;
  /** The row's own sequence, in its own order, and its first base's
      coordinate - for the letters round the pointer. */
  own: () => { seq: string; from: number };
}

/** Marks closer than this, in pixels, are one glyph: the same pixel.
    Every other mark is drawn on its own (8 px until 2026-12-06;
    the user: 'remove the "+12 and one more" just draw both it doesnt
    matter if they overlap slightly'). */
export const MARK_MERGE_PX = 1;
/** How far from a glyph's centre the pointer still means it. */
export const MARK_HIT_PX = 6;
/** How far past a bar's end its "missing data" reaches, at most, and how
    near the cap the pointer still means it. */
export const END_LABEL_PX = 96;
export const END_HIT_PX = 5;

/** The kinds that take room on the bar. */
const ROOMY = new Set<PlacedPart["kind"]>(["match", "mismatch", "replaced", "inverted"]);

/** Which of a bar's marks and whites it draws: all of them, unless told.
    Zoomed out, barTiers.ts says (LinearView): a mark keeps its glyph only
    where it is kept, and a white is drawn only where it is wide enough to
    see, so the labels and the hover skip the rest too. */
export interface RasterKeep {
  /** Whether a mark keeps its glyph, by its index among the parts. */
  keepMark?: (index: number) => boolean;
  /** Whether a white is drawn: a white part by its index among the parts,
      or a white out of the band by its index among those. */
  keepWhite?: (part: number | null, out: number | null) => boolean;
}

/** What a row gives the raster: its parts, its whites out of the band,
    its missing-data ends, and its steps for the letters round the pointer. */
export interface RasterRow {
  parts: PlacedPart[];
  outOfBand: OutOfBand[];
  openEnds: OpenEnd[];
  steps: RowStep[];
  /** Its bubbles, which say what kind a changed base is (chipKind.ts).
      Without them the base's length alone decides. */
  bubbles?: ReadonlyArray<Pick<RowBubble, "cls">>;
}

/**
 * A row's bar from its parts. `px` is the axis's own, so the bar cannot
 * drift from the ruler or the other rows; `startBp`/`endBp` are the
 * band's, where a deletion running out of it ends. `keep` leaves marks and
 * whites out of the glyphs and the whites; by default nothing is left out.
 * With `gapped` (the gaps shown) a part ends where the base before its end
 * does, before any gap there; an insertion's bases are given their room in
 * the gap at its place, from the gap's left, when the room left there
 * holds all of them, and it is a mark at a point when it does not; and the
 * gaps the row passes with no bases are listed as lines.
 */
export function rasteriseBar(
  key: string,
  row: RasterRow,
  graph: Graph,
  px: (bp: number) => number,
  width: number,
  startBp: number,
  endBp: number,
  keep: RasterKeep = {},
  gapped?: RasterGaps,
): BarRaster {
  const { parts: placed, outOfBand, openEnds } = row;
  const w = Math.max(0, Math.ceil(width));
  const pxEnd = gapped?.pxEnd ?? px;
  const room = gapRoom(gapped?.gaps);
  /* How much of each gap the row's insertions have filled so far. */
  const filled = new Map<number, number>();
  const parts: RasterPart[] = placed.map((part, index) => {
    const arrowed = part.kind === "inverted" || !!part.inverted;
    if (part.kind === "mark") {
      const gap = gapped && takesRoom(part) ? room.at(part.ref) : null;
      if (gap && gapped) {
        /* All of it or none: part of an insertion in a gap would read as
           an insertion of that size (2026-12-05; until then what fitted was
           drawn as a block). */
        const done = filled.get(part.ref) ?? 0;
        if (part.len <= gap.len - done) {
          filled.set(part.ref, done + part.len);
          const left = pxEnd(part.ref) + done * gapped.scale;
          return { ...part, index, left, right: left + part.len * gapped.scale, arrowed, roomed: part.len };
        }
      }
      /* A mark sits at a point: its len is the bases it inserts. */
      const left = px(part.ref);
      return { ...part, index, left, right: left, arrowed };
    }
    const chip = chipKindOf(part, row.bubbles);
    return { ...part, index, left: px(part.ref), right: pxEnd(part.ref + part.len), arrowed, ...(chip ? { chip } : {}) };
  });
  const partAt = new Int32Array(w).fill(-1);
  const baseAt = new Int32Array(w).fill(-1);
  /* An inverted span first, then everything else over it: what differs
     inside an inversion is drawn on the span and answers for its pixels. */
  const paint = (part: RasterPart) => {
    if (!ROOMY.has(part.kind) || !(part.right > part.left) || part.len <= 0) return;
    const from = Math.max(0, Math.floor(part.left));
    const to = Math.min(w, Math.ceil(part.right));
    const perBase = (part.right - part.left) / part.len;
    for (let x = from; x < to; x++) {
      /* The centre of the pixel, so a base that only just covers one is
         not claimed by its neighbour. */
      const into = (x + 0.5 - part.left) / perBase;
      partAt[x] = part.index;
      baseAt[x] = Math.min(part.len - 1, Math.max(0, Math.floor(into)));
    }
  };
  for (const part of parts) if (part.kind === "inverted") paint(part);
  for (const part of parts) if (part.kind !== "inverted") paint(part);

  /* Marks: one glyph per cluster within a glyph's width, of the marks
     kept. A nested site on letters (rule D at any bubble,
     PLAN-bubble-sites.md: a deletion-insertion's or a substitution's
     first part) gets a site glyph at its start in place of its bubble's
     plain surplus mark, zoomed in and at mid zoom; a deletion's white gets
     none, its card listing the versions. */
  const zoomedOut = !!keep.keepMark;
  /* A site's bullets (round 3; the user, 2026-12-06: "if its an snv or mnv
     still have a bullet the color of the multi or nested"): every part of
     the row that differs inside a multiallelic or nested site has its own
     bullet, over itself: an insertion's green, a deletion's red, an SNV's
     or MNV's in the site's colour. None carries a number; a plain
     insertion, at no site, keeps its size. Zoomed out none of this is
     drawn: only the kept insertions, as before the bullets (the user: "the
     bullets shouldnt show for zoomed out, change zoomed out back to
     default"). */
  const siteOf = (part: RasterPart): { key: string; kind: SiteMarkKind } | null =>
    zoomedOut ? null : (part.inSite ?? (part.nested ? { key: part.nested.site, kind: part.nested.siteKind } : null));
  /* An inversion found from bases (baseNames.ts) is a change of the row's
     like its letters: its block has the marker. */
  const siteParts = zoomedOut
    ? []
    : parts.filter((part) => part.kind !== "mark" && (SITE_KINDS.has(part.kind) || (part.kind === "inverted" && !!part.byBases)) && (!!siteOf(part) || part.inCopies !== undefined));
  /* A bullet's place: an insertion's own; any other's over the part, the
     middle of what is on screen (a wide deletion's middle may be far off
     it). */
  const placeOf = (part: RasterPart): number => {
    if (part.kind === "mark" || !(part.right > part.left)) return part.left;
    const from = Math.max(part.left, 0);
    const to = Math.min(part.right, w);
    return to > from ? (from + to) / 2 : (part.left + part.right) / 2;
  };
  const markParts = [...parts.filter((part) => part.kind === "mark" && (keep.keepMark?.(part.index) ?? true)), ...siteParts]
    .map((part) => ({ part, x: placeOf(part) }))
    .sort((a, b) => a.x - b.x || a.part.index - b.part.index);
  const marks: MarkGlyph[] = [];
  for (const { part, x } of markParts) {
    const at = siteOf(part);
    /* Zoomed out, as before the bullets: a kept insertion that carries a
       site's mark is drawn in the site's colour with the mark's label. */
    const info = zoomedOut ? (part.nested ?? null) : null;
    /* At no site, the copies stretch it is inside, if any. */
    const inCopies = at || zoomedOut ? undefined : part.inCopies;
    /* Only a plain insertion is sized: one at no site, in a copies
       stretch or not. */
    const plain = !at && part.kind === "mark";
    const bp = plain ? part.len : 0;
    const tone = toneOf(part.kind, at?.kind ?? (inCopies !== undefined ? "copies" : null));
    const kind = at?.kind ?? info?.siteKind;
    const last = marks[marks.length - 1];
    /* Marks on the same pixel share a glyph: they would be one dot, and
       the second could not be pointed at. Its card lists them all. */
    if (last && x - last.x < MARK_MERGE_PX) {
      last.bp += bp;
      last.largest = Math.max(last.largest, bp);
      last.parts.push(part.index);
      last.nested = last.nested || !!kind;
      if (kind && (kind === "nested" || !last.kind)) last.kind = kind;
      if (at && !last.site) last.site = at.key;
      if (inCopies !== undefined && last.copies === undefined) last.copies = inCopies;
      if (plain) {
        last.sized += 1;
        last.tone = "insertion";
      } else if (!last.sized && last.tone !== tone) last.tone = last.kind ?? (last.copies !== undefined ? "copies" : "insertion");
      last.label = markLabel(last);
      continue;
    }
    marks.push({
      x,
      bp,
      largest: bp,
      sized: plain ? 1 : 0,
      tone,
      parts: [part.index],
      nested: !!kind,
      ...(kind ? { kind } : {}),
      ...(at ? { site: at.key } : {}),
      ...(inCopies !== undefined ? { copies: inCopies } : {}),
      label: info ? info.label : plain ? `+${bp.toLocaleString()}` : "",
      ...(part.nested && part.nested.refLen > 0 ? { refLen: part.nested.refLen } : {}),
      ...(zoomedOut ? { triangle: true } : {}),
    });
  }

  /* The whites drawn. */
  const whites: WhiteRun[] = [];
  for (const part of parts) {
    if (part.kind !== "white" || (keep.keepWhite && !keep.keepWhite(part.index, null))) continue;
    const span = part.span;
    whites.push({
      left: part.left,
      right: part.right,
      bp: span ? span.refTo - span.refFrom : part.len,
      open: span ? "span" : null,
      text: span ? deletionText(span.refTo - span.refFrom, "span", span.instead) : deletionText(part.len, null),
      refFrom: span ? span.refFrom : part.ref,
      refTo: span ? span.refTo : part.ref + part.len,
      part: part.index,
      ...(span ? { instead: span.instead } : {}),
    });
  }
  outOfBand.forEach((out, index) => {
    if (keep.keepWhite && !keep.keepWhite(null, index)) return;
    whites.push({
      left: out.side === "right" ? px(out.ref) : px(startBp),
      right: out.side === "right" ? pxEnd(endBp) : pxEnd(out.ref),
      bp: out.bp,
      open: out.side,
      text: deletionText(out.bp, out.side),
      refFrom: out.refFrom,
      refTo: out.refTo,
      part: null,
      node: out.node,
    });
  });
  whites.sort((a, b) => a.left - b.left);

  /* The bar's ends where a walk leaves the reference for good: the empty
     pixels past each, up to the next part drawn. */
  const caps: EndCap[] = openEnds
    .map((end) => {
      const x = px(end.ref);
      let left = x;
      let right = x;
      if (end.side === "right") {
        for (let k = Math.max(0, Math.ceil(x)); k < Math.min(w, Math.ceil(x) + END_LABEL_PX) && partAt[k] < 0; k++) right = k + 1;
      } else {
        for (let k = Math.min(w, Math.floor(x)) - 1; k >= Math.max(0, Math.floor(x) - END_LABEL_PX) && partAt[k] < 0; k--) left = k;
      }
      return { x, side: end.side, end, left, right };
    })
    .sort((a, b) => a.x - b.x);

  let known: { seq: string; from: number } | null = null;
  const own = () => {
    if (!known) {
      const steps = row.steps;
      known = {
        seq: steps.map((s) => stepSeq(graph, { id: s.node, reverse: s.reverse })).join(""),
        from: steps[0]?.start ?? 0,
      };
    }
    return known;
  };

  const runs = parts.filter((part) => part.kind === "inverted" && part.right > part.left && part.len > 0).sort((a, b) => a.left - b.left);

  /* The gaps the row passes with no bases of its own, or fewer than the
     gap holds: it has bases with room on both sides, and no deletion runs
     across the place. */
  const gapLines: GapLine[] = [];
  if (gapped && room.total > 0) {
    let first = Infinity;
    let last = -Infinity;
    const deleted: Array<[number, number]> = [];
    for (const part of placed) {
      if (part.kind === "white") deleted.push([part.ref, part.ref + part.len]);
      else if (ROOMY.has(part.kind) && part.len > 0) {
        first = Math.min(first, part.ref);
        last = Math.max(last, part.ref + part.len);
      }
    }
    for (const gap of room.gaps) {
      if (!(gap.ref > first && gap.ref < last)) continue;
      if (deleted.some(([from, to]) => from < gap.ref && to > gap.ref)) continue;
      const used = Math.min(gap.len, filled.get(gap.ref) ?? 0);
      const left = pxEnd(gap.ref) + used * gapped.scale;
      const right = px(gap.ref);
      if (right - left > 1e-6) gapLines.push({ left, right, ref: gap.ref, len: gap.len - used });
    }
  }
  const pair = gapped
    ? pairRow(
        parts,
        whites,
        room.gaps.map((gap) => ({ left: pxEnd(gap.ref), right: px(gap.ref) })),
      )
    : null;
  return { key, width: w, part: partAt, base: baseAt, parts, runs, marks, whites, caps, gapLines, gapped: !!gapped, pair, own };
}

/** A size in bases, short, for a label: as it is under a thousand ("582"),
    then to a tenth of a Kb ("2.0 Kb", "32.2 Kb"), and from a million to a
    tenth of an Mb ("1.2 Mb"). */
export function markSize(bp: number): string {
  if (bp < 1000) return `${bp}`;
  const kb = Math.round(bp / 100) / 10;
  if (kb < 1000) return `${kb.toFixed(1)} Kb`;
  return `${(Math.round(bp / 100_000) / 10).toFixed(1)} Mb`;
}

/** What a mark's glyph says. One mark: its bases, "+2,040". Several on
    the same pixel: the largest's, since their sum would match no insertion
    the haplotype has; the card lists them all ("& 2 more" until
    2026-12-06, when the user had it removed). Only plain insertions count:
    a mark at a site says nothing. */
export function markLabel(glyph: Pick<MarkGlyph, "bp" | "largest" | "parts"> & { sized?: number }): string {
  const sized = glyph.sized ?? glyph.parts.length;
  if (sized === 0) return "";
  return `+${(sized > 1 ? glyph.largest : glyph.bp).toLocaleString()}`;
}

/** What the pointer is on, in a part of the bar. */
export interface BarHit {
  part: RasterPart;
  /** Which base of the part. */
  offset: number;
  /** The pointer's own pixel. */
  pixel: number;
  /** The haplotype's own coordinate of that base. */
  bp: number;
}

/** The haplotype's own coordinate of a base of a part. */
export function ownOf(part: PlacedPart, offset: number): number {
  if (!part.own) return NaN;
  return part.own.reverse ? part.own.to - 1 - offset : part.own.from + offset;
}

/** The part at a pixel, or null where the bar is empty there. */
export function hitAt(raster: BarRaster, at: number): BarHit | null {
  const x = Math.round(at);
  if (x < 0 || x >= raster.width) return null;
  const index = raster.part[x];
  if (index < 0) return null;
  const part = raster.parts[index];
  const offset = raster.base[x];
  return { part, offset, pixel: x, bp: ownOf(part, offset) };
}

/** The mark glyph at a pixel, or null. */
export function markAt(raster: BarRaster, at: number): MarkGlyph | null {
  let best: MarkGlyph | null = null;
  for (const glyph of raster.marks) {
    const away = Math.abs(glyph.x - at);
    if (away <= MARK_HIT_PX && (!best || away < Math.abs(best.x - at))) best = glyph;
  }
  return best;
}

/** The white at a pixel, or null. */
export function whiteAt(raster: BarRaster, at: number): WhiteRun | null {
  return raster.whites.find((white) => at >= white.left && at < white.right) ?? null;
}

/** The bar's end at a pixel - its cap, or the empty stretch past it - or
    null. */
export function capAt(raster: BarRaster, at: number): EndCap | null {
  return (
    raster.caps.find(
      (cap) => Math.abs(at - cap.x) <= END_HIT_PX || (at >= cap.left && at < cap.right),
    ) ?? null
  );
}

/**
 * The haplotype's own sequence round the pointer, `half` bases either side
 * of what its pixel covers, read through the whole row rather than
 * stopping at the part: a part is the alignment's business, not the
 * reader's, and a window that stopped at the edge of an allele cut a word
 * in half. Left to right along the bar: a stretch read on the reverse
 * strand is shown on the reference's strand with its own coordinates
 * counting down, as the bar draws it.
 */
export function lettersAround(raster: BarRaster, hit: BarHit, half: number): NodeLetters | null {
  const { part } = hit;
  if (!part.own || !part.seq && part.kind !== "match" && part.kind !== "inverted") return null;
  const reading = raster.own();
  const { first, last } = coveredBases({
    sequence: "",
    length: part.len,
    left: part.left,
    right: part.right,
    start: 0,
    offset: hit.offset,
    pixel: hit.pixel,
  });
  /* The marked bases in the haplotype's own coordinates, lowest first. */
  const a = ownOf(part, first);
  const b = ownOf(part, last);
  const markFrom = Math.min(a, b);
  const markTo = Math.max(a, b);
  const i0 = markFrom - reading.from;
  const i1 = markTo - reading.from + 1;
  if (!(i0 >= 0) || i1 > reading.seq.length) return null;
  const before = reading.seq.slice(Math.max(0, i0 - half), i0);
  const marked = reading.seq.slice(i0, i1);
  const after = reading.seq.slice(i1, i1 + half);
  const reverse = part.own.reverse;
  /* Along the bar: a reversed stretch's own order runs right to left, so
     what is shown is the other strand of it, back to front. */
  const shown = reverse
    ? [reverseComplement(after), reverseComplement(marked), reverseComplement(before)]
    : [before, marked, after];
  return {
    letters: shown.join("").split(""),
    at: shown[0].length,
    span: marked.length,
    from: reading.from + Math.max(0, i0 - half),
    to: reading.from + Math.min(reading.seq.length, i1 + half) - 1,
    markFrom,
    markTo,
    ...(reverse ? { reverse } : {}),
    clippedLeft: (reverse ? after : before).length >= half,
    clippedRight: (reverse ? before : after).length >= half,
    length: reading.seq.length,
  };
}
