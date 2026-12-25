import { memo, useCallback, useLayoutEffect, useRef } from "react";
import type { BarHit, BarRaster, EndCap, MarkGlyph, MarkTone, RasterPart, WhiteRun } from "./barRaster";
import { capAt, hitAt, lettersAround, markAt, ownOf, whiteAt } from "./barRaster";
import { GAP_MIN_PX } from "./barTiers";
import { markCutter, siteLineAt, wordsOnLines } from "./siteLines";
import { blockShown, chipShown } from "./variantShow";
import type { VariantShow } from "./variantShow";
import { clickWasDrag, hoverHeld } from "./dragGuard";
import type { SiteLine, WordBox } from "./siteLines";
import type { BarTiers } from "./barTiers";
import type { NodeLetters } from "./letters";
import { sequenceFit } from "./nodeDetail";
import { PAIR_H, PAIR_REF_H } from "./pairRow";
import type { PairRow } from "./pairRow";
import { backingSize, fitCanvas, useScreenSize } from "./canvasScreen";
import type { FittedCanvas } from "./canvasScreen";
import { blockRing } from "./blockColor";
import { CHIP_FILL, CHIP_LETTER } from "./chipKind";
import { BASE_COLORS } from "../../GenomeAlignComponents/Sequence";
import { fillDashed, gapDash } from "./gapDash";

/* ══════════════════════════════════════════════════════════════════════════
   One haplotype's bar, painted from its raster (barRaster.ts).

   The vocabulary is the alignment's (rowAlign.ts): the row's bar is plain
   where the haplotype reads what the reference reads, letters where it
   reads other bases over the same reference, hatched where it replaces a
   stretch with no base pairing claimed (its letters still spelled, in the
   hatched style), white with the size written in it where it skips
   reference. Where it reads the reference on the other strand it is one
   block (PLAN-remastered-2.md section 4): outlined and arrowed, in the
   haplotype's own colour (a shade darker until 2026-12-08; the user: "is
   reversed stretch should not have a darker bg color, it should be the
   same"). A mismatch there is its chip with its letter (no letter until
   2026-12-08: "substitute is blank on is_reversed stretch, show them"),
   the base as the reference's strand reads it, under the reference base
   it changes, as the card shows it; a deletion its white, an insertion
   its mark. The pointer reads the whole block, whose card shows the
   stretch flipped. A block found from bases (baseNames.ts) is plain bar
   when its switch is off (variantShow.ts blockShown).
   Bases with no room on the reference are marks: a glyph above the bar at
   the point they go in, with "+n" when it fits, taking no room. Marks
   closer than a glyph's width share one, which names the largest and how
   many more ("+32.2 Kb & 2 more"). So the bar is the reference's length,
   like every other bar. Where the walk leaves the reference and never
   comes back, the bar stops at a cap, with "missing data" past it where it
   
   Painted, not drawn: one pass over the raster onto a canvas, and the
   pointer's x is the index into the raster, so a hover is a lookup and not
   a hit test. The canvas is sized to the screen's own pixels (canvasScreen).

   Zoomed out, below a pixel a base, the bar is painted from what
   barTiers.ts says it draws of its bins instead: the haplotype's colour,
   unbroken by gaps too small to see; a grey stripe across each bin with
   small variants where they are dense; each white gap at its true width,
   never widened; the big variants as themselves; a dark tick at each other
   small variant's base, on top of the gaps; and what is read on the other
   strand as one block, a shade darker, arrowed and outlined, as at every
   zoom. No letters. And the pointer reads it by bins too: a variant drawn
   as itself keeps its own card, a block its own, and anywhere else the
   pointer means the bin round it (zoomedOutTarget).
   ══════════════════════════════════════════════════════════════════════════ */

/** The band at the top of a row where the marks sit, above the bar. 14 px
    since 2026-12-07 (12 before; the user: "increase the top white part of
    the bar a bit so the insertion +N doesnt get clipped"): 8 px of room
    above a small triangle for its "+N". The row grew by the same 2 px
    (laneLayout.ts ROW_H), so the bar is as tall as it was. */
export const MARK_BAND = 14;
/** What the pointer is on. Zoomed out, `bin`: the bin round the pointer,
    from `from` to before `to` in reference bases, where it is on no
    variant drawn as itself. */
export type BarTarget =
  | { kind: "base"; part: RasterPart; offset: number; bp: number; zoom: NodeLetters | null; x: number; y: number; at: number }
  | { kind: "mark"; glyph: MarkGlyph; x: number; y: number; at: number }
  | { kind: "white"; white: WhiteRun; x: number; y: number; at: number }
  | { kind: "end"; cap: EndCap; x: number; y: number; at: number }
  /** A stretch read on the other strand, one block: the run, and the
      reference base under the pointer. */
  | { kind: "block"; part: RasterPart; bp: number; x: number; y: number; at: number }
  | { kind: "bin"; from: number; to: number; x: number; y: number; at: number }
  /** A multiallelic or nested site's line down the row (siteLines.ts
      siteLineAt), by the site's key. A click on it opens the site's card;
      a hover shows none (the user, 2026-12-23). */
  | { kind: "site"; key: string; x: number; y: number; at: number };

export interface BarCanvasProps {
  raster: BarRaster;
  /** The band, in pixels: the canvas is the whole of it. */
  width: number;
  height: number;
  /** The haplotype's colour. */
  color: string;
  /** Dimmed when another haplotype is the one being looked at. */
  dim: boolean;
  /** What the pointer is on as it moves over the bar: null where it is on
      nothing, and while a button is held. */
  onHover: (target: BarTarget | null) => void;
  /** What the hover says of the place clicked. */
  onPick: (target: BarTarget) => void;
  /** Zoomed out: what the bar draws of its bins (barTiers.ts), which it is
      painted from instead of part by part, and which the pointer reads.
      Every bar below a pixel a base has them and no other, so they are
      what says the bar is zoomed out: no letters or chips, and the pointer
      reads bins. */
  tiers?: BarTiers;
  /** Zoomed out: the bin a hover or a click at a point of the band reads,
      in reference bases (LinearView). */
  binAt?: (at: number) => { from: number; to: number } | null;
  /** The band's pixels in view when it was laid out, for a label that
      should sit where it can be seen. */
  view?: [number, number];
  /** On a haplotype's line of pieces (rowsShown.ts): the band's pixels
      this pass's piece shows, its slot cut to them (LinearView.tsx). A
      mark's number there is kept inside them, whole. */
  piece?: [number, number];
  /** With the gaps shown: the row is a pair, the reference's stretch and
      the ticks drawn above the bar (pairRow.ts). The canvas is PAIR_H
      taller for it. */
  paired?: boolean;
  /** The band's site lines (siteLines.ts): a mark is cut at them. */
  siteLines?: SiteLine[];
  /** The toolbar's "Show" switches (variantShow.ts): a hidden kind's
      chips are not painted.
      None given, everything is. The markers and the tiers come already
      without the hidden kinds. */
  show?: VariantShow;
  /** Told after each paint: the words a site's line would run through, in
      the canvas's pixels (siteLines.ts wordsOnLines): the lines' drawing
      leaves them clear. */
  onWords?: (words: WordBox[]) => void;
}

/** How many bases of the haplotype the card shows either side of what
    the pointer covers. */
const LETTER_HALF = 48;

/* Ivory hatching on the haplotype's pastel; see pastelColor. */
const HATCH_INK = "#fffff0";
const HATCH_PITCH = 6;
const HATCH_WIDTH = 1.5;
/* A mismatch is a chip with its letter, its colour saying what it is: a
   substitution's pastel blue, a delins' dark blue (chipKind.ts
   CHIP_FILL; the user, 2026-12-07). A replacement's letter is ink on the
   hatching, no chip, since no pairing is claimed. Zoomed out, a small
   variant's tick takes its kind's colour (tickInk below); this black is
   left for an inversion found from bases. */
const TICK_INK = "#000000";
const REPLACED_LETTER = "#1d2430";
/* A written base of the haplotype's own (a changed base, an insertion's
   base in its gap): its ground is the base's colour, the ruler's own
   (Sequence.tsx BASE_COLORS), its letter white as the ruler's (the user,
   2026-12-21: "we have similar colors for the alleles in eg3 in the
   rulers, can you use those colors for the bg of the alleles? for
   substitution and delins, the outline can be the blue/dark blue to
   indicate the variants"). A substitution's or delins' kind is then a
   layer under its bases, in the chip's colour (chipKind.ts CHIP_FILL),
   that shows as a band all round them (an outline inside the chip for
   some hours; the user, the same day: "instead of an outline maybe
   create another outer layer for sub and delins"). Where no letter is
   written the chip keeps its kind's colour whole. */
export const BASE_LETTER = "#ffffff";
export const baseFill = (letter: string): string =>
  (BASE_COLORS as Record<string, string>)[letter.toUpperCase()] ?? BASE_COLORS.N;
/** A substitution or delins: the full height of the bar, as the ref
    bar's bases are (the user, 2026-12-21: "make the hap bar the same
    height as the ref bar. Make the alleles sub and delins the full height
    of the bar"). Each written base a box in its own base's colour, and
    round the boxes an outline in the kind's colour, inside the bar:
    CHIP_EDGE over and under them, the thicker, and CHIP_SIDE inside the
    variant's first and last base, so the outline never lies over the
    base beside the variant. In CSS px, neither more than its share of a
    base's width; no side where that comes to under a screen pixel.
    Earlier that day, in a 32 px bar: an outline 4 px over and under a
    box of the letter's ink and a margin ("just use outlines, this is
    getting too complicated, make the top and bottom outline higher
    pixel"; "remove the outer layout thing"). */
const CHIP_EDGE = 2;
const CHIP_EDGE_OF_BASE = 0.25;
const CHIP_SIDE = 1;
const CHIP_SIDE_OF_BASE = 0.12;
/** The bar's last CSS pixel is out of sight on a lane's last row: eg3
    lays each track's bottom border over it (eg-browser/src/index.css,
    .Track-border-container: absolute over the track, z-index 5,
    border-bottom 1px lightgray). A variant's boxes stop that much higher,
    so its outline shows as thick under them as over them; and a reverse
    block's outline runs that much higher at its foot, so it shows there,
    over the ticks and chips inside the block as along its top (the user,
    2026-12-21: "if there are inverse areas that overlaps, then the overlap
    area gets the outline color of the inverse"; its foot was under the
    border, never seen, until then). On a row inside a lane ("+N copies"
    shown) both stand a pixel above the bar's foot. */
const BAR_FOOT = 1;
/** The most of the bar's height a written base's letter may take (the
    font's size; its ink is some two thirds of that, inside the box the
    outline leaves). */
const LETTER_OF_BAR = 0.8;
/** A written base's weight, by its size in screen pixels: bold, so its
    white strokes are two screen pixels and more on its colour, not one
    grey one; regular where a letter is so small that bold closes it up. */
const BOLD_FROM = 9;
export const letterWeight = (fontPx: number): number => (fontPx >= BOLD_FROM ? 700 : 400);
/* What is read on the reverse strand: arrows pointing left, as
   AnnotationArrows draws a minus-strand query in genomealign. Dark only at
   every zoom: zoomed out each was stroked over a wider white one until
   2026-12-08 (the user: "You do a weird double shade for inversions?
   remove the inner shade for them"). */
const STRAND_INK = "rgba(0, 0, 0, 0.55)";
const ARROW_WIDTH = 5;
const ARROW_SEPARATION = 16;
const ARROW_HEIGHT = 13;
/* A mark: a small triangle over the bar, and above an insertion's its
   size. Its colour says what it is (barRaster.ts MarkTone): green an
   insertion, at a site or not; inside a copies stretch a deletion's is
   red and changed bases' the stretch's cyan. Since 2026-12-23 nothing
   inside a multiallelic or nested site has a marker but an insertion (the
   user: "remove the purple, yellow marks, deletion marks, inside
   nested/multi"). From 2026-12-06 until then a deletion there had a red
   one and changed bases one in the site's colour. */
/* An insertion's green. Blue for some hours of 2026-12-07, then the user:
   "change insertion color back to its previous". */
export const MARK_INK = "#16a34a";
export const MARK_WORDS = "#15803d";
/** A mark at a pixel a base or more: a small triangle over the bar, its
    tip on the bar's top line (the user, 2026-12-06, after a day of round
    bullets: "Switch the bullet for variants back to the markers, but keep
    them small"). 6 px wide, 5 tall, at every zoom since 2026-12-07 (a
    larger one zoomed out until then). */
export const MARK_SMALL_HALF = 3;
export const MARK_SMALL_TALL = 5;
/** Two sizes written above their marks may overlap by this much (the
    user: "it doesn't matter if they overlap slightly"). */
const LABEL_OVERLAP_PX = 3;
/** The "+N" above a small triangle: 8 px, 9 before (the user, 2026-12-07:
    "decrease the font size +N a bit to fit"). The room over the triangle
    is the band's height less the triangle's 5 and a pixel between. */
const MARK_SMALL_FONT = 8;
/** The "+" before the number, smaller than it and close to it, to save room
    (the user, 2026-12-08: "Make the + above insertion marker smaller and
    more compact to the number to save some space"): its font as a part of
    the number's, and the room between the "+"'s ink and the number's, in
    CSS pixels. Until then "+N" was one word in one font. */
const PLUS_OF_FONT = 0.7;
const PLUS_GAP_PX = 0.4;
/** The number over an insertion's marker (the user, 2026-12-24: "dont draw
    the + for insertion markers. Don't draw a number if insertion < 5"): no
    "+" before it, and none at all under this many bases; the green marker
    alone says a small insertion, its card the size. */
const MARK_PLUS = false;
const MARK_NUMBER_FROM_BP = 5;
/** The user, 2026-12-06 night: "try FFF2A5 but darker and easier to see on
    white for the multi": that yellow's hue, deep enough to hold as a 1 px
    line and a 6 px marker on white (salmon FF8882 that afternoon, teal
    0D7377 that morning, violet before). That was the mustard D9A400 for an
    hour; the user: "use a different shade of yellow that dont look like
    poop". So a clear, bright yellow: a dark yellow is always a brown. */
export const MULTIALLELIC_INK = "#FFC400";
export const NESTED_INK = "#6A3DB8";
/** A copies stretch (copyStretch.ts): its lines, and the marker of changed
    bases inside one. Cyan, solid; the lines' own rule is in the css. */
export const COPIES_INK = "#0891B2";
/** Below this a letter is a smudge, so none is drawn. */
const SEQUENCE_MIN_SIZE = 4;
const MONO_STACK = 'ui-monospace, "SFMono-Regular", Consolas, "Liberation Mono", monospace';
const SANS_STACK = 'system-ui, -apple-system, "Segoe UI", sans-serif';
const DIM_ALPHA = 0.3;
const LETTER_SAMPLE = "ACGTN";
const INK_PROBE_SIZE = 100;
/* A deletion's size, in the white it leaves: small and red, the deletion's
   colour (the user, 2026-12-02). "missing data" past a bar's end is no
   deletion and stays grey. */
const DELETION_FONT = 11;
export const DELETION_WORDS = "#b91c1c";
const DELETION_INK = "#6b7280";
const DELETION_PAD = 4;
/* With the gaps shown (gapAxis.ts; PLAN-tracks-gaps.md stage 3): the thin
   line across a gap the row has no bases in, near black so it does not
   read as a thin piece of a bar, and its width in CSS pixels; and the
   border round an insertion's bases drawn in their gap, in the marker's
   colour, at a pixel a base or more. */
const GAP_LINE_INK = "#111827";
const GAP_LINE_WIDTH = 1;
/** Pixels a base in this row, for the thin line's dashes (gapDash.ts):
    from a gap's own stretch, or else from a part with bases. */
const rowScale = (raster: BarRaster): number => {
  for (const line of raster.gapLines) {
    if (line.len > 0 && line.right > line.left) return (line.right - line.left) / line.len;
  }
  for (const part of raster.parts) {
    if (part.kind !== "white" && part.len > 0 && part.right > part.left) return (part.right - part.left) / part.len;
  }
  return 0;
};
const INSERTED_BORDER = 1;
/* Its size written in an insertion's bases, "+705 insertion", where they
   are this wide and too narrow for their letters; in the marker's colour
   for words. */
const INSERTED_LABEL_MIN = 110;
/* The pair (pairRow.ts): the reference's stretch in the ref bar's slate,
   and the ticks where the row's base is the reference's. A tick a base
   from two pixels a base; closer than that they would run together, so the
   stretch is shaded as dark as its ticks would make it. */
const PAIR_REF_INK = "#5d6d8e";
const PAIR_TICK_INK = "#000000";
const PAIR_TICK_ALPHA = 0.7;
const PAIR_TICK_EACH_FROM = 2;
const INSERTED_LABEL_FONT = 10.5;
/* A block's outline, in CSS pixels, and in screen pixels: a CSS pixel since
   2026-12-08 (the user: "Make the reversed border thinner"; 1.5 until
   then). The canvas's scale is its backing width over a CSS width that is a
   product of floats (bases times pixels a base), so at 100% it can be one
   rounding step under 1: the small allowance keeps the outline the same
   width either way. */
const BLOCK_RING_WIDTH = 1;
const blockRingWidth = (sx: number) => Math.max(1, Math.round(BLOCK_RING_WIDTH * sx + 1e-6));
/* A bar's end where the walk leaves the reference for good: a dark cap,
   and "missing data" past it in the deletion's grey, set in italics. */
const END_INK = "#374151";
const END_WIDTH = 2;
const END_TEXT = "missing data";
/** Zoomed out, the grey stripe of a bin with small variants, by its cell's
    class (barTiers.ts), 1 to 5: under 1, 1-3, 3-10, 10-30, and 30 or more
    small variants per kb. Fixed and neutral, the same on every lane, each
    at least 0.06 darker than the one before in OKLCH lightness. The
    darkest is a mid grey, well lighter than the ticks' black and the caps'
    ink, so a dense stretch is not read as missing data; the lightest is
    well darker than a white gap. Each differs from every pastel a lane can
    be given by at least ΔE 5 in OKLab (× 100), classes 4 and 5 by at least
    12 (claude-memory/testing/tools/drawCheck.mjs checks all of this). */
export const STRIPE_INKS: readonly string[] = ["#b7b7b7", "#a4a4a4", "#919191", "#7f7f7f", "#6d6d6d"];
/** Zoomed out, a dense bin's stripe in the colour of its commonest kind of
    small variant, and not in its cell's grey (PLAN-zoomed-out.md section
    14). Off, the stripes are the greys again, which say how many small
    variants a kb and not what they are. One or the other: my switch for
    the user to judge by, 2026-12-07. */
export const STRIPES_BY_KIND = true;
/** Places closer than this, in screen pixels, are one: the axis's own
    arithmetic (a band 4,032 px wide comes out 4,031.9999999999986) must
    not move a label at the view's edge by a pixel, nor cut it. */
const SAME_PX = 1e-6;

function BarCanvas({
  raster,
  width,
  height,
  color,
  dim,
  onHover,
  onPick,
  tiers,
  binAt,
  view,
  piece,
  paired,
  siteLines,
  show,
  onWords,
}: BarCanvasProps) {
  const wordsOut = useRef(onWords);
  wordsOut.current = onWords;
  const ref = useRef<HTMLCanvasElement>(null);
  const nudge = useRef(0);
  const screen = useScreenSize(ref);
  const fitted = useRef<FittedCanvas | null>(null);
  /* The backing store's size, written as the element renders so the
     effect's fitCanvas finds it set (canvasScreen.ts backingSize). */
  const backing = backingSize(width, height, screen);

  const repaint = useCallback(() => {
    if (!fitted.current) return;
    const words = paintBar(fitted.current, { raster, width, height, color, tiers, view, piece, pair: paired ? raster.pair : null, lines: siteLines, show });
    wordsOut.current?.(wordsOnLines(words, siteLines ?? []));
  }, [raster, width, height, color, tiers, view, piece, paired, siteLines, show]);

  /* Painted again only for a new size or something new to draw: the
     observer's exact size usually matches the first paint's guess. */
  const painted = useRef<{ repaint: () => void; pw: number; ph: number } | null>(null);
  useLayoutEffect(() => {
    const canvas = ref.current;
    if (!canvas || width <= 0 || height <= 0) return;
    const ready = fitCanvas(canvas, width, height, screen, nudge);
    if (!ready) return;
    fitted.current = ready;
    const last = painted.current;
    if (last && last.repaint === repaint && last.pw === ready.pw && last.ph === ready.ph) return;
    repaint();
    painted.current = { repaint, pw: ready.pw, ph: ready.ph };
  }, [repaint, screen, width, height]);

  /** What is under the pointer. */
  const targetAt = (event: React.MouseEvent<HTMLCanvasElement>): BarTarget | null => {
    const box = event.currentTarget.getBoundingClientRect();
    const at = event.clientX - box.left;
    const y = event.clientY - box.top;
    const x = event.clientX;
    const clientY = event.clientY;
    if (tiers) return zoomedOutTarget(raster, tiers, binAt, siteLines, { at, y, x, clientY });
    /* A mark's small triangle is over the bar, its tip on the bar's top
       line: the pointer on it means it, the nearest where two overlap.
       Above it, its number's band answers for it too. */
    const barTop = MARK_BAND + (paired && raster.pair ? PAIR_H : 0);
    if (y >= barTop - MARK_SMALL_TALL - 1 && y < barTop + 1) {
      let near: MarkGlyph | null = null;
      for (const glyph of raster.marks) {
        const away = Math.abs(glyph.x - at);
        if (!glyph.triangle && away <= MARK_SMALL_HALF + 1 && (!near || away < Math.abs(near.x - at))) near = glyph;
      }
      if (near) return { kind: "mark", glyph: near, x, y: clientY, at };
    }
    if (y < MARK_BAND + 2) {
      const glyph = markAt(raster, at);
      if (glyph) return { kind: "mark", glyph, x, y: clientY, at };
    }
    /* A site's line, after the markers, which are drawn over it, and
       before everything the line runs across. */
    const line = siteLineAt(siteLines ?? [], at);
    if (line) return { kind: "site", key: line.key, x, y: clientY, at };
    /* A stretch read on the other strand is one block: the pointer reads
       it whole, its whites included, and the card shows the place. */
    const run = raster.runs.find((part) => at >= part.left && at < part.right);
    if (run) {
      const into = Math.floor(((at - run.left) / (run.right - run.left)) * run.len);
      return { kind: "block", part: run, bp: run.ref + Math.min(run.len - 1, Math.max(0, into)), x, y: clientY, at };
    }
    const inserted = roomedAt(raster, at);
    if (inserted) return { kind: "mark", glyph: inserted, x, y: clientY, at };
    const hit = hitAt(raster, at);
    if (hit) {
      return {
        kind: "base",
        part: hit.part,
        offset: hit.offset,
        bp: hit.bp,
        zoom: lettersAround(raster, hit, LETTER_HALF),
        x,
        y: clientY,
        at,
      };
    }
    const cap = capAt(raster, at);
    if (cap) return { kind: "end", cap, x, y: clientY, at };
    /* In the bar a deletion's white answers for itself: a site's bullet
       over it answers in the band above (it hid the deletion's own card,
       the review, 2026-12-06). A bullet that holds an insertion, which
       takes no room in the bar, still answers here. */
    const glyph = markAt(raster, at);
    const white = whiteAt(raster, at);
    if (glyph && (!white || glyph.parts.some((index) => raster.parts[index].kind === "mark"))) return { kind: "mark", glyph, x, y: clientY, at };
    if (white) return { kind: "white", white, x, y: clientY, at };
    return null;
  };

  return (
    <canvas
      ref={ref}
      className="pgv-lane-canvas"
      width={backing.width}
      height={backing.height}
      style={{ width, height, opacity: dim ? DIM_ALPHA : 1 }}
      onClick={(event) => {
        /* The release of a pan picks nothing (dragGuard.ts). */
        if (clickWasDrag()) return;
        const target = targetAt(event);
        if (target) onPick(target);
      }}
      onMouseMove={(event) => {
        /* A held button is a pan about to happen; between the press and
           the move the reader is not asking about what is under it. Nor
           where a pan was let go, until the pointer leaves the place. */
        if (hoverHeld(event)) {
          onHover(null);
          return;
        }
        onHover(targetAt(event));
      }}
      onMouseLeave={() => onHover(null)}
    />
  );
}

/**
 * What the pointer is on zoomed out, below a pixel a base, where a pixel
 * holds several bases and the part painted there is usually the match
 * after an SNV: about four SNVs in five could not be pointed at one by
 * one. So the pointer reads the bin round it (`binAt`), whose card lists
 * them. A variant drawn as itself keeps its own card, as at mid zoom,
 * checked in this order: a kept mark's glyph in the marks' band, a site's
 * line (a click on it opens the site's card), a cap, a
 * stretch read on the other strand (one block at every zoom: its card
 * shows it flipped, at the place under the pointer), a white gap and a
 * big deletion-insertion's hatching. A bin holding none of the row's bases is nothing (binAt
 * gives null): no card on an empty stretch, as at mid zoom.
 */
function zoomedOutTarget(
  raster: BarRaster,
  tiers: BarTiers,
  binAt: BarCanvasProps["binAt"],
  lines: SiteLine[] | undefined,
  { at, y, x, clientY }: { at: number; y: number; x: number; clientY: number },
): BarTarget | null {
  if (y < MARK_BAND + 2) {
    const glyph = markAt(raster, at);
    if (glyph) return { kind: "mark", glyph, x, y: clientY, at };
  }
  const line = siteLineAt(lines ?? [], at);
  if (line) return { kind: "site", key: line.key, x, y: clientY, at };
  const cap = capAt(raster, at);
  if (cap) return { kind: "end", cap, x, y: clientY, at };
  const inserted = roomedAt(raster, at);
  if (inserted) return { kind: "mark", glyph: inserted, x, y: clientY, at };
  /* No card for what is read on the other strand zoomed out: the pointer
     there means the bin round it, as anywhere else (the user, 2026-12-08:
     "Remove the hover for zoomed out view for inversion"). Its card, the
     stretch flipped, is the block's at a pixel a base or more. */
  const white = raster.whites.find((run) => pointedAt(run, at));
  if (white) return { kind: "white", white, x, y: clientY, at };
  const hit = ownPartAt(raster, tiers, at);
  if (hit) {
    const { part, offset, bp } = hit;
    return { kind: "base", part, offset, bp, zoom: lettersAround(raster, hit, LETTER_HALF), x, y: clientY, at };
  }
  const bin = binAt?.(at);
  return bin ? { kind: "bin", from: bin.from, to: bin.to, x, y: clientY, at } : null;
}

/** With the gaps shown: the mark whose inserted bases, drawn in their
    gap, are under the pointer. */
function roomedAt(raster: BarRaster, at: number): MarkGlyph | null {
  if (!raster.gapped) return null;
  const part = raster.parts.find((one) => one.roomed && at >= one.left && at < one.right);
  return part ? (raster.marks.find((glyph) => glyph.parts.includes(part.index)) ?? null) : null;
}

/** Whether the pointer is on a stretch of the bar: inside it, or within
    half a pixel of its middle, so one narrower than a pixel can still be
    pointed at. */
const pointedAt = ({ left, right }: { left: number; right: number }, at: number) => {
  const middle = (left + right) / 2;
  return at >= Math.min(left, middle - 0.5) && at < Math.max(right, middle + 0.5);
};

/** Zoomed out, the part drawn as a variant of its own under the pointer,
    other than a white or a mark: a big deletion-insertion's replaced
    bases, hatched, or what an arrow glyph stands for, the inverted span
    under it first. Null elsewhere. */
function ownPartAt(raster: BarRaster, tiers: BarTiers, at: number): BarHit | null {
  for (const big of tiers.big) {
    if (big.fill !== "hatch") continue;
    for (const index of big.parts) {
      const part = raster.parts[index];
      if (part?.kind === "replaced" && pointedAt(part, at)) return hitIn(part, at);
    }
  }
  /* An inversion's arrow glyph has no card of its own zoomed out (the
     user, 2026-12-08: "Remove the hover for zoomed out view for
     inversion"): the bin's. */
  return null;
}

/** A part's base at the pointer: the one its pixel shows, or the end
    nearer the pointer where the pointer is just past the part. */
function hitIn(part: RasterPart, at: number): BarHit {
  const perBase = part.right > part.left && part.len > 0 ? (part.right - part.left) / part.len : 1;
  const offset = Math.min(Math.max(0, part.len - 1), Math.max(0, Math.floor((at - part.left) / perBase)));
  return { part, offset, pixel: Math.round(at), bp: ownOf(part, offset) };
}

interface BarPaint {
  raster: BarRaster;
  width: number;
  height: number;
  color: string;
  tiers?: BarTiers;
  view?: [number, number];
  piece?: [number, number];
  pair?: PairRow | null;
  lines?: SiteLine[];
  show?: VariantShow;
}

/** A small variant's tick zoomed out, by its kind (the user, 2026-12-07:
    "instead every variant being black or shades of it ... shade the
    variants the colors that we give each of them"): a substitution's and
    a delins' are their chips' colours, an insertion's the marks' green. An
    inversion found from bases keeps the black. */
export const tickInk = (kind: BarTiers["ticks"][number]["kind"]): string =>
  /* The only inversion ticked or striped zoomed out is one found from bases
     (barTiers.ts): a delins HGVS names an inversion, which keeps the delins
     colour (the user, 2026-12-08: "if its an inversion, but its a
     substitute or delins, use their colors before inversion for shading in
     the zoomed out view"; asked, "Delins colour, switch hides"). Black
     until then. */
  kind === "SNV" ? CHIP_FILL.SNV : kind === "MNV" || kind === "deletion-insertion" || kind === "inversion" ? CHIP_FILL.MNV : kind === "insertion" ? MARK_INK : TICK_INK;

/** A mark's colour by what it says. */
export const TONE_INK: Record<MarkTone, string> = {
  insertion: MARK_INK,
  deletion: DELETION_WORDS,
  copies: COPIES_INK,
};

/** The kinds that take room on the bar, and so are painted in its colour. */
const roomy = (part: RasterPart) =>
  part.kind === "match" || part.kind === "mismatch" || part.kind === "replaced" || part.kind === "inverted";

/** Where the bar is on its canvas, in screen pixels. */
interface BarBox {
  pw: number;
  sx: number;
  sy: number;
  top: number;
  tall: number;
  /** Where a mark's glyph points: the top of the row under the marks'
      band, which is the bar's top, or the pair's. */
  tip: number;
}

/** One row's bar: its runs, the hatching, the arrows, the letters, the
    whites' sizes and the marks; zoomed out, from its tiers. */
function paintBar({ ctx, pw, ph, sx, sy }: FittedCanvas, paint: BarPaint): WordBox[] {
  const { raster, width, height, color, tiers, view, piece, pair, lines, show } = paint;
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  const toScreen = (x: number) => Math.round(x * sx);
  /* The bar under the marks' band, and under the pair's upper half where
     the row is one, down to the row's foot: nothing under it (the user,
     2026-12-06: "remove the slight bottom padding below each track"). */
  const tip = Math.round(MARK_BAND * sy);
  const over = MARK_BAND + (pair ? PAIR_H : 0);
  const top = Math.round(over * sy);
  const tall = Math.max(1, Math.round((height - over) * sy));
  const clip = (a: number, b: number): [number, number] => [Math.max(0, a), Math.min(pw, b)];
  const box: BarBox = { pw, sx, sy, top, tall, tip };
  if (pair) paintPair(ctx, pair, box);

  /* Zoomed out, below a pixel a base, from its tiers; everything after
     this is a bar at a pixel a base or more. */
  if (tiers) {
    paintBins(ctx, raster, tiers, color, box, show);
    return paintOver(ctx, raster, view, box, color, lines, piece);
  }

  /* The bar itself: one fillRect per run of touching parts, every break
     at least a screen pixel wide so it can be seen. */
  ctx.fillStyle = color;
  eachRun(raster.parts, roomy, sx, pw, (from, to) => ctx.fillRect(from, top, to - from, tall));

  /* A stretch read on the other strand: one block, in the bar's own
     colour (no darker shade since 2026-12-08, as zoomed out since
     2026-12-07): its arrows and its outline say it. One found from bases
     and switched off in the toolbar has neither. */
  const isRun = (part: RasterPart) => part.kind === "inverted" && blockShown(show, part);

  /* White where the haplotype skips reference, at least a screen pixel
     wide, cleared after the runs so a deletion inside an inverted span
     shows through the arrows too. */
  for (const part of raster.parts) {
    if (part.kind !== "white" || !(part.right > part.left)) continue;
    const a = toScreen(part.left);
    const b = Math.max(a + 1, toScreen(part.right));
    const [from, to] = clip(a, b);
    if (to > from) ctx.clearRect(from, top, to - from, tall);
  }

  /* The hatching: the replacements' bases. */
  ctx.strokeStyle = HATCH_INK;
  ctx.lineWidth = HATCH_WIDTH * sx;
  eachRun(
    raster.parts,
    (part) => part.kind === "replaced",
    sx,
    pw,
    (from, to) => hatch(ctx, from, to, top, tall, HATCH_PITCH * sx),
  );

  /* Arrows pointing left over what is read on the other strand: an
     inverted run. The parts inside it are drawn over its span and take no
     arrows of their own. */
  ctx.strokeStyle = STRAND_INK;
  ctx.lineWidth = Math.max(1, Math.round(sx));
  eachRun(raster.parts, (part) => part.arrowed && !part.inverted && roomy(part) && blockShown(show, part), sx, pw, (from, to) =>
    arrows(ctx, from, to, top, tall, sx),
  );

  /* The letters, where a base is wide enough for one: a mismatch's on a
     chip, a replacement's on the hatching. A mismatch keeps its chip
     where its letter would not fit - a dark tick a base wide, at mid
     zoom. Zoomed out a bar has neither: it was painted from its tiers. */
  ctx.textAlign = "left";
  ctx.textBaseline = "alphabetic";
  ctx.font = `${letterWeight(INK_PROBE_SIZE)} ${INK_PROBE_SIZE}px ${MONO_STACK}`;
  const probe = ctx.measureText(LETTER_SAMPLE);
  const inkAbove = probe.actualBoundingBoxAscent / INK_PROBE_SIZE;
  const inkBelow = probe.actualBoundingBoxDescent / INK_PROBE_SIZE;
  for (const part of raster.parts) {
    if ((part.kind !== "mismatch" && part.kind !== "replaced") || !part.seq || part.len <= 0) continue;
    if (part.right <= 0 || part.left >= width) continue;
    const perBase = (part.right - part.left) / part.len;
    const size = Math.min(sequenceFit(perBase), (tall / sy) * LETTER_OF_BAR);
    /* Lettered inside a block too (since 2026-12-08): the part's bases are
       the flipped reading's (rowAlign.ts), so the letter is the base on
       the reference's strand, under the reference base it changes. */
    const spell = size >= SEQUENCE_MIN_SIZE;
    if (!spell && part.kind !== "mismatch") continue;
    /* A kind switched off in the toolbar: no chip, no letter. */
    if (part.kind === "mismatch" && show && !chipShown(show, part.chip ?? "SNV")) continue;
    let advance = 0;
    let baseline = 0;
    /* Unlettered, a chip is the kind's colour the bar's full height;
       lettered, its boxes are the bar less the outline over and under
       them and the foot out of sight. */
    let chipTop = top;
    let chipBottom = top + tall;
    if (spell) {
      const fontPx = Math.floor(size * sy);
      ctx.font = `${letterWeight(fontPx)} ${fontPx}px ${MONO_STACK}`;
      advance = ctx.measureText(LETTER_SAMPLE).width / LETTER_SAMPLE.length;
      const above = inkAbove * fontPx;
      const below = inkBelow * fontPx;
      const edge = Math.max(1, Math.round(Math.min(CHIP_EDGE, perBase * CHIP_EDGE_OF_BASE) * sy));
      const foot = Math.round(BAR_FOOT * sy);
      chipTop = top + edge;
      chipBottom = Math.max(chipTop + 1, top + tall - foot - edge);
      baseline = Math.round((chipTop + chipBottom) / 2 + (above - below) / 2);
    }
    const first = Math.max(0, Math.floor(-part.left / perBase));
    const last = Math.min(part.len, Math.ceil((width - part.left) / perBase));
    const partFrom = toScreen(part.left);
    const partTo = toScreen(part.right);
    /* The variant's outline, in its kind's colour: its columns the bar's
       full height, under its bases' boxes. */
    const side = Math.round(Math.min(CHIP_SIDE, perBase * CHIP_SIDE_OF_BASE) * sx);
    if (part.kind === "mismatch" && spell && partTo > partFrom) {
      ctx.fillStyle = CHIP_FILL[part.chip ?? "SNV"];
      ctx.fillRect(partFrom, top, partTo - partFrom, tall);
    }
    for (let i = first; i < last; i++) {
      const letter = part.seq.charAt(i);
      if (!letter) continue;
      const a = toScreen(part.left + i * perBase);
      const b = i < part.len - 1 ? toScreen(part.left + (i + 1) * perBase) : partTo;
      if (b <= a) continue;
      if (part.kind === "mismatch") {
        /* A written base's box stops short of the variant's two ends by
           the outline's side, where there is room for one. */
        const inset = spell && b - a > 3 * side ? side : 0;
        const boxFrom = a + (i === 0 ? inset : 0);
        const boxTo = b - (i === part.len - 1 ? inset : 0);
        ctx.fillStyle = spell ? baseFill(letter) : CHIP_FILL[part.chip ?? "SNV"];
        ctx.fillRect(boxFrom, chipTop, boxTo - boxFrom, chipBottom - chipTop);
        ctx.fillStyle = spell ? BASE_LETTER : CHIP_LETTER[part.chip ?? "SNV"];
      } else {
        ctx.fillStyle = REPLACED_LETTER;
      }
      if (spell) ctx.fillText(letter, Math.round((part.left + (i + 0.5) * perBase) * sx - advance / 2), baseline);
    }
  }

  /* Each block's outline, over what is drawn inside it: where a chip
     crosses it, the outline's colour. Its foot above the track's border. */
  if (raster.runs.length) {
    const ring = blockRingWidth(sx);
    const seen = tall - Math.round(BAR_FOOT * sy);
    ctx.strokeStyle = blockRing(color);
    ctx.lineWidth = ring;
    eachRun(raster.parts, isRun, sx, pw, (from, to) => {
      if (to - from > ring && seen > ring) ctx.strokeRect(from + ring / 2, top + ring / 2, to - from - ring, seen - ring);
    });
  }

  return paintOver(ctx, raster, view, box, color, lines, piece);
}

/** The pair's upper half (pairRow.ts), under the marks' band: the thin
    line from end to end of the reference's stretch, a block wherever the
    reference has bases, and under it the ticks where the row's base is
    the reference's. */
function paintPair(ctx: CanvasRenderingContext2D, pair: PairRow, { pw, sx, sy, tip }: BarBox) {
  const clip = (a: number, b: number): [number, number] => [Math.max(0, a), Math.min(pw, b)];
  const refTall = Math.max(1, Math.round(PAIR_REF_H * sy));
  if (pair.line) {
    const thick = Math.max(1, Math.round(GAP_LINE_WIDTH * sy));
    const [from, to] = clip(Math.round(pair.line.left * sx), Math.round(pair.line.right * sx));
    ctx.fillStyle = GAP_LINE_INK;
    /* Dashed, as every thin line for no bases is (gapDash.ts); the shortest
       dash, the pair knowing no scale of its own. */
    if (to > from) fillDashed(ctx, from, to, Math.round(tip + refTall / 2 - thick / 2), thick, gapDash(0) * sx, Math.round(pair.line.left * sx));
  }
  ctx.fillStyle = PAIR_REF_INK;
  for (const block of pair.blocks) {
    const a = Math.round(block.left * sx);
    const [from, to] = clip(a, Math.max(a + 1, Math.round(block.right * sx)));
    if (to > from) ctx.fillRect(from, tip, to - from, refTall);
  }
  const ticksTop = tip + refTall + Math.round(sy);
  const ticksTall = Math.max(1, Math.round((PAIR_H - PAIR_REF_H - 2) * sy));
  ctx.fillStyle = PAIR_TICK_INK;
  for (const run of pair.agree) {
    const perBase = (run.right - run.left) / run.len;
    if (perBase >= PAIR_TICK_EACH_FROM) {
      ctx.globalAlpha = PAIR_TICK_ALPHA;
      const wide = Math.max(1, Math.round(sx));
      const first = Math.max(0, Math.floor(-run.left / perBase));
      const last = Math.min(run.len, Math.ceil((pw / sx - run.left) / perBase));
      for (let i = first; i < last; i++) ctx.fillRect(Math.round((run.left + (i + 0.5) * perBase) * sx - wide / 2), ticksTop, wide, ticksTall);
    } else {
      /* As dark as ticks half a pixel to a pixel wide would make it. */
      ctx.globalAlpha = PAIR_TICK_ALPHA * Math.min(1, Math.max(0.5, perBase * 0.6) / perBase);
      const [from, to] = clip(Math.round(run.left * sx), Math.round(run.right * sx));
      if (to > from) ctx.fillRect(from, ticksTop, to - from, ticksTall);
    }
  }
  ctx.globalAlpha = 1;
}

/** Whether a label, in screen pixels from where it starts to where it
    ends, is clear of the view's edges. A label is drawn whole inside the
    view or not at all: cut by the view's edge, "+21,909" lost its "+" and
    read as a coordinate. One wholly outside the view, in the band either
    side, is drawn, to be seen whole in a pan. */
function uncutBy(view: [number, number] | undefined, sx: number) {
  const edges = view ? [view[0] * sx, view[1] * sx] : [];
  return (from: number, to: number) => !edges.some((edge) => from < edge - SAME_PX && to > edge + SAME_PX);
}

/** What every bar draws over its runs, at every zoom: each drawn white's
    size where it fits, the marks' glyphs and the caps. */
function paintOver(
  ctx: CanvasRenderingContext2D,
  raster: BarRaster,
  view: [number, number] | undefined,
  { pw, sx, sy, top, tall }: BarBox,
  color: string,
  lines?: SiteLine[],
  piece?: [number, number],
): WordBox[] {
  const clip = (a: number, b: number): [number, number] => [Math.max(0, a), Math.min(pw, b)];
  const uncut = uncutBy(view, sx);
  /* Where words are written, for the sites' lines to leave clear: from
     `from` to `to`, `fontPx` tall about `middle` (screen pixels). */
  const words: WordBox[] = [];
  const wrote = (from: number, to: number, middle: number, fontPx: number) =>
    words.push({ left: from / sx, right: to / sx, top: (middle - fontPx / 2) / sy, bottom: (middle + fontPx / 2) / sy });
  /* Words set on their baseline: figures stand about 0.72 of the font tall. */
  const wroteOn = (from: number, to: number, baseline: number, fontPx: number) => wrote(from, to, baseline - 0.36 * fontPx, fontPx);

  /* With the gaps shown. The thin line across each stretch of a gap the
     row has no bases in, dashed as the genomealign track draws its own
     (gapDash.ts); then each insertion's bases in their gap: the
     bar's colour, inside a border of the marker's colour where a base is a
     pixel or more. */
  const dash = gapDash(rowScale(raster)) * sx;
  if (raster.gapLines.length) {
    ctx.fillStyle = GAP_LINE_INK;
    const thick = Math.max(1, Math.round(GAP_LINE_WIDTH * sy));
    const y = Math.round(top + tall / 2 - thick / 2);
    for (const line of raster.gapLines) {
      const start = Math.round(line.left * sx);
      const [from, to] = clip(start, Math.round(line.right * sx));
      if (to > from) fillDashed(ctx, from, to, y, thick, dash, start);
    }
  }
  /* The parts whose block in the gap was written with its size: their
     glyph's label would say the size a second time (2026-12-04). */
  const sizedInGap = new Set<number>();
  for (let index = 0; index < raster.parts.length; index++) {
    const part = raster.parts[index];
    if (!part.roomed || !(part.right > part.left)) continue;
    const a = Math.round(part.left * sx);
    const [from, to] = clip(a, Math.max(a + 1, Math.round(part.right * sx)));
    if (to <= from) continue;
    ctx.fillStyle = color;
    ctx.fillRect(from, top, to - from, tall);
    const perBase = (part.right - part.left) / part.roomed;
    const edge = Math.max(1, Math.round(INSERTED_BORDER * sx));
    if (perBase >= 1 && to - from > 2 * edge && tall > 2 * edge) {
      ctx.strokeStyle = MARK_INK;
      ctx.lineWidth = edge;
      ctx.strokeRect(from + edge / 2, top + edge / 2, to - from - edge, tall - edge);
    }
    /* Its letters where a base is wide enough for one, as a replacement's
       are (the gap holds every base: barRaster.ts gives room to all of an
       insertion or none); else its size, where its bases are wide enough
       for the words. */
    /* As big as a changed base's letter beside it, no bigger. */
    const size = Math.min(sequenceFit(perBase), (tall / sy) * LETTER_OF_BAR);
    if (part.seq && !part.inverted && size >= SEQUENCE_MIN_SIZE && part.roomed >= part.len) {
      const fontPx = Math.floor(size * sy);
      ctx.font = `${letterWeight(fontPx)} ${fontPx}px ${MONO_STACK}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "alphabetic";
      const probe = ctx.measureText(LETTER_SAMPLE);
      const advance = probe.width / LETTER_SAMPLE.length;
      const baseline = Math.round(top + tall / 2 + (probe.actualBoundingBoxAscent - probe.actualBoundingBoxDescent) / 2);
      /* Each inserted base on its own base's colour, everything inside
         the block's border, as a changed base's box. */
      const cellTop = top + edge;
      const cellBottom = top + tall - edge;
      for (let i = 0; i < part.roomed; i++) {
        const letter = part.seq.charAt(i);
        const x = (part.left + (i + 0.5) * perBase) * sx;
        if (!letter || x < 0 || x > pw) continue;
        const [a, b] = clip(Math.max(from + edge, Math.round((part.left + i * perBase) * sx)), Math.min(to - edge, Math.round((part.left + (i + 1) * perBase) * sx)));
        if (b > a && cellBottom > cellTop) {
          ctx.fillStyle = baseFill(letter);
          ctx.fillRect(a, cellTop, b - a, cellBottom - cellTop);
        }
        ctx.fillStyle = BASE_LETTER;
        ctx.fillText(letter, Math.round(x - advance / 2), baseline);
      }
    } else if (part.right - part.left >= INSERTED_LABEL_MIN) {
      const text = `+${part.len.toLocaleString()} insertion`;
      ctx.font = `600 ${Math.round(INSERTED_LABEL_FONT * sy)}px ${SANS_STACK}`;
      ctx.textAlign = "left";
      ctx.textBaseline = "middle";
      const w = ctx.measureText(text).width;
      /* In what of the bases is in view, as a deletion's size is. */
      let [a0, b0] = [from, to];
      if (view) {
        const p = Math.max(a0, view[0] * sx);
        const q = Math.min(b0, view[1] * sx);
        if (q - p >= w + 2 * DELETION_PAD * sx) [a0, b0] = [p, q];
      }
      const at = Math.round((a0 + b0 - w) / 2);
      if (w + 2 * DELETION_PAD * sx <= b0 - a0 && uncut(at, at + w)) {
        ctx.fillStyle = MARK_WORDS;
        ctx.fillText(text, at, Math.round(top + tall / 2));
        wrote(at, at + w, Math.round(top + tall / 2), Math.round(INSERTED_LABEL_FONT * sy));
        sizedInGap.add(index);
      }
    }
  }

  /* Each white's size, where it fits in the white: a deletion inside the
     band in the middle of it, one running out of the band at the end that
     is here, with an arrow the way it goes. */
  if (raster.whites.length) {
    ctx.font = `${Math.round(DELETION_FONT * sy)}px ${SANS_STACK}`;
    ctx.fillStyle = DELETION_WORDS;
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    const pad = DELETION_PAD * sx;
    const thick = Math.max(1, Math.round(GAP_LINE_WIDTH * sy));
    const lineY = Math.round(top + tall / 2 - thick / 2);
    for (const white of raster.whites) {
      const [whole0, whole1] = clip(white.left * sx, white.right * sx);
      let [from, to] = [whole0, whole1];
      const textWidth = ctx.measureText(white.text).width;
      /* Where its size is written, or null where it does not fit. */
      let said: [number, number] | null = null;
      if (textWidth + pad * 2 <= to - from) {
        /* A white carries its size in what of it is in view, not in the
           whole of it, where it could be off screen: a white across the band
           in the middle of that, one running out of the band from where its
           junction is or, off screen, from the edge of the view. */
        if (view) {
          const a = Math.max(from, view[0] * sx);
          const b = Math.min(to, view[1] * sx);
          if (b - a >= textWidth + pad * 2) [from, to] = [a, b];
        }
        const x =
          white.open === null || white.open === "span"
            ? (from + to - textWidth) / 2
            : white.open === "right"
              ? from + pad
              : to - pad - textWidth;
        const at = Math.round(x);
        if (uncut(at, at + textWidth)) {
          ctx.fillText(white.text, at, Math.round(top + tall / 2));
          wrote(at, at + textWidth, Math.round(top + tall / 2), Math.round(DELETION_FONT * sy));
          said = [at - pad, at + textWidth + pad];
        }
      }
      /* With the gaps shown, the thin line that stands for no bases runs
         across a deletion as it does across a gap, dashed the same and
         broken for its size. */
      if (!raster.gapped) continue;
      const a = Math.round(whole0);
      const b = Math.round(whole1);
      const start = Math.round(white.left * sx);
      ctx.fillStyle = GAP_LINE_INK;
      if (!said) {
        if (b > a) fillDashed(ctx, a, b, lineY, thick, dash, start);
      } else {
        const p = Math.round(said[0]);
        const q = Math.round(said[1]);
        if (p > a) fillDashed(ctx, a, p, lineY, thick, dash, start);
        if (b > q) fillDashed(ctx, q, b, lineY, thick, dash, start);
      }
      ctx.fillStyle = DELETION_WORDS;
    }
  }

  /* The marks. At a pixel a base or more a small triangle each, over the
     bar with its tip on the bar's top line, in its colour (TONE_INK); a
     plain insertion's size centred above it. A marker never crosses a
     site's line (siteLines.ts markCutter; the user, 2026-12-06: "only
     draw half of a marker if drawing the full marker overlaps into a
     multi or nested region? same for the other way"): it is cut at the
     line, and where too little would be left a tick is drawn at its place
     ("we just draw a tick |"). Every mark is drawn, though two overlap a
     little; a number is left out only where it would run into one already
     written by more than a little (the larger insertions' are written
     first) or be cut by the view's edge. Zoomed out: a larger triangle in
     the band, its label beside it ("change zoomed out back to default"). */
  if (raster.marks.length) {
    ctx.textBaseline = "alphabetic";
    ctx.textAlign = "left";
    /* Zoomed out too (the user, 2026-12-07: "why isnt the number on top of
       the marker in zoomed out? and the font weight different
       sometimes"): the same small triangle, its size above it, one font.
       Until then a larger triangle with its label beside it, and a
       site's label in a bolder font. */
    const bullets = raster.marks;
    if (bullets.length) {
      const half = MARK_SMALL_HALF * sx;
      const high = Math.round(MARK_SMALL_TALL * sy);
      const tickWide = Math.max(1, Math.round(sx));
      const cutOf = markCutter(lines ?? []);
      for (const glyph of bullets) {
        const x = glyph.x * sx;
        if (x < -half || x > pw + half) continue;
        ctx.fillStyle = TONE_INK[glyph.tone];
        /* Zoomed out a mark does not say which site or stretch it is in:
           drawn whole. */
        const room = glyph.triangle ? { tick: false, at: glyph.x, from: glyph.x - MARK_SMALL_HALF, to: glyph.x + MARK_SMALL_HALF } : cutOf(glyph.x, MARK_SMALL_HALF, glyph.site ?? glyph.copies);
        if (room.tick) {
          const tickX = Math.round(room.at * sx - tickWide / 2);
          ctx.fillRect(tickX, top - high, tickWide, high);
          /* A site's line leaves the tick clear, as it does a marker. */
          words.push({ left: tickX / sx, right: (tickX + tickWide) / sx, top: (top - high) / sy, bottom: top / sy, pad: 0 });
          continue;
        }
        const whole = room.from <= glyph.x - MARK_SMALL_HALF + SAME_PX && room.to >= glyph.x + MARK_SMALL_HALF - SAME_PX;
        /* What of it is drawn, across: whole, or the part in the stretch. */
        let drawnFrom = x - half;
        let drawnTo = x + half;
        if (!whole) {
          /* Whole screen pixels inside the stretch, so the line's own
             pixel stays the line's. */
          const from = Math.ceil(room.from * sx - SAME_PX);
          const to = Math.floor(room.to * sx + SAME_PX);
          ctx.save();
          ctx.beginPath();
          ctx.rect(from, top - high - 1, to - from, high + 2);
          ctx.clip();
          drawnFrom = Math.max(drawnFrom, from);
          drawnTo = Math.min(drawnTo, to);
        }
        ctx.beginPath();
        ctx.moveTo(x - half, top - high);
        ctx.lineTo(x + half, top - high);
        ctx.lineTo(x, top);
        ctx.closePath();
        ctx.fill();
        if (!whole) ctx.restore();
        /* A site's line (nested, multiallelic, a copies stretch) passes
           under the marker: it is left clear where the marker is drawn,
           with no room round it, so it meets the marker's edges (the user,
           2026-12-09: "make the nest/multi/dupe lines under the markers";
           drawn over it until then). A line that cuts the marker lies
           outside what is drawn, and is not broken. */
        if (drawnTo > drawnFrom) words.push({ left: drawnFrom / sx, right: drawnTo / sx, top: (top - high) / sy, bottom: top / sy, pad: 0 });
      }
      /* The sizes, above their marks. No size where the glyph is one
         insertion whose block in the gap carries it. A size is its "+",
         smaller than its number and close to it, then the number: the two
         together centred over the mark, the "+" on the number's middle. */
      ctx.fillStyle = MARK_WORDS;
      const numberPx = Math.round(MARK_SMALL_FONT * sy);
      const numberFont = `${numberPx}px ${SANS_STACK}`;
      const plusFont = `${Math.max(1, Math.round(MARK_SMALL_FONT * PLUS_OF_FONT * sy))}px ${SANS_STACK}`;
      ctx.textAlign = "left";
      ctx.font = plusFont;
      const plus = ctx.measureText("+");
      const plusLeft = plus.actualBoundingBoxLeft;
      const plusInk = plus.actualBoundingBoxLeft + plus.actualBoundingBoxRight;
      const plusMiddle = (plus.actualBoundingBoxAscent - plus.actualBoundingBoxDescent) / 2;
      ctx.font = numberFont;
      const digitsMiddle = ctx.measureText("0123456789").actualBoundingBoxAscent / 2;
      const baseline = Math.round(top - high - 1 * sy);
      /* The "+" sits with its middle on the digits' middle. */
      const plusBaseline = Math.round(baseline - digitsMiddle + plusMiddle);
      const gap = PLUS_GAP_PX * sx;
      const written: Array<[number, number]> = [];
      const sized = bullets.filter((glyph) => glyph.label && !(glyph.parts.length === 1 && sizedInGap.has(glyph.parts[0]))).sort((a, b) => b.largest - a.largest || a.x - b.x);
      /* On a line of pieces the slot shows only its piece's stretch of the
         canvas (LinearView.tsx), and a number over a mark at the piece's
         edge was cut there (the user, 2026-12-09: "the insertion number
         above the marker gets cut if theres copies"). A mark's number in
         the piece is moved in until it is whole, and left out where the
         piece is narrower than it; a mark outside the piece is another
         pass's to show. */
      const kept = piece ? [piece[0] * sx, piece[1] * sx] : null;
      for (const glyph of sized) {
        const x = Math.round(glyph.x * sx);
        const number = glyph.label.startsWith("+") ? glyph.label.slice(1) : glyph.label;
        const signed = MARK_PLUS && glyph.label.startsWith("+");
        if (Number(number.replace(/,/g, "")) < MARK_NUMBER_FROM_BP) continue;
        ctx.font = numberFont;
        const digits = ctx.measureText(number);
        const numberInk = digits.actualBoundingBoxLeft + digits.actualBoundingBoxRight;
        const wide = (signed ? plusInk + gap : 0) + numberInk;
        /* Set on whole screen pixels, as the bar's letters are, so the
           figures come out as sharp as the screen draws them (the user,
           2026-12-09: "make the font, text, figures, draw, as high
           resolution as possible"). */
        let from = Math.round(x - wide / 2);
        /* The mark's own place, not rounded: a mark on the piece's edge is
           the piece's, and rounded it can fall a fraction past it. */
        const at = glyph.x * sx;
        if (kept && at >= kept[0] - SAME_PX && at <= kept[1] + SAME_PX) {
          if (wide > kept[1] - kept[0]) continue;
          if (from < kept[0]) from = Math.ceil(kept[0] - SAME_PX);
          else if (from + wide > kept[1]) from = Math.floor(kept[1] - wide + SAME_PX);
        }
        const to = from + wide;
        if (!uncut(from, to)) continue;
        if (written.some(([a, b]) => Math.min(to, b) - Math.max(from, a) > LABEL_OVERLAP_PX * sx)) continue;
        if (signed) {
          ctx.font = plusFont;
          ctx.fillText("+", Math.round(from + plusLeft), plusBaseline);
          ctx.font = numberFont;
        }
        ctx.fillText(number, Math.round(to - numberInk + digits.actualBoundingBoxLeft), baseline);
        wroteOn(from, to, baseline, numberPx);
        written.push([from, to]);
      }
      ctx.textAlign = "left";
    }
  }

  /* The bar's ends where the walk leaves the reference for good: a cap at
     the junction, a little proud of the bar, and "missing data" in the
     empty stretch past it where it fits. */
  if (raster.caps.length) {
    ctx.strokeStyle = END_INK;
    ctx.lineWidth = Math.max(1, Math.round(END_WIDTH * sx));
    ctx.font = `italic ${Math.round(DELETION_FONT * sy)}px ${SANS_STACK}`;
    ctx.fillStyle = DELETION_INK;
    ctx.textBaseline = "middle";
    const pad = DELETION_PAD * sx;
    const textWidth = ctx.measureText(END_TEXT).width;
    for (const cap of raster.caps) {
      const x = Math.round(cap.x * sx);
      if (x < -pad || x > pw + pad) continue;
      ctx.beginPath();
      ctx.moveTo(x, top - Math.round(2 * sy));
      ctx.lineTo(x, top + tall);
      ctx.stroke();
      const room = (cap.side === "right" ? cap.right - cap.x : cap.x - cap.left) * sx;
      if (textWidth + 2 * pad > room) continue;
      const from = cap.side === "right" ? x + pad : x - pad - textWidth;
      if (!uncut(from, from + textWidth)) continue;
      ctx.textAlign = cap.side === "right" ? "left" : "right";
      ctx.fillText(END_TEXT, cap.side === "right" ? x + pad : x - pad, Math.round(top + tall / 2));
      wrote(from, from + textWidth, Math.round(top + tall / 2), Math.round(DELETION_FONT * sy));
    }
  }
  return words;
}

/**
 * A bar zoomed out, below a pixel a base, from what barTiers.ts says it
 * draws of its bins. In order: the haplotype's colour; the grey stripes;
 * the whites; the big deletion-insertions' hatching; the ticks and the big
 * variants' chips, on top of the whites and the hatching; the arrows.
 * Then, as at every zoom, the whites' sizes, the marks kept and the caps
 * (paintOver). Each is one pass over the parts or over the tiers.
 */
function paintBins(ctx: CanvasRenderingContext2D, raster: BarRaster, tiers: BarTiers, color: string, box: BarBox, show?: VariantShow) {
  const { pw, sx, sy, top, tall } = box;
  const clip = (a: number, b: number): [number, number] => [Math.max(0, a), Math.min(pw, b)];
  /* The ticks, the big variants' chips and the stripes take the bar's full
     height, as a written variant does (the user, 2026-12-21: "make the
     zoomed out ticks full height too"; the stripes since 2026-12-23: "you
     didn't apply the new variant shade style taking the whole height to
     zoomed out view"); the middle half until then. */

  /* The haplotype's colour over its parts, joined across a gap narrower
     than a screen pixel, or than the 0.5 px a white needs to be drawn
     where that is wider (a screen of 3 pixels to the CSS pixel). So a
     white too small to see does not cut the bar, and one under a screen
     pixel is blended in below. */
  const filled: Array<[number, number]> = [];
  ctx.fillStyle = color;
  eachRun(
    raster.parts,
    roomy,
    sx,
    pw,
    (from, to) => {
      filled.push([from, to]);
      ctx.fillRect(from, top, to - from, tall);
    },
    Math.max(1, GAP_MIN_PX * sx),
  );

  /* A stretch read on the other strand has no darker shade zoomed out
     (the user, 2026-12-07: "you don't need to shade reverse zoomed out"):
     its arrows and its outline, drawn below, say it. Zoomed in the block
     keeps its shade. */

  /* No band for a site or a copies stretch (tried on 2026-12-07 and taken
     out the same night: "dupe in zoomedout dont need shade", "multi and
     nested should go back to looking like nested and no shade"): their
     lines down the rows say where they are (siteLines.ts). */

  /* The stripes, the bar's full height and only where the bar is filled:
     one rect per run of bins of one class, its edges rounded once from the
     axis every bar shares, so they line up from lane to lane. */
  const stripes = tiers.stripes;
  /* A stripe's colour: the commoner of its bin's substitutions and delins
     (the user, 2026-12-07: "instead every variant being black or shades of
     it ... shade the variants the colors that we give each of them").
     Every stripe has one since 2026-12-23 (barTiers.ts: a bin of deletions
     only has no stripe); the cell's grey only with STRIPES_BY_KIND off. */
  const stripeInk = (stripe: BarTiers["stripes"][number]) => (STRIPES_BY_KIND ? tickInk(stripe.kind) : STRIPE_INKS[stripe.cls - 1]);
  let f = 0;
  for (let i = 0; i < stripes.length; ) {
    const ink = stripeInk(stripes[i]);
    let j = i + 1;
    while (j < stripes.length && stripeInk(stripes[j]) === ink && stripes[j].left === stripes[j - 1].right) j++;
    const [a, b] = clip(Math.round(stripes[i].left * sx), Math.round(stripes[j - 1].right * sx));
    i = j;
    if (!ink || b <= a) continue;
    ctx.fillStyle = ink;
    while (f < filled.length && filled[f][1] <= a) f++;
    for (let k = f; k < filled.length && filled[k][0] < b; k++) {
      const from = Math.max(a, filled[k][0]);
      const to = Math.min(b, filled[k][1]);
      if (to > from) ctx.fillRect(from, top, to - from, tall);
    }
  }

  /* White where the haplotype skips reference, at its true width and at
     least a screen pixel, so every deletion shows (the user, 2026-12-08:
     "try to show deletion even when its too small show as much as you can
     relative to their size", then "why is deletion still hidden?": one
     under a screen pixel was taken toward white only by as much of it as it
     covered, and could not be seen). A screen pixel wide or more, it is
     cleared from its left edge to its right, each rounded once to the
     screen; narrower, the screen pixel at its middle. Cleared after the
     runs and the stripes, so a deletion inside an inverted span shows too. */
  for (const white of tiers.whites) {
    const wide = (white.right - white.left) * sx;
    const a = wide < 1 ? Math.floor(((white.left + white.right) / 2) * sx) : Math.round(white.left * sx);
    const [from, to] = clip(a, wide < 1 ? a + 1 : Math.round(white.right * sx));
    if (to > from) ctx.clearRect(from, top, to - from, tall);
  }

  /* The big deletion-insertions' replaced bases: hatched at any width, as
     at mid zoom, so one narrower than the pitch shows a stripe or two of
     it. Nothing else is hatched. */
  const hatched = new Set<number>();
  for (const big of tiers.big) {
    if (!big.fill) continue;
    for (const index of big.parts) if (raster.parts[index]?.kind === "replaced") hatched.add(index);
  }
  if (hatched.size) {
    ctx.strokeStyle = HATCH_INK;
    ctx.lineWidth = HATCH_WIDTH * sx;
    eachRun(raster.parts, (part) => hatched.has(part.index), sx, pw, (from, to) =>
      hatch(ctx, from, to, top, tall, HATCH_PITCH * sx),
    );
  }

  /* A small variant's tick: its kind's colour (tickInk) over its own bases
     at their true width, at least a screen pixel (the user, 2026-12-08:
     "try to show their true pixel width for subs when zoomed out you keep
     them as always one bp"; a CSS pixel until then), the bar's full
     height, as mid zoom draws a mismatch. A big
     MNV's or deletion-insertion's mismatched bases keep their chips, each
     at least as wide. On top of the whites, so a small variant beside a
     gap stays seen, and of the hatching, as mid zoom paints its chips
     over it. An insertion has no tick and no line in the bar: it is its
     marker above the bar (barTiers.ts; a line of the bar's height for
     some hours of 2026-12-07, then the user: "they should just get
     markers"). */
  const tickWide = Math.max(1, Math.round(sx));
  for (const tick of tiers.ticks) {
    ctx.fillStyle = tickInk(tick.kind);
    const x = Math.round(tick.x * sx);
    const [a, b] = clip(x, Math.max(x + 1, Math.round(tick.right * sx)));
    if (b > a) ctx.fillRect(a, top, b - a, tall);
  }
  for (const big of tiers.big) {
    if (big.kind !== "MNV" && big.kind !== "deletion-insertion") continue;
    for (const index of big.parts) {
      const part = raster.parts[index];
      if (part?.kind !== "mismatch" || (show && !chipShown(show, part.chip ?? "SNV"))) continue;
      ctx.fillStyle = CHIP_FILL[part.chip ?? "SNV"];
      const x = Math.round(part.left * sx);
      const [a, b] = clip(x, Math.max(x + tickWide, Math.round(part.right * sx)));
      if (b > a) ctx.fillRect(a, top, b - a, tall);
    }
  }

  /* Arrows pointing left over what is read on the other strand: along each
     run 5 px or wider, and one arrow at the middle of a narrower run. Dark
     only, as at a pixel a base or more. */
  const strand = (draw: () => void) => {
    ctx.strokeStyle = STRAND_INK;
    ctx.lineWidth = Math.max(1, Math.round(sx));
    draw();
  };
  for (const run of tiers.arrowRuns) strand(() => arrows(ctx, run.left * sx, run.right * sx, top, tall, sx));
  for (const glyph of tiers.arrowGlyphs) strand(() => arrow(ctx, glyph.x * sx, top, tall, sx));

  /* Each block's outline, over what is drawn inside it: where a tick
     crosses it, the outline's colour. Its foot above the track's border. */
  if (raster.runs.length) {
    const ring = blockRingWidth(sx);
    const seen = tall - Math.round(BAR_FOOT * sy);
    ctx.strokeStyle = blockRing(color);
    ctx.lineWidth = ring;
    for (const run of raster.runs) {
      if (!blockShown(show, run)) continue;
      const [a, b] = clip(Math.round(run.left * sx), Math.round(run.right * sx));
      if (b - a > ring && seen > ring) ctx.strokeRect(a + ring / 2, top + ring / 2, b - a - ring, seen - ring);
    }
  }
}

/**
 * Calls `draw` once for each run of touching parts `keep` accepts, in
 * screen pixels and clipped to `[0, limit)`, every break between runs at
 * least a screen pixel wide: rounded to the screen, a break of a fraction
 * of a pixel closed, and a part of a fraction of one vanished. Parts less
 * than `joinBelow` screen pixels apart are one run; by default only parts
 * that touch.
 */
function eachRun(
  parts: RasterPart[],
  keep: (part: RasterPart) => boolean,
  sx: number,
  limit: number,
  draw: (from: number, to: number) => void,
  joinBelow = 0,
) {
  let start = Infinity;
  let end = -Infinity;
  let held: [number, number] | null = null;
  const flush = (nextFrom: number | null) => {
    if (!held) return;
    let [a, b] = held;
    if (nextFrom !== null && b >= nextFrom) b = nextFrom - 1;
    a = Math.max(0, a);
    b = Math.min(limit, b);
    if (b > a) draw(a, b);
    held = null;
  };
  const close = () => {
    if (!(end > start)) return;
    const a = Math.round(start * sx);
    flush(a);
    held = [a, Math.max(a + 1, Math.round(end * sx))];
  };
  const kept = parts.filter((part) => keep(part) && part.right >= part.left).sort((a, b) => a.left - b.left);
  for (const part of kept) {
    if ((part.left <= end + 1e-6 || (part.left - end) * sx < joinBelow) && part.right >= start) {
      start = Math.min(start, part.left);
      end = Math.max(end, part.right);
      continue;
    }
    close();
    start = part.left;
    end = part.right;
  }
  close();
  flush(null);
}

/** Arrows pointing left across a span, `<`, started from a multiple of
    their spacing so a run broken by a gap stays in step. */
function arrows(ctx: CanvasRenderingContext2D, from: number, to: number, top: number, height: number, sx: number) {
  const width = ARROW_WIDTH * sx;
  if (to - from < width) return;
  const step = ARROW_SEPARATION * sx;
  let first = Math.ceil(from / step) * step;
  if (first + width > to) first = (from + to - width) / 2;
  const tall = Math.min(height - 2 * sx, ARROW_HEIGHT * sx);
  const middle = top + height / 2;
  ctx.beginPath();
  for (let tip = first; tip + width <= to; tip += step) {
    ctx.moveTo(tip + width, middle - tall / 2);
    ctx.lineTo(tip, middle);
    ctx.lineTo(tip + width, middle + tall / 2);
  }
  ctx.stroke();
}

/** One arrow pointing left, `<`, centred on `x`: what is read on the other
    strand where it is too narrow for arrows along it. */
function arrow(ctx: CanvasRenderingContext2D, x: number, top: number, height: number, sx: number) {
  const width = ARROW_WIDTH * sx;
  const tall = Math.min(height - 2 * sx, ARROW_HEIGHT * sx);
  const middle = top + height / 2;
  ctx.beginPath();
  ctx.moveTo(x + width / 2, middle - tall / 2);
  ctx.lineTo(x - width / 2, middle);
  ctx.lineTo(x + width / 2, middle + tall / 2);
  ctx.stroke();
}

/** Diagonals across a span, clipped to it, started from a multiple of the
    pitch so two runs either side of a gap stay in step. */
function hatch(ctx: CanvasRenderingContext2D, from: number, to: number, top: number, height: number, pitch: number) {
  ctx.save();
  ctx.beginPath();
  ctx.rect(from, top, to - from, height);
  ctx.clip();
  ctx.beginPath();
  const first = Math.floor((from - height) / pitch) * pitch;
  for (let x = first; x < to + height; x += pitch) {
    ctx.moveTo(x, top + height);
    ctx.lineTo(x + height, top);
  }
  ctx.stroke();
  ctx.restore();
}

export default memo(BarCanvas);
