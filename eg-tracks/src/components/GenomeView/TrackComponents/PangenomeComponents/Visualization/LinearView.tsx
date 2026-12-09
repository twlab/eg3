import { memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { Jump, LinearLane, LinearModel, LinearNode, OpenEnd, Row, RowBubble } from "./linearModel";
import type { LinearAxis } from "./linearAxis";
import { hitAt, rasteriseBar } from "./barRaster";
import type { BarRaster, EndCap, MarkGlyph, RasterKeep, RasterPart, WhiteRun } from "./barRaster";
import { binBpAt, modelBins } from "./bins";
import type { BinVariant, Bins, ModelBins, VariantKind } from "./bins";
import { barTiers, hiddenWhites, rowOf } from "./barTiers";
import type { BarTiers, TierAxis, TierWhite } from "./barTiers";
import BarCanvas, { MARK_BAND, MARK_SMALL_HALF, MARK_SMALL_TALL, MULTIALLELIC_INK, NESTED_INK } from "./BarCanvas";
import SiteLines, { setSiteHot } from "./SiteLinesLayer";
import { heldAt, onPress, pressId } from "./dragGuard";
import { sectionsOf, siteLinesOf } from "./siteLines";
import { allShown, kindShown, markShown, siteShown, useVariantShow } from "./variantShow";
import type { SiteLine, WordBox } from "./siteLines";
import { baseChecks } from "./baseChecks";
import { limitWords, readingOf, readingText, unitWords } from "./copyStretch";
import { kindCount, kindWord } from "./baseNames";
import type { BarTarget } from "./BarCanvas";
import { CardBody, HoverCard, cardFloor, cardKeptOpen, cardSequence } from "./Cards";
import type { CardContent, CardItem, CardZoom, HoverCardHandle } from "./Cards";
import KeptPanel from "./KeptPanel";
import { cardSize } from "./cardSize";
import { laneLayout, rowHeightOf, rowTop } from "./laneLayout";
import { PAIR_H } from "./pairRow";
import { visibleOwn } from "./legendRows";
import { OWN_SITE_BP } from "./rowAlign";
import { hiddenRows, passEnds } from "./rowsShown";
import type { PassEnd } from "./rowsShown";
import { AeroDefs, AeroOutline, placeOutline } from "./AeroOutline";
import { deletionSize } from "./pangenomeModel";
import type { NodeLetters } from "./letters";
import type { BrowserClass } from "./alignment";
import type { NestedMark } from "./nestedMarks";
import { siteReadingOf, versionSeqOf } from "./nestedMarks";
import type { SiteDrawingData, SiteRow } from "./siteDrawing";
import type { Step } from "./alignment";
import { stepSeq } from "./alignment";
import { chunkSpan, reverseAlignment, segAt, segSpan, spanInBlock } from "./reverseAlign";
import type { AlignSeg, ReverseAlignment } from "./reverseAlign";
import { REVERSE_ALIGN_CARD_WIDTH } from "./ReverseAlignCard";

/** No words to leave clear: one value, so the lines are not drawn again. */
const NO_WORDS: WordBox[] = [];
const NO_LINES: SiteLine[] = [];

/* ══════════════════════════════════════════════════════════════════════════
   The linear view: a row per walk of each haplotype, on the reference's
   own axis.

   A haplotype's lane holds one row per walk the fetch gave of it, each
   the reference's length and labelled with the walk's own coordinates
   (linearModel.ts, rowAlign.ts; PLAN-rows.md). A row is plain where the
   walk reads what the reference reads; what it has that the reference
   does not is a mark that takes no room; what it lacks is white; what
   differs over the same bases is letters; a stretch read on the other
   strand is one block, arrowed, whose card shows it flipped under the
   reference (ReverseAlignCard.tsx); where the walk leaves the reference and never comes
   back, the row stops at a cap and says missing data, and the card names
   the node the walk went into, in red. A haplotype with the band three
   times has three rows: that is how a duplication shows. The reference
   has no row here: it is what every row is drawn against, and the graph's
   own track row draws it as the ref bar (RefBar.tsx; VisualizationContainer).

   A hover shows a card and a click keeps it. Zoomed in and at mid zoom -
   while a base has a pixel - the rows are drawn part by part, lettered
   where a letter fits, and the card is of the part under the pointer.
   Zoomed out past a pixel a base, each row is added up into bins (bins.ts)
   and drawn from what barTiers.ts says it draws of them: white gaps at
   their true width, ticks, grey stripes, big variants as themselves,
   arrows. There a hover or a click reads the bin round the pointer, the
   smallest grid bin at least HOVER_BIN_PX wide: its card adds up what the
   row does there, lists its variants, and can zoom in on it. A variant
   drawn as itself keeps its own card, as at mid zoom, and so does a block.
   ══════════════════════════════════════════════════════════════════════════ */

/* Below a pixel a base the view is zoomed out: each row is added up into
   bins, and drawn and read by them. At a pixel a base or more a base is
   drawn as itself, lettered or not: that is what mid zoom is. */
const ZOOMED_OUT_BELOW_PX_PER_BASE = 1;
/** Zoomed out, a hover or a click reads the bin round the pointer: the
    smallest grid bin at least this many pixels wide (bins.ts's binBpAt),
    so it is easy to hit, and the same stretch of the reference from any
    band. */
const HOVER_BIN_PX = 16;
/** How many variants each of a bin card's lists shows, the largest first. */

/** How tall the drawing comes out: each haplotype's rows. */
export function linearHeight(model: LinearModel): number {
  return laneLayout(model).height;
}

/** The haplotype a model drawn as one track row holds. */
const laneOf = (model: LinearModel) => model.lanes.find((lane) => !lane.isReference);

/** How many deletions in view this band's haplotype leaves undrawn,
    narrower than half a CSS pixel at this zoom: barTiers.ts's hidden
    whites over its rows. Measured in CSS pixels, as the rows are, so it
    is the same on any screen. Its track legend says so ("23 deletions too
    small to see"). None at a pixel a base or more, where the rows are not
    binned. */
export function hiddenDeletions(model: LinearModel, axis: TierAxis): number {
  if (axis.scale >= ZOOMED_OUT_BELOW_PX_PER_BASE) return 0;
  const lane = laneOf(model);
  if (!lane) return 0;
  /* The bins' grid ends where the band does (bins.ts). */
  return lane.rows.reduce((n, row) => n + hiddenWhites(model, rowOf(row), axis), 0);
}

/** What a kept card is about, outlined in the drawing. */
type CardTarget =
  /* `span`: in a stretch read on the other strand, the reference bases the
     card is about (blockSpan: a piece, or zoomed out a chunk). */
  | { kind: "base"; row: string; part: number; span?: [number, number] }
  | { kind: "mark"; row: string; glyph: number }
  | { kind: "white"; row: string; white: number }
  | { kind: "end"; row: string; cap: number }
  | { kind: "bin"; row: string; from: number; to: number };

interface KeptCard extends CardContent {
  x: number;
  y: number;
  target: CardTarget;
}

/** One row of the drawing: one walk of a haplotype. */
interface BarRow {
  key: string;
  lane: LinearLane;
  row: Row;
  top: number;
  height: number;
  /** Zoomed out: the row's bins and what it draws of them. */
  bins: Bins | null;
  tiers: BarTiers | null;
  raster: BarRaster;
  /** A piece of a haplotype's one line (rowsShown.ts): the band's pixels
      this pass is drawn over, [left, right); the rest of its canvas is cut
      away, so the pointer reaches it only there. */
  clip?: [number, number];
}

/** Two pieces of a line closer than this, in pixels, meet: they share the
    pixels between them halfway. A piece is drawn half of this past its
    stretch, so what its pass draws at the piece's edge (a cap, a mark) still
    shows. Nothing is drawn where two pieces of different passes meet: until
    2026-12-05 two slanted grey strokes stood there, a break, with a pixel
    and a half cut from each piece (the user: "what are the slanted grey
    lines suppose to show? remove it"). Where a pass ends because its path
    goes on as a further pass, its small blue mark says so (passEnds). */
const PIECE_NEAR_PX = 8;
/** Where a fragment of a haplotype's line starts or ends inside the band
    (rowsShown.ts: the line's pieces, "fragments" in its header): a blue
    circle at a start, a red cross at an end, each with its ticker down the
    row (the user, 2026-12-08), each two thirds of a marker's size since
    2026-12-09 (a marker's until then). Until 2026-12-08 only a pass's end
    had a mark, a small blue triangle with a line (rowsShown.ts passEnds). */
interface FragMark {
  key: string;
  lane: LinearLane;
  kind: "start" | "end";
  /** Its reference base: a start's first, an end's past its last. */
  at: number;
  /** Its place on the band, and its glyph's offset from it: where an end
      and a start meet, the cross is left of the place and the circle right
      of it. */
  x: number;
  dx: number;
  top: number;
  /** The pass whose fragment it is, and the fragment's reference. */
  pass: number;
  from: number;
  to: number;
  /** An end where the pass's path goes on as a further pass (passEnds). */
  passEnd?: PassEnd;
}
/** A fragment mark's box, room for its glyph either side of its place. */
const FRAG_PX = 14;
/** The rule at a lane's foot, the line between one haplotype and the next
    (.pgv-row-rule's stroke), in CSS pixels. */
const ROW_RULE_PX = 1;
/** Its glyph's size: 4 px, two thirds of a site marker's 6 (BarCanvas.tsx),
    since 2026-12-09 (the user: "Make the x and o smaller"); a marker's
    until then. */
const FRAG_GLYPH = 4;

interface LinearViewProps {
  model: LinearModel;
  axis: LinearAxis;
  /** Lane key to keep lit; every other lane is dimmed. */
  highlight: string | null;
  /** Moves the view to [start, end) of the reference's contig: what a bin
      card's "Zoom in here" does. Without it the card has no such button. */
  onZoomTo?: (start: number, end: number, contig?: string) => void;
  /** The room the lane's legend leaves under its rows (laneFoot.ts): its
      last row is that much taller, its bars to the track's foot. */
  foot?: number;
}

const plural = (n: number, word: string) => `${n.toLocaleString()} ${word}${n === 1 ? "" : "s"}`;
const refCoord = (text: string) => <span className="pgv-coord-ref">{text}</span>;
const altCoord = (text: string) => <span className="pgv-coord-alt">{text}</span>;
const coordLabel = (text: string) => <span className="pgv-coord-label">{text}</span>;
const VARIANT_CLASS: Record<string, string> = {
  substitution: "pgv-var-sub",
  "mismatch+gap": "pgv-var-sub",
  replacement: "pgv-var-multi",
  insertion: "pgv-var-ins",
  deletion: "pgv-var-del",
  inversion: "pgv-var-inv",
  open: "",
  match: "",
};
/** A bubble's class as written, by HGVS's names (baseNames.ts; the user,
    2026-12-07): one base for one base a substitution; two or more for as
    many, and unlike lengths with bases on both sides, a delins. */
const className = (cls: BrowserClass, bases = 1) =>
  cls === "mismatch+gap" || cls === "replacement" || (cls === "substitution" && bases > 1) ? "delins" : cls;
/** A bin card's variants, by kind (bins.ts): the colour of each and the
    order they are counted in (inversions apart, as they are not counted).
    The kinds are written by HGVS's names (baseNames.ts kindWord): MNV and
    deletion-insertion are both "delins", counted together. */
const KIND_CLASS: Record<VariantKind, string> = {
  SNV: "pgv-var-sub",
  MNV: "pgv-var-sub",
  insertion: "pgv-var-ins",
  deletion: "pgv-var-del",
  "deletion-insertion": "pgv-var-multi",
  inversion: "pgv-var-inv",
};
const KIND_ORDER: VariantKind[] = ["SNV", "MNV", "insertion", "deletion", "deletion-insertion", "inversion"];
/** What a card says of an inversion found from bases (baseNames.ts): the
    rule's source, and that the graph has no stretch on the other strand
    here. */
/** The least width of the outline of a piece of a block, so a piece under
    a pixel can be seen. */
const BLOCK_PIECE_MIN_PX = 3;
const BY_BASES_LINE = "an inversion by its bases: they are the reference's bases read on the other strand (HGVS; Base checks). The walk reads its own nodes here";

/** The part under the pointer, in a bin card's words. */
const PART_WORDS: Partial<Record<RasterPart["kind"], string>> = {
  match: "bases as the reference has them",
  mismatch: "a changed base",
  replaced: "a delins' bases",
  inverted: "bases read on the other strand",
};

/** Which of a zoomed-out row's marks and whites the raster keeps: those
    barTiers.ts draws. */
function keepOf(tiers: BarTiers): RasterKeep {
  const marks = new Set(tiers.keptMarks);
  const partWhites = new Set<number>();
  const outWhites = new Set<number>();
  for (const white of tiers.whites) {
    if (!white.drawn) continue;
    if (white.part !== null) partWhites.add(white.part);
    if (white.out !== null) outWhites.add(white.out);
  }
  return {
    keepMark: (index) => marks.has(index),
    keepWhite: (part, out) => (part !== null ? partWhites.has(part) : out !== null ? outWhites.has(out) : false),
  };
}

function LinearView({ model, axis, highlight, onZoomTo, foot = 0 }: LinearViewProps) {
  const { px, width, scale } = axis;
  const contig = model.contig;
  const referenceName = model.reference.sample;
  const where = (bp: number) => `${contig}:${bp.toLocaleString()}`;
  const span = (from: number, to: number) =>
    to - from > 1 ? `${contig}:${from.toLocaleString()}–${to.toLocaleString()}` : where(from);
  /** A row's name: its walk's contig and own coordinates. */
  const rowName = (row: Row) => `${row.contig}:${row.ownFrom.toLocaleString()}–${row.ownTo.toLocaleString()}`;

  /* ── Cards ──────────────────────────────────────────────────────────── */
  const [card, setCard] = useState<KeptCard | null>(null);
  const [openItems, setOpenItems] = useState<Set<string>>(new Set());
  useEffect(() => setOpenItems(new Set()), [card]);
  /* A press anywhere but on the kept card closes it, unless it is pinned:
     KeptPanel.tsx. */
  const toggleItem = (key: string) =>
    setOpenItems((was) => {
      const next = new Set(was);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  const hoverCard = useRef<HoverCardHandle>(null);
  const hideHover = () => {
    hoverCard.current?.hide();
    setSiteHot(null);
  };
  /* The sites' and the copies stretches' lines down the rows
     (siteLines.ts), at every zoom: zoomed out a site is drawn as zoomed
     in, by its lines and no band (the user, 2026-12-07: "multi and nested
     should go back to looking like nested and no shade"). */
  /* The toolbar's "Show" switches (variantShow.ts): a site switched off
     has no lines; further down, a kind switched off has no tick, no part
     in a stripe, no marker and no chip. */
  const show = useVariantShow();
  const siteLines = useMemo(() => {
    const lines = siteLinesOf(sectionsOf((model.sites ?? []).filter((site) => siteShown(show, site.kind)), model.copies), axis.px, axis.pxEnd, axis.scale, axis.width);
    return lines.length ? lines : NO_LINES;
  }, [model.sites, model.copies, axis, show]);
  const hoverBoxRef = useRef<SVGGElement>(null);
  /* A press takes the hover card and its outline down: a pan may follow,
     and no move reaches the rows during one (dragGuard.ts). */
  useEffect(
    () =>
      onPress(() => {
        hoverCard.current?.hide();
        setSiteHot(null);
        placeOutline(hoverBoxRef.current, null, 0);
      }),
    [],
  );

  /* ── Rows ────────────────────────────────────────────────────────────── */
  const layout = useMemo(() => laneLayout(model), [model]);
  /* Zoomed out, every row of every lane in bins of the size this zoom
     gives, on the one grid all lanes share (bins.ts). */
  const binned = useMemo<ModelBins | null>(
    () => (scale < ZOOMED_OUT_BELOW_PX_PER_BASE ? modelBins(model, binBpAt(scale)) : null),
    [model, scale],
  );
  /* With the gaps shown, what the bars need of the axis (barRaster.ts). */
  const gapped = useMemo(() => (axis.gapsShown ? { pxEnd: axis.pxEnd, gaps: axis.gaps, scale: axis.scale } : undefined), [axis]);
  /* With the gaps shown a row is a pair: the reference's stretch and the
     ticks above its bar (pairRow.ts), so the bar starts lower in its row. */
  const paired = !!model.paired && axis.gapsShown;
  const barTop = MARK_BAND + (paired ? PAIR_H : 0);
  const { rows: laidRows, fragMarks } = useMemo(() => {
    const every = allShown(show);
    const seen = every ? undefined : (kind: Parameters<typeof kindShown>[1]) => kindShown(show, kind);
    const out: BarRow[] = [];
    const fragMarks: FragMark[] = [];
    /* A marker of a kind switched off is not there: not drawn, not pointed at. */
    const shownMarks = (raster: BarRaster): BarRaster => (every ? raster : { ...raster, marks: raster.marks.filter((glyph) => markShown(show, glyph)) });
    for (const slot of layout.rows) {
      const lane = model.lanes.find((candidate) => candidate.key === slot.key);
      if (!lane) continue;
      const laneBins = binned?.lanes.find((candidate) => candidate.key === lane.key);
      const drawn = lane.rows.map((row, n) => {
        const bins = laneBins?.rows.find((one) => one.index === row.index)?.bins ?? null;
        const tiers = binned && bins ? barTiers(binned, bins, rowOf(row), axis, seen) : null;
        const key = `${lane.key} row ${row.index}`;
        return {
          key,
          lane,
          row,
          top: slot.top + slot.slots.rowTops[n],
          height: rowHeightOf(paired),
          bins,
          tiers,
          raster: shownMarks(rasteriseBar(key, row, model.graph, px, width, axis.startBp, axis.endBp, tiers ? keepOf(tiers) : {}, gapped)),
        };
      });
      if (!drawn.some((bar) => bar.row.pieces)) {
        out.push(...drawn);
        continue;
      }
      /* The line's pieces (rowsShown.ts): each piece its pass's bar cut to
         its stretch and half of PIECE_NEAR_PX past it, so what a pass draws
         at its piece's edge (a cap, a mark) still shows, but nothing it draws
         where no pass covers the reference. Two pieces nearer than that
         share the pixels between them halfway, with nothing drawn between
         them. With the gaps shown the piece holding a place owns the gap
         before it (gapAxis.ts): a piece starts at the gap before its first
         place, and ends before the gap at its end unless no piece starts
         there; so two pieces meet at the gap's left edge, never inside it. */
      const pieces = drawn
        .flatMap((bar) => (bar.row.pieces ?? []).map(([from, to]) => ({ bar, from, to })))
        .sort((p, q) => p.from - q.from);
      const leftOf = (piece: { from: number }) => axis.pxEnd(piece.from);
      const rightOf = (piece: { to: number }) => (pieces.some((other) => other.from === piece.to) ? axis.pxEnd(piece.to) : px(piece.to));
      const edges = pieces.map((piece) => [Math.max(0, leftOf(piece) - PIECE_NEAR_PX / 2), Math.min(width, rightOf(piece) + PIECE_NEAR_PX / 2)] as [number, number]);
      for (let k = 0; k + 1 < pieces.length; k++) {
        const a = pieces[k];
        const b = pieces[k + 1];
        const xa = rightOf(a);
        const xb = leftOf(b);
        if (xb - xa >= PIECE_NEAR_PX) continue;
        const mid = (xa + xb) / 2;
        edges[k][1] = mid;
        edges[k + 1][0] = mid;
      }
      pieces.forEach((piece, k) => out.push({ ...piece.bar, key: `${piece.bar.key} piece ${k}`, clip: edges[k] }));
      /* Each fragment's start and end inside the band: a fragment cut by the
         band's edge goes on past it, and has no mark there. */
      const ends = passEnds(lane);
      const made: FragMark[] = [];
      pieces.forEach((piece, k) => {
        const pass = piece.bar.row.pass.n;
        const top = piece.bar.top;
        if (piece.from > axis.startBp) {
          const x = leftOf(piece);
          if (x >= 0 && x <= width) made.push({ key: `${lane.key} fragment ${k} start`, lane, kind: "start", at: piece.from, x, dx: 0, top, pass, from: piece.from, to: piece.to });
        }
        if (piece.to < axis.endBp) {
          const x = rightOf(piece);
          const passEnd = ends.find((one) => one.pass === pass && one.at === piece.to);
          if (x >= 0 && x <= width) made.push({ key: `${lane.key} fragment ${k} end`, lane, kind: "end", at: piece.to, x, dx: 0, top, pass, from: piece.from, to: piece.to, ...(passEnd ? { passEnd } : {}) });
        }
      });
      for (const one of made) {
        if (made.some((other) => other.kind !== one.kind && other.top === one.top && Math.abs(other.x - one.x) < FRAG_GLYPH + 1)) one.dx = one.kind === "end" ? -FRAG_GLYPH / 2 - 0.5 : FRAG_GLYPH / 2 + 0.5;
      }
      fragMarks.push(...made);
    }
    return { rows: out, fragMarks };
  }, [model, axis, px, width, layout, binned, gapped, paired, show]);
  /* The last lane's lowest row, as tall as the room its legend leaves
     under the rows (`foot`, laneFoot.ts; the user, 2026-12-08: "in pb
     increase the bar height till it reach the bottom"): its bars, a piece
     of it, a blank and a pass's end mark reach the track's foot. Painted
     again, not laid out again. */
  const footTop = useMemo(() => {
    const last = layout.rows[layout.rows.length - 1];
    return last && last.slots.rowTops.length ? last.top + Math.max(...last.slots.rowTops) : null;
  }, [layout]);
  const tallAt = (top: number) => rowHeightOf(paired) + (top === footTop ? foot : 0);
  const rows = useMemo(
    () => (foot > 0 && footTop !== null ? laidRows.map((bar) => (bar.top === footTop ? { ...bar, height: bar.height + foot } : bar)) : laidRows),
    [laidRows, foot, footTop],
  );

  /* The words each row wrote where a site's line would run through them
     (BarCanvas onWords): the lines' drawing leaves them clear, so a number
     is never struck through (the user, 2026-12-06: "make the number of
     insertion, etc appear above the nested and multi lines"). Kept by row;
     a row tells again only after a new paint. */
  const rowWords = useRef(new Map<string, WordBox[]>());
  const [wordsTold, setWordsTold] = useState(0);
  const onBarWords = useCallback((key: string, words: WordBox[]) => {
    const had = rowWords.current.get(key) ?? [];
    const same = had.length === words.length && had.every((word, i) => word.left === words[i].left && word.right === words[i].right && word.top === words[i].top && word.bottom === words[i].bottom);
    if (same) return;
    if (words.length) rowWords.current.set(key, words);
    else rowWords.current.delete(key);
    setWordsTold((told) => told + 1);
  }, []);
  const lineBreaks = useMemo(() => {
    const out: WordBox[] = [];
    for (const bar of rows) {
      for (const word of rowWords.current.get(bar.key) ?? []) {
        /* A piece shows only its own stretch of its canvas. */
        if (bar.clip && (word.right <= bar.clip[0] || word.left >= bar.clip[1])) continue;
        out.push({ ...word, top: word.top + bar.top, bottom: word.bottom + bar.top });
      }
    }
    return out.length ? out : NO_WORDS;
  }, [rows, wordsTold]);
  /* The stretches of the band no pass of a haplotype covers (rowsShown.ts
     rule 3): blank, as a deletion reads, with a card saying what the fetch
     knows of the place (2026-12-04). */
  const blanks = useMemo(() => {
    /* `words`: the blank covers the whole view, so the lane shows nothing on
       screen; it says so in a faint line in the middle of the view (2026-12-04:
       until then only a lane with no piece in the whole band had words, and
       those stood at the band's left, off screen; at the view's left until
       2026-12-06, where the haplotype's label on its bar now is). */
    const out: Array<{ key: string; lane: LinearLane; from: number; to: number; left: number; right: number; top: number; words: number | null }> = [];
    const first = Math.max(model.origin, axis.startBp);
    const last = Math.min(model.end, axis.endBp);
    for (const slot of layout.rows) {
      const lane = model.lanes.find((one) => one.key === slot.key);
      if (!lane || lane.isReference || slot.rows === 0) continue;
      const pieces = lane.rows.flatMap((row) => row.pieces ?? []).sort((p, q) => p[0] - q[0]);
      if (!pieces.length) continue;
      const gaps: Array<[number, number]> = [];
      let at = first;
      for (const [a, b] of pieces) {
        if (a > at) gaps.push([at, Math.min(a, last)]);
        at = Math.max(at, b);
      }
      if (at < last) gaps.push([at, last]);
      for (const [a, b] of gaps) {
        const left = Math.max(0, px(a) + (a > first ? PIECE_NEAR_PX / 2 : 0));
        /* The piece after owns the gap before its first place. */
        const right = Math.min(width, axis.pxEnd(b) - (b < last ? PIECE_NEAR_PX / 2 : 0));
        if (right - left < 2) continue;
        const words = left <= axis.viewFromPx + 1 && right >= axis.viewToPx - 1 ? Math.max(0, (axis.viewFromPx + axis.viewToPx) / 2 - left) : null;
        out.push({ key: `${lane.key} blank ${a}`, lane, from: a, to: b, left, right, top: slot.top + rowTop(0, paired), words });
      }
    }
    return out;
  }, [model, axis, px, width, layout]);
  const rowByKey = useMemo(() => new Map(rows.map((row) => [row.key, row])), [rows]);
  const height = layout.height + foot;
  /** Where the reference walk first reads a node, for the cards. */
  const refNodeAt = useMemo(() => {
    const at = new Map<string, number>();
    model.refSteps.forEach((step, k) => {
      if (!at.has(step.id)) at.set(step.id, model.origin + model.refOffset[k]);
    });
    return at;
  }, [model]);

  /* In development, each zoomed-out row's bins and tiers on the window by
     its key, with the axis they were made at, for the check harness to
     read what the page drew from (claude-memory/testing), as the model is
     (VisualizationContainer). */
  useEffect(() => {
    if (!import.meta.env.DEV || typeof window === "undefined") return;
    const w = window as unknown as { __pgvBins?: Record<string, unknown>; __pgvTiers?: Record<string, unknown> };
    const bins = (w.__pgvBins ??= {});
    const tiers = (w.__pgvTiers ??= {});
    const at = { scale: axis.scale, startBp: axis.startBp, endBp: axis.endBp, width: axis.width, viewFromPx: axis.viewFromPx, viewToPx: axis.viewToPx };
    for (const row of rows) {
      if (binned && row.bins && row.tiers) {
        const { binBp, first, count, origin, end, contig: chr } = binned;
        bins[row.key] = { ...at, binBp, first, count, origin, end, contig: chr, bins: row.bins };
        tiers[row.key] = { ...at, binBp, tiers: row.tiers };
      } else {
        delete bins[row.key];
        delete tiers[row.key];
      }
    }
  }, [rows, axis, binned]);

  /* ── Bins, zoomed out ───────────────────────────────────────────────── */
  /* A hover or a click reads the bin round the pointer: a grid bin of
     hoverBp bases, the smallest at least HOVER_BIN_PX wide, cut to the
     band. It holds whole drawn bins, both being powers of two on the one
     grid from base 0, and is the same stretch from any band. */
  const hoverBp = binned ? binBpAt(scale, HOVER_BIN_PX) : 0;
  /** Whether the row has bases in [from, to): a part holding its own bases
      there, or a mark at a place inside (its right edge is the next bin's). */
  const rowHasBasesIn = (row: Row, from: number, to: number): boolean =>
    row.parts.some((part) => !!part.own && (part.kind === "mark" || part.len <= 0 ? part.ref >= from && part.ref < to : part.ref < to && part.ref + part.len > from));
  /* A bin holding none of the row's bases - bases the walk never read, or
     the inside of a gap - is nothing to point at, as an empty stretch is at
     mid zoom; a bin with some bases and empty space beside them still
     reads, and its card names its nodes (2026-11-09, the user). */
  const binAt = (row: Row, at: number): { from: number; to: number } | null => {
    if (!binned || !(hoverBp > 0)) return null;
    /* In a gap the reference has no bases, so no bin is there. */
    if (axis.gapAt(at)) return null;
    const k = Math.floor(axis.bpAt(at) / hoverBp);
    const from = Math.max(binned.origin, k * hoverBp);
    const to = Math.min(binned.end, (k + 1) * hoverBp);
    return to > from && rowHasBasesIn(row, from, to) ? { from, to } : null;
  };
  /* A kept card closes when the grid changes: a new band, or a zoom. */
  useEffect(() => setCard(null), [binned]);
  /* "Zoom in here": the bin's middle, with as many bases round it as the
     view is pixels wide, so the view lands at a pixel a base, mid zoom. A
     whole number of bases just under the pixels, so it is never a hair
     under a pixel a base, which is still zoomed out. */
  const zoomTo = (from: number, to: number) => {
    if (!onZoomTo) return;
    const bases = Math.max(1, Math.floor(axis.viewToPx - axis.viewFromPx));
    const start = Math.round((from + to) / 2 - bases / 2);
    setCard(null);
    onZoomTo(start, start + bases, contig);
  };

  /* ── What the cards say ─────────────────────────────────────────────── */
  /** The reference's bases over a stretch of it, from the reference walk. */
  const referenceBases = (from: number, to: number) => {
    const steps = model.refSteps;
    let out = "";
    for (let k = 0; k < steps.length && out.length < to - from; k++) {
      const start = model.origin + model.refOffset[k];
      const end = model.origin + model.refOffset[k + 1];
      if (end <= from || start >= to) continue;
      const sequence = model.graph.seq.get(steps[k].id) ?? "";
      out += sequence.slice(Math.max(0, from - start), Math.min(sequence.length, to - start));
    }
    return out;
  };
  /** How common a node is in the whole pangenome, when the band knows. */
  const carriersLine = (id: string): string[] => {
    const count = model.carriers?.nodes[id];
    return model.carriers && count !== undefined
      ? [`in ${count.toLocaleString()} of ${model.carriers.total.toLocaleString()} haplotypes in the pangenome`]
      : [];
  };
  /** Where the reference reads a node, in words: on the band's walk, or
      elsewhere (`referenceAt`); nothing for a node of the haplotype's own. */
  const referenceReads = (id: string): string | null => {
    const here = refNodeAt.get(id);
    if (here !== undefined) return `the reference reads this node at ${where(here)}`;
    const elsewhere = model.referenceAt[id];
    return elsewhere !== undefined ? `the reference reads this node at ${where(elsewhere)}, outside the band` : null;
  };
  /** What a node links to on each side as drawn - left of it and right of
      it - among the fetched edges: each neighbour with the strand it is
      read on there, its length, and whether the reference walks it. A
      neighbour a walk went into and never came back from (`gone`) is in
      red. */
  const linkLines = (node: LinearNode, gone?: string): ReactNode[] => {
    const links = model.links.get(node.id);
    if (!links) return [];
    const left = node.reverse ? links.after : links.before;
    const right = node.reverse ? links.before : links.after;
    const show = (list: Array<{ id: string; reverse: boolean }>): ReactNode => {
      if (!list.length) return "none fetched";
      const named = list.slice(0, 8).map((n): ReactNode => {
        const reverse = node.reverse ? !n.reverse : n.reverse;
        const len = model.lengths.get(n.id);
        const onRef = model.nodes.get(n.id)?.onReference;
        /* A node the reference reads outside the band: where a deletion
           running out of it, or a jump, goes. */
        const elsewhere = onRef ? undefined : model.referenceAt[n.id];
        const count = model.carriers?.nodes[n.id];
        const notes = [
          ...(len !== undefined ? [`${len.toLocaleString()} bp`] : []),
          ...(onRef ? ["ref"] : elsewhere !== undefined ? [`ref at ${where(elsewhere)}`] : []),
          ...(count !== undefined ? [`${count.toLocaleString()} hap`] : []),
        ];
        const text = `${n.id}${reverse ? "−" : "+"}${notes.length ? ` (${notes.join(", ")})` : ""}`;
        return n.id === gone ? (
          <span key={n.id} className="pgv-open-end">
            {text}
          </span>
        ) : (
          text
        );
      });
      return (
        <>
          {named.map((item, k) => (
            <span key={k}>
              {k ? ", " : ""}
              {item}
            </span>
          ))}
          {list.length > 8 ? `, +${list.length - 8} more` : ""}
        </>
      );
    };
    return [<>before, to the left: {show(left)}</>, <>after, to the right: {show(right)}</>];
  };
  /** Where a walk leaves the reference and never comes back, in words, in
      red: the node it went into, how far it was followed, and why not
      further. Then the missing stretch, when the graph left it out. */
  const openEndLines = (lane: LinearLane, row: Row, end: OpenEnd): ReactNode[] => {
    const into = end.into ? `${end.into.id}${end.into.reverse ? "−" : "+"}` : "its own sequence";
    const followed = (end.bases + (end.stop?.stop === "cap" ? end.stop.bp : 0)).toLocaleString();
    const ownLow = Math.min(end.own.from, end.own.to);
    const why = !end.stop
      ? `not followed past the fetch (${followed} bp)`
      : end.stop.stop === "cap"
        ? `followed for ${followed} bp, the most the browser follows`
        : end.at === "start" && ownLow === 0
          ? `followed for ${followed} bp, to the start of its contig`
          : `followed for ${followed} bp, to where its path in this graph ${end.at === "start" ? "starts" : "ends"}`;
    const lines: ReactNode[] = [
      <span className="pgv-open-end">
        {lane.label} leaves {referenceName} here, into {into}, and never comes back:
      </span>,
      <span className="pgv-open-end">{why}. Missing data from here.</span>,
    ];
    if (end.stop?.stop === "end" && end.stop.more) {
      lines.push(`the graph build left out the stretch of ${lane.label} that joins this to its ${end.at === "start" ? "previous" : "next"} walk of ${row.contig}`);
    }
    return lines;
  };
  /** Where a row's walk turns back along the reference at one of its ends,
      in words. */
  const jumpLine = (jump: Jump, continues: boolean | "hidden" = false): string => {
    /* Since 2026-12-04 a pass also ends where its walk goes on past the band
       and comes back over reference it has passed (rowAlign.ts rule 3). */
    const there = !jump.before && jump.to > jump.ref ? "reference past this region, then comes back over reference this row has passed" : "reference this row already covers";
    return `${jump.before ? "the walk comes from" : "the walk goes on at"} ${where(jump.to)}${jump.reverse ? ", read on the other strand" : ""}: ${continues === "hidden" ? `${there}, so the rest of the walk is a further row, hidden now: the legend's control shows every row` : continues ? `${there}, so the rest of the walk is the next row` : "reference already drawn, so the rest of the walk is not"}`;
  };
  /** Whether the row's tail is a further row: the haplotype's next pass is
      the same walk going on after it turned back (the model's `continued`).
      "hidden" where the view does not draw that row now (rowsShown.ts): the
      lane drawn holds only some of the haplotype's rows, `whole` all. */
  const continuesBelow = (bar: BarRow): boolean | "hidden" => {
    const next = (bar.lane.whole ?? bar.lane).rows[bar.row.pass.n];
    if (!next || !next.continued) return false;
    return bar.lane.rows.some((row) => row.pass.n === next.pass.n) ? true : "hidden";
  };
  /** The row's line on a card: which pass of the haplotype it is
      (PLAN-rows.md 7). */
  const rowLine = (lane: LinearLane, row: Row): ReactNode => {
    const p = row.pass;
    const undrawn = lane.undrawn ? ` (${lane.undrawn.toLocaleString()} more ${lane.undrawn === 1 ? "pass" : "passes"} through the fetched nodes read none of the expanded region view's reference: not drawn)` : "";
    return (
      <>
        pass {p.n} of {p.of} of {lane.label} here: {altCoord(rowName(row))}
        {undrawn}
      </>
    );
  };
  /** What a part inside an inverted run says. For a flipped pass, what the
      fetch can tell about it (PLAN-rows.md 7; diagrams/strands.html): an
      inverted duplication when another pass of the haplotype reads an
      overlapping stretch on the reference's strand, else undecidable. */
  const flippedLines = (lane: LinearLane, row: Row): string[] => {
    if (!row.flipped) return ["inside an inverted run: read on the other strand"];
    /* Among all the haplotype's rows, drawn now or not. */
    const twin = (lane.whole ?? lane).rows.find(
      (other) => other.pass.n !== row.pass.n && !other.flipped && other.anchored && row.anchored && other.anchored[0] < row.anchored[1] && row.anchored[0] < other.anchored[1],
    );
    return [
      "a reverse pass: this whole pass reads the reference on the other strand",
      twin
        ? `an inverted duplication: pass ${twin.pass.n} of ${lane.label} reads this stretch on the reference's strand`
        : "an inversion wider than the expanded region view, or a contig assembled the other way: the fetch cannot tell which",
    ];
  };
  /** The step of a row at one of the haplotype's own coordinates. */
  const stepAtOwn = (row: Row, bp: number) => row.steps.find((step) => bp >= step.start && bp < step.end) ?? null;
  /** What a bubble is, as a card line: its class and both sides. */
  const bubbleLine = (bubble: RowBubble, row: Row): ReactNode => {
    const cls = bubble.cls;
    const kind = <span className={VARIANT_CLASS[cls] ?? ""}>{className(cls, bubble.aligned?.hapMiddle)}</span>;
    if (cls === "inversion") {
      const changes = (bubble.inside ?? []).filter((b) => row.bubbles[b].cls !== "match").length;
      return (
        <>
          {kind} · {refCoord(span(bubble.refAt, bubble.refAt + bubble.refLen))} · {bubble.refLen.toLocaleString()} bp{" "}
          {bubble.byBases ? "that are the reference's read on the other strand: found from bases (HGVS; Base checks)" : "read on the other strand"}
          {changes ? `, ${plural(changes, "change")} inside it` : ""}
        </>
      );
    }
    const a = bubble.aligned;
    if (!a) return kind;
    const refFrom = bubble.refAt + a.prefix;
    const refTo = refFrom + a.refMiddle;
    const reads = bubble.hapSeq.slice(a.prefix, bubble.hapSeq.length - a.suffix);
    const instead = bubble.refSeq.slice(a.prefix, bubble.refSeq.length - a.suffix);
    const what =
      cls === "match" ? (
        <>the same bases as the reference, through other nodes</>
      ) : cls === "insertion" ? (
        <>+{reads.length.toLocaleString()} bp {cardSequence(reads)} at {refCoord(where(refFrom))}</>
      ) : cls === "deletion" ? (
        <>−{instead.length.toLocaleString()} bp {cardSequence(instead)} at {refCoord(span(refFrom, refTo))}</>
      ) : cls === "substitution" ? (
        <>{cardSequence(instead)} → {cardSequence(reads)} at {refCoord(span(refFrom, refTo))}</>
      ) : cls === "mismatch+gap" ? (
        <>
          {reads.length.toLocaleString()} bp for {a.refMiddle.toLocaleString()} bp at {refCoord(span(refFrom, refTo))}:{" "}
          {a.paired.toLocaleString()} paired, then {Math.abs(reads.length - a.refMiddle).toLocaleString()} bp{" "}
          {reads.length > a.refMiddle ? "inserted" : "deleted"}
        </>
      ) : null;
    /* A replacement pairs nothing: it is drawn as its deletion and its
       insertion (alignment.ts placeClosed), and said so. */
    if (!what)
      return (
        <>
          <span className={VARIANT_CLASS.deletion}>deletion</span> · −{a.refMiddle.toLocaleString()} bp at {refCoord(span(refFrom, refTo))}, and{" "}
          <span className={VARIANT_CLASS.insertion}>insertion</span> · +{reads.length.toLocaleString()} bp {cardSequence(reads)} at the same site
        </>
      );
    return (
      <>
        {kind} · {what}
      </>
    );
  };
  const zoomOf = (zoom: NodeLetters | null | undefined, contigName: string): CardZoom | undefined => {
    if (!zoom) return undefined;
    const marked = Math.max(0, Math.min(zoom.at, zoom.letters.length - 1));
    const after = marked + Math.max(1, Math.min(zoom.span, zoom.letters.length - marked));
    return {
      before: zoom.letters.slice(0, marked).join(""),
      at: zoom.letters.slice(marked, after).join(""),
      after: zoom.letters.slice(after).join(""),
      where: (
        <>
          under the pointer: alt{" "}
          {altCoord(
            zoom.markTo > zoom.markFrom
              ? `${contigName}:${zoom.markFrom.toLocaleString()}–${(zoom.markTo + 1).toLocaleString()} · ${zoom.markTo - zoom.markFrom + 1} bp`
              : `${contigName}:${zoom.markFrom.toLocaleString()}`,
          )}
          {zoom.reverse ? " · on the reverse strand, counting down" : ""}
        </>
      ),
    };
  };

  /** Other lanes on screen whose rows delete across a reference base:
      what a base's card says of them (a site inside a deletion). */
  const lanesOnScreen = model.allLanes ?? model.lanes;
  const deletedByOthers = (refAt: number, lane: LinearLane): ReactNode[] =>
    lanesOnScreen.flatMap((other) =>
      other.isReference || other.key === lane.key
        ? []
        : other.rows.flatMap((row) =>
            row.parts
              .filter((part) => part.kind === "white" && !part.span && part.ref <= refAt && refAt < part.ref + part.len)
              .map((part) => `inside the ${part.len.toLocaleString()} bp ${other.label} deletes (${span(part.ref, part.ref + part.len)}): ${other.label} has no base here`),
          ),
    );
  /** Sites inside a deletion where the lanes on screen differ: a changed
      base on another lane's row, against the reference's base. */
  const sitesSkipped = (white: WhiteRun, lane: LinearLane): ReactNode[] => {
    if (white.open !== null) return [];
    const sites = new Map<number, string[]>();
    for (const other of lanesOnScreen) {
      if (other.isReference || other.key === lane.key) continue;
      for (const row of other.rows) {
        for (const part of row.parts) {
          if (part.kind !== "mismatch" || !part.seq) continue;
          for (let i = 0; i < part.len; i++) {
            const at = part.ref + i;
            if (at < white.refFrom || at >= white.refTo) continue;
            const list = sites.get(at) ?? [];
            list.push(`${part.seq[i]} on ${other.label}`);
            sites.set(at, list);
          }
        }
      }
    }
    if (!sites.size) return [];
    const shown = [...sites.entries()].sort((a, b) => a[0] - b[0]).slice(0, 3);
    const lines: ReactNode[] = shown.map(([at, who]) => {
      const same = lanesOnScreen
        .filter((other) => !other.isReference && other.key !== lane.key && other.rows.some((row) => row.parts.some((part) => part.kind === "match" && part.ref <= at && at < part.ref + part.len)))
        .map((other) => other.label);
      return `skips a site where the lanes on screen differ: ${where(at)}, ${who.join(", ")}${same.length ? `, ${referenceBases(at, at + 1)} on ${same.join(", ")} as on ${referenceName}` : ""}`;
    });
    if (sites.size > shown.length) lines.push(`and ${plural(sites.size - shown.length, "more such site")}`);
    return lines;
  };

  const describeBase = (bar: BarRow, part: RasterPart, offset: number, bp: number, zoom: NodeLetters | null): CardContent => {
    const { lane, row } = bar;
    const step = Number.isFinite(bp) ? stepAtOwn(row, bp) : null;
    const node = step ? model.nodes.get(step.node) ?? null : null;
    const refAt = part.ref + offset;
    const bubble = part.bubble !== null ? row.bubbles[part.bubble] : null;
    /* The node the row leaves the reference by, for good. */
    const openEnd = step ? row.openEnds.find((end) => end.from === step.node) : undefined;
    const lines: ReactNode[] = [
      <>
        {coordLabel(`Alt path (${lane.label})`)} {altCoord(Number.isFinite(bp) ? `${row.contig}:${bp.toLocaleString()}` : row.contig)}
        {part.own?.reverse ? " · read on the reverse strand: own coordinates count down left to right" : ""}
      </>,
      <>
        {coordLabel(`Reference (${referenceName})`)} {refCoord(where(refAt))}
      </>,
      ...(bubble ? [bubbleLine(bubble, row)] : []),
      ...(part.byBases ? [BY_BASES_LINE] : part.inverted || part.kind === "inverted" ? flippedLines(lane, row) : []),
      ...(step ? [<>node {step.node} · {(step.end - step.start).toLocaleString()} bp · reads {cardSequence(model.graph.seq.get(step.node) ?? "")}</>] : []),
      ...(step && part.kind !== "match" ? [referenceReads(step.node) ?? "a node of the haplotype's own: the reference does not read it"] : []),
      ...(step ? carriersLine(step.node) : []),
      ...(node ? linkLines(node, openEnd?.into?.id) : []),
      ...(openEnd ? openEndLines(lane, row, openEnd) : []),
      ...deletedByOthers(refAt, lane),
      rowLine(lane, row),
      ...row.jumps.map((jump) => jumpLine(jump)),
    ];
    return { title: `${lane.label}${node ? ` · node ${node.id}` : ""}`, zoom: zoomOf(zoom, row.contig), lines, groups: [] };
  };

  /** Rule D: what a card says of a site with more than one version among
      the haplotypes in the band (nestedMarks.ts): the versions, each with
      its count, then the straight readers
      and those anchoring other nodes, and where inside the site the
      versions differ. */
  /** Bases in plain words: "13 T" for a run of one letter, the letters when
      short, else the length; "nothing" for none; "? bp" when not sent. */
  /** The site card (PLAN-card.md, 2026-11-10; the user: "very wordy, too
      technical"): the site's reference stretch and this walk's own, the
      two anchors, and the readings drawn as rows (siteDrawing.tsx), this
      walk's row outlined and its nested part shaded. Nothing where no
      part is a nested site. */
  const versionsCard = (parts: RasterPart[], bar: BarRow): { lines: ReactNode[]; drawing?: SiteDrawingData } => {
    const { lane, row } = bar;
    /* The part that carries the site's reading: the bullet's own, or, for
       a bullet on a further variant of the row inside the site, the row's
       part that does. */
    const siteKey = parts.map((p) => p.nested?.site ?? p.inSite?.key).find(Boolean);
    const part = parts.find((p) => p.nested) ?? (siteKey ? bar.raster.parts.find((p) => p.nested?.site === siteKey) : undefined);
    const info = part?.nested ?? null;
    if (!part || !info) return { lines: [] };
    const [left, right] = info.site.split(">");
    const k0 = model.refSteps.findIndex((s) => s.id === left);
    const k1 = k0 < 0 ? -1 : model.refSteps.findIndex((s, k) => k > k0 && s.id === right);
    /* The site starts after its left anchor node; the mark sits at the first base that differs, which may lie further in. */
    const siteStart = refNodeAt.has(left) ? refNodeAt.get(left)! + (model.graph.seq.get(left)?.length ?? 0) : part.ref;
    const siteEnd = siteStart + info.refLen;
    /* This walk's own stretch between the two anchors: between the two
       anchor steps nearest the part, in whichever order the walk reads
       them (a flipped pass reads the right anchor first). */
    const at = part.own?.from ?? null;
    const near = (id: string) => {
      let best = -1;
      row.steps.forEach((s, i) => {
        if (s.node !== id) return;
        if (best < 0 || at === null || Math.abs(s.start - at) < Math.abs(row.steps[best].start - at)) best = i;
      });
      return best;
    };
    const iL = near(left);
    const iR = near(right);
    const own =
      iL >= 0 && iR >= 0 && iL !== iR
        ? iL < iR
          ? { from: row.steps[iL].end, to: row.steps[iR].start, reverse: false }
          : { from: row.steps[iR].end, to: row.steps[iL].start, reverse: true }
        : null;
    /* What the mark says (PLAN-site-marks.md, 2026-11-15): nested, multiallelic, or both, a dot
       in each one's colour. */
    const dot = (ink: string) => (
      <span style={{ display: "inline-block", width: 8, height: 8, borderRadius: "50%", background: ink, marginRight: 6 }} />
    );
    const pairAt = (q: { refAt: number; refLen: number }) => (q.refLen ? span(q.refAt, q.refAt + q.refLen) : `after ${where(q.refAt)}`);
    const firstNested = info.nestedPairs[0];
    /* Step 2's line: a sealed site inside this walk's allele and how the haplotypes read it. */
    const readingWords = (r: { seq: string | null; bases: number }) =>
      r.seq === null ? `${r.bases.toLocaleString()} bp` : !r.seq.length ? "nothing" : r.seq.length <= 12 ? r.seq : `${r.bases.toLocaleString()} bp`;
    const readingsText = (site: NestedMark["inner"][number]) =>
      `${site.readings.length} ways: ${site.readings.map((r) => `${readingWords(r)} in ${r.count.toLocaleString()}`).join(", ")}`;
    const kindLines: ReactNode[] = [
      ...(info.kind === "nested" && firstNested
        ? [
            <>
              {dot(NESTED_INK)}
              <b>Nested</b>:{" "}
              {info.nestedPairs.length === 1
                ? `this walk differs inside a smaller sealed site at ${pairAt(firstNested)}, within this one`
                : `this walk differs inside ${info.nestedPairs.length} smaller sealed sites within this one, the first at ${pairAt(firstNested)}`}
            </>,
          ]
        : []),
      ...(info.inner.length
        ? [
            <>
              {dot(NESTED_INK)}
              <b>Nested</b>:{" "}
              {info.inner.length === 1
                ? `this walk's allele holds a smaller sealed site, read ${readingsText(info.inner[0])}`
                : `this walk's allele holds ${info.inner.length} smaller sealed sites, the first read ${readingsText(info.inner[0])}`}
            </>,
          ]
        : []),
      ...(info.versions >= 2
        ? [
            <>
              {dot(MULTIALLELIC_INK)}
              <b>Multiallelic</b>: {info.versions.toLocaleString()} alleles here besides {referenceName}'s{info.sealed ? "" : " · not a sealed site"}
            </>,
          ]
        : []),
    ];
    const lines: ReactNode[] = [
      ...kindLines,
      <>
        {referenceName} {refCoord(info.refLen ? span(siteStart, siteEnd) : `after ${where(siteStart)}`)} ({info.refLen ? `${info.refLen.toLocaleString()} bp` : "insertion site, no reference base"}) ·{" "}
        {lane.label}{" "}
        {own ? (
          <>
            {altCoord(own.to > own.from ? `${row.contig}:${own.from.toLocaleString()}–${own.to.toLocaleString()}` : `${row.contig}: after ${own.from.toLocaleString()}`)} ({own.to > own.from ? `${(own.to - own.from).toLocaleString()} bp` : "nothing"}){own.reverse ? " · read on the reverse strand" : ""}
          </>
        ) : (
          "reaches only one of the two anchors here"
        )}
      </>,
      <>
        anchors {contig} · node {left} → node {right} · {info.refLen.toLocaleString()} bp between
      </>,
    ];
    if (k0 < 0 || k1 < 0) return { lines };
    /* A node's bases from the band, or from the worker's extra nodes for
       versions other haplotypes read (versionNodes); null where neither
       has them. */
    const versionSeq = versionSeqOf(model.graph.seq, model.carriers?.versionNodes);
    const seqOf = (s: Step): string | null => versionSeq(s) || null;
    /* The walks on screen that read each allele: what each reads between
       the two anchors, in its own steps (a flipped pass reads the right
       anchor first, on the other strand). */
    const handles = (steps: Step[]) => steps.map((s) => `${s.id}${s.reverse ? "-" : "+"}`).join(" ");
    const readBy = new Map<string, string[]>();
    for (const other of lanesOnScreen) {
      if (other.isReference) continue;
      const keys = new Set<string>();
      for (const r of other.rows) {
        const a = r.steps.findIndex((s) => s.node === left);
        const b = a < 0 ? -1 : r.steps.findIndex((s, i) => i > a && s.node === right);
        if (b > a && a >= 0) {
          keys.add(handles(r.steps.slice(a + 1, b).map((s) => ({ id: s.node, reverse: !!s.reverse }))));
          continue;
        }
        const c = r.steps.findIndex((s) => s.node === right);
        const d = c < 0 ? -1 : r.steps.findIndex((s, i) => i > c && s.node === left);
        if (d > c && c >= 0) keys.add(handles(r.steps.slice(c + 1, d).reverse().map((s) => ({ id: s.node, reverse: !s.reverse }))));
      }
      for (const key of keys) readBy.set(key, [...(readBy.get(key) ?? []), other.label]);
    }
    /* The walk under the pointer first on its own row. */
    /* A lane whose passes read different alleles keeps its name on each
       (it was taken off every row but this walk's). */
    const namesOf = (nodes: Step[], mine: boolean) => {
      const names = readBy.get(handles(nodes)) ?? [];
      return mine ? [lane.label, ...names.filter((name) => name !== lane.label)] : names;
    };
    const refNodes = model.refSteps.slice(k0 + 1, k1);
    /* Who reads each allele, in the whole graph: listed when its count is
       clicked (siteDrawing.tsx), where the band's tally has the names. */
    const reading = siteReadingOf(model.carriers, info.site);
    const readersBy = new Map<string, string[]>();
    for (const allele of reading?.alleles ?? []) if (allele.who) readersBy.set(handles(allele.nodes), allele.who);
    const readers = (list: string[] | undefined) => (list ? { readers: list } : {});
    const rows: SiteRow[] = [
      { key: "ref", nodes: refNodes, count: info.straight, mine: false, commonest: false, ref: true, names: namesOf(refNodes, false), ...readers(reading?.straightWho) },
      ...info.list.map((v, i) => ({ key: `v${i}`, nodes: v.nodes, count: v.count, mine: v.mine, commonest: v.commonest, ref: false, names: namesOf(v.nodes, v.mine), ...(v.untallied ? { untallied: true } : readers(readersBy.get(handles(v.nodes)))) })),
    ];
    const drawing: SiteDrawingData = {
      refNodes,
      anchors: [model.refSteps[k0], model.refSteps[k1]],
      rows,
      total: info.total,
      partial: info.merged?.partial ?? 0,
      seqOf,
      /* The room a card has for it (cardPlace.ts): wider, it scrolls. */
      maxWidth: Math.max(220, cardSize().width - 40),
      refName: referenceName,
      at: [where(siteStart), siteEnd.toLocaleString()],
      ...(own
        ? {
            own: {
              name: lane.label,
              where: `${own.to > own.from ? `${row.contig}:${own.from.toLocaleString()}–${own.to.toLocaleString()}` : `${row.contig}: after ${own.from.toLocaleString()}`}${own.reverse ? " · reverse strand" : ""}`,
            },
          }
        : {}),
      /* The smaller sealed sites inside: those the site's alleles hold
         (every allele's, not this walk's alone), and the sealed pairs
         inside a merged site. */
      nested: [
        ...info.innerSites,
        ...(info.merged?.inside ?? []).map((site) => {
          const [from, to] = site.key.split(">");
          return { from, to };
        }),
      ],
    };
    return { lines, drawing };
  };

  /** A copies stretch in a card's words (copyStretch.ts): what repeats and
      where, what this row reads there where that is exact (the user,
      2026-12-07: "otherwise don't try to count them"), and the limit the
      stretch was found by, with its source. */
  const copiesLines = (key: string, row: Row): string[] => {
    const stretch = model.copies?.find((one) => one.key === key);
    if (!stretch) return [];
    const reading = readingOf(stretch, row);
    return [
      `inside a copies stretch: ${referenceName} reads ${unitWords(stretch.unit)} ${stretch.copies.toLocaleString()} times here (${stretch.refLen.toLocaleString()} bp, ${span(stretch.refAt, stretch.refAt + stretch.refLen)})${stretch.cut ? "; it runs on past what is loaded" : ""}`,
      ...(reading ? [`this walk: ${readingText(reading, stretch, referenceName)}`] : []),
      limitWords(baseChecks().copies),
    ];
  };

  const describeMark = (bar: BarRow, glyph: MarkGlyph): CardContent => {
    const { lane, row, raster } = bar;
    const parts = glyph.parts.map((index) => raster.parts[index]);
    /* Changed bases or a deletion inside a copies stretch, at no site: the
       stretch is the card. */
    if (glyph.site === undefined && glyph.copies !== undefined && !parts.some((part) => part.kind === "mark")) {
      const stretch = model.copies?.find((one) => one.key === glyph.copies);
      return {
        title: `${lane.label} · copies stretch${stretch ? ` · ${span(stretch.refAt, stretch.refAt + stretch.refLen)}` : ""}`,
        fit: true,
        lines: [...copiesLines(glyph.copies, row), rowLine(lane, row)],
        groups: [],
      };
    }
    /* A site glyph on letters or on a deletion's white: the site's
       readings are the card. An insertion at a site goes on below: its
       card keeps one title line with its size, which its bullet does not
       say. */
    if (glyph.site !== undefined && parts.length === 1 && parts[0].kind !== "mark") {
      const part = parts[0];
      const versions = versionsCard(parts, bar);
      /* The site's card is its drawing alone (the user, 2026-12-06:
         "delete all the top wording, remove pass of"): the walks' names,
         the anchors and the site's places are in it. */
      if (versions.drawing) return { title: "", fit: true, lines: [], groups: [], drawing: versions.drawing, width };
      return {
        title: `${lane.label} · ${part.len.toLocaleString()} bp · ${where(part.ref)}`,
        lines: [`the letters on the bar are this walk's bases against ${referenceName}'s`, ...versions.lines, rowLine(lane, row)],
        groups: [],
      };
    }
    /* A glyph several marks share may hold sites that add no bases (an SNV
       or MNV with more than one allele among the haplotypes): they are
       sites, not insertions (the user, 2026-12-06, at MHC:4074313-4074764:
       "+0 & 1 more" on SNVs), listed apart and never counted as inserted
       bases. */
    const inserts = parts.filter((part) => part.kind === "mark");
    /* One line a site: several parts of the row may lie inside the same
       one, and the site's reading is on the row's part that carries it. */
    const carried = (part: RasterPart) => part.nested ?? (part.inSite ? raster.parts.find((p) => p.nested?.site === part.inSite!.key)?.nested : undefined);
    const seenSites = new Set<string>();
    const sites = parts.filter((part) => {
      if (part.kind === "mark") return false;
      /* A change in a copies stretch alone is at no site. */
      if (!part.nested && !part.inSite) return false;
      const key = part.nested?.site ?? part.inSite?.key ?? `part ${part.index}`;
      if (seenSites.has(key)) return false;
      seenSites.add(key);
      return true;
    });
    const siteItems: CardItem[] = sites.map((part) => {
      const info = carried(part);
      const refLen = info?.refLen ?? 0;
      const reads = !info ? "" : !info.seq.length ? "nothing" : info.seq.length <= 12 ? info.seq : `${info.seq.length.toLocaleString()} bp`;
      return {
        key: `site ${part.index}`,
        line: (
          <>
            {refLen ? `${refLen.toLocaleString()} bp of ${referenceName}` : "no reference base"} at {refCoord(where(part.ref))}
            {reads ? ` · this walk reads ${reads}` : ""}
            {info?.label ? ` (${info.label} bp)` : ""}
          </>
        ),
        details: info && info.versions >= 2 ? [`${info.versions.toLocaleString()} alleles here besides ${referenceName}'s`] : [],
      };
    });
    if (!inserts.length && sites.length) {
      return {
        title: `${lane.label} · ${plural(sites.length, "site")} with more than one allele, from ${where(sites[0].ref)}`,
        lines: [
          `close together, drawn as one mark; no bases are inserted here. The letters on the bar are this walk's bases against ${referenceName}'s. Zoom in to see each site's alleles`,
          rowLine(lane, row),
        ],
        groups: [{ head: `Sites (${sites.length})`, items: siteItems }],
      };
    }
    const items: CardItem[] = inserts.map((part) => {
      const bubble = part.bubble !== null ? row.bubbles[part.bubble] : null;
      const side = part.ref <= (row.anchored?.[0] ?? -Infinity) ? "left" : "right";
      /* At an end: the bases between the junction and the node the walk
         goes to or comes from there. */
      const why = part.jump
        ? `the haplotype's own bases between here and ${where(part.jump.to)}, where its walk ${part.jump.before ? "comes from" : "goes on"}`
        : !bubble
          ? side === "left"
            ? "the haplotype's own bases between where it leaves the reference before the band and here"
            : "the haplotype's own bases between here and where it comes back to the reference past the band"
          : bubble.cls === "insertion"
            ? "an insertion: bases the reference does not have here"
            : bubble.cls === "mismatch+gap"
              ? "the surplus after the paired bases"
              : bubble.cls === "replacement"
                ? `an insertion: at the same site ${(bubble.aligned?.refMiddle ?? bubble.refLen).toLocaleString()} bp of the reference are deleted (the white beside it)`
                : "inserted bases";
      /* Each node it holds, and where the reference reads it, if it does:
         a second pass over the reference shows here as its own bases. */
      const nodeLines = part.nodes.map((id): ReactNode => {
        const reads = referenceReads(id);
        return (
          <>
            node {id} · {(model.lengths.get(id) ?? 0).toLocaleString()} bp{reads ? ` · ${reads}` : ""}
          </>
        );
      });
      return {
        key: `${part.index}`,
        line: (
          <>
            +{part.len.toLocaleString()} bp {cardSequence(part.seq ?? "")} at {refCoord(where(part.ref))}
            {part.inverted ? " · inside an inverted run" : ""}
          </>
        ),
        details: [
          why,
          ...(part.own ? [<>alt {altCoord(`${row.contig}:${part.own.from.toLocaleString()}–${part.own.to.toLocaleString()}`)}{part.own.reverse ? " · on the reverse strand" : ""}</>] : []),
          ...nodeLines,
          ...(part.jump ? [jumpLine(part.jump, !part.jump.before && continuesBelow(bar))] : []),
          ...(bubble ? [bubbleLine(bubble, row)] : []),
          ...part.nodes.flatMap((id) => carriersLine(id)),
        ],
      };
    });
    /* Rule D: a mark at an insertion site with more than one version among
       the haplotypes counted (nestedMarks.ts). */
    const nested = versionsCard(parts, bar);
    /* Several insertions close together share the glyph: the title names
       the largest, where it goes in, as the glyph's label does, and how
       many more. */
    /* From the parts, not the glyph: the glyph sizes only its plain
       insertions (barRaster.ts), and an insertion at a multiallelic or
       nested site, whose bullet carries no number, says its size here. */
    const insertedBp = inserts.reduce((n, part) => n + part.len, 0);
    const largest = inserts.reduce((best, part) => (part.len > best.len ? part : best), inserts[0] ?? parts[0]);
    /* One insertion at a site that is drawn: its size, then the site's
       drawing, nothing between. */
    if (inserts.length === 1 && parts.length === 1 && nested.drawing) {
      /* The drawing alone, as every site's card is (the user, 2026-12-06,
         asked whether the words above it should go: "Yes"). Until then it
         had a title with the size and the insertion's lines. */
      return { title: "", fit: true, lines: [], groups: [], drawing: nested.drawing, width };
    }
    return {
      title:
        inserts.length > 1
          ? `${lane.label} · +${largest.len.toLocaleString()} bp inserted at ${where(largest.ref)}, and ${plural(inserts.length - 1, "more insertion")}`
          : `${lane.label} · +${insertedBp.toLocaleString()} bp inserted at ${where(largest.ref)}`,
      lines: [
        parts.some((part) => part.roomed)
          ? "bases the haplotype has here that the reference does not: drawn in the gap opened for them"
          : axis.gapsShown && parts.some((part) => part.len > axis.gapMost)
            ? `bases the haplotype has here that the reference does not: more than the view holds (${Math.round(axis.gapMost).toLocaleString()} bp), so no gap is opened for them; they are listed here`
            : "bases the haplotype has here that the reference does not: shown after the bases they follow, taking no room",
        ...(inserts.length > 1 ? [`${inserts.length} insertions close together, ${insertedBp.toLocaleString()} bp in all, drawn as one mark`] : []),
        /* The copies stretch the insertions are inside, each stretch once. */
        ...[...new Set(inserts.map((part) => part.inCopies).filter((key): key is string => key !== undefined))].flatMap((key) => copiesLines(key, row)),
        /* A site's words only where it could not be drawn. */
        ...(nested.drawing ? [] : nested.lines),
        rowLine(lane, row),
      ],
      groups: [
        { head: inserts.length > 1 ? `Insertions (${inserts.length})` : "Insertion", items },
        ...(siteItems.length ? [{ head: `Sites with more than one allele (${siteItems.length})`, items: siteItems }] : []),
      ],
      drawing: nested.drawing,
      width: nested.drawing ? width : undefined,
    };
  };

  /* ── Blocks: stretches read on the other strand ─────────────────────── */
  /** The reference's bases over a stretch of the band, from one string
      made once: a block's card asks for every part inside it. */
  const bandBases = useMemo(() => {
    let all: string | null = null;
    return (from: number, to: number) => {
      all ??= model.refSteps.map((step) => stepSeq(model.graph, step)).join("");
      return all.slice(Math.max(0, from - model.origin), Math.max(0, to - model.origin));
    };
  }, [model]);
  /** A run's columns (reverseAlign.ts), made once per run of the model. */
  const alignments = useMemo(() => new WeakMap<object, ReverseAlignment>(), [model]);
  const alignmentOf = (row: Row, index: number): ReverseAlignment | null => {
    const run = row.parts[index];
    if (!run || run.kind !== "inverted") return null;
    let known = alignments.get(run);
    if (!known) alignments.set(run, (known = reverseAlignment(row, run, bandBases)));
    return known;
  };
  /** What the segment under the pointer is, as a card line. */
  const segLine = (seg: AlignSeg, lane: LinearLane): ReactNode => {
    const at = seg.refLen > 1 ? span(seg.ref, seg.ref + seg.refLen) : where(seg.ref);
    const own = seg.own
      ? seg.own.to - seg.own.from > 1
        ? `${seg.own.to.toLocaleString()} down to ${seg.own.from.toLocaleString()}`
        : seg.own.from.toLocaleString()
      : null;
    const nodes = seg.nodes.length ? ` · node ${seg.nodes.join(", ")}` : "";
    const what =
      seg.kind === "match"
        ? `${(seg.c1 - seg.c0).toLocaleString()} bp the same on both`
        : seg.kind === "mismatch"
          ? `${seg.chip === "delins" ? "delins, the bases paired" : seg.hapSeq.length === 1 ? "substitution" : "delins"}: ${referenceName} ${seg.refSeq}, ${lane.label} ${seg.hapSeq}`
          : seg.kind === "white"
            ? `deletion of ${seg.refLen.toLocaleString()} bp`
            : seg.kind === "replaced"
              ? `delins: ${seg.refLen.toLocaleString()} bp of ${referenceName} replaced`
              : "reference this stretch was not placed on";
    return (
      <>
        under the pointer: {what}
        {nodes} · {refCoord(at)}
        {own ? <> · own {altCoord(own)}</> : null}
      </>
    );
  };
  /** A block's card: the stretch flipped under the reference, at the place
      the pointer is on. */
  const describeBlock = (bar: BarRow, part: RasterPart, bp: number): CardContent | null => {
    const { lane, row } = bar;
    const data = alignmentOf(row, part.index);
    if (!data) return null;
    const focus = segAt(data, bp);
    const seg = focus >= 0 ? data.segs[focus] : null;
    /* The pointer's base as a column of the card. */
    const column = seg ? seg.c0 + Math.min(seg.c1 - seg.c0 - 1, Math.max(0, bp - seg.ref)) : undefined;
    /* A stretch reaching the band's edge is cut there: the card shows what
       was fetched of it. */
    const cut = [data.ref[0] <= model.origin ? "left" : "", data.ref[1] >= model.end ? "right" : ""].filter(Boolean);
    /* Zoomed out, the bin round the pointer, to zoom in on. */
    const bin = binned ? binAt(row, axis.px(bp)) : null;
    const { counts } = data;
    const differs = [
      counts.snv ? kindCount(counts.snv, "SNV") : "",
      counts.mnv + counts.delins ? kindCount(counts.mnv + counts.delins, "MNV") : "",
      counts.deletion ? plural(counts.deletion, "deletion") : "",
      counts.insertion ? plural(counts.insertion, "insertion") : "",
    ].filter(Boolean);
    const lines: ReactNode[] = [
      <>
        {coordLabel(`Reference (${referenceName})`)} {refCoord(span(data.ref[0], data.ref[1]))} · {(data.ref[1] - data.ref[0]).toLocaleString()} bp
        {cut.length ? ` fetched: it continues to the ${cut.join(" and the ")}` : ""}
      </>,
      ...(data.own
        ? [
            <>
              {coordLabel(`Alt path (${lane.label})`)} {altCoord(`${row.contig}:${data.own.to.toLocaleString()} down to ${data.own.from.toLocaleString()}`)} · read on the other strand
            </>,
          ]
        : []),
      differs.length ? `inside it: ${differs.join(", ")}` : "inside it: nothing differs from the reference",
      ...(row.flipped
        ? flippedLines(lane, row)
        : row.parts[part.index]?.byBases
          ? [BY_BASES_LINE]
          : ["an inverted run: this stretch of the pass reads the reference on the other strand"]),
      ...(seg ? [segLine(seg, lane)] : []),
      rowLine(lane, row),
    ];
    return {
      title: `${lane.label} · read on the other strand`,
      lines,
      ...(bin && onZoomTo ? { action: { label: "Zoom in here", run: () => zoomTo(bin.from, bin.to) } } : {}),
      groups: [],
      alignment: { data, focus, at: column, color: lane.color, refName: referenceName, hapName: lane.label },
      width: REVERSE_ALIGN_CARD_WIDTH,
    };
  };

  const describeWhite = (bar: BarRow, white: WhiteRun): CardContent => {
    const { lane, row } = bar;
    const skipped = white.open === null ? referenceBases(white.refFrom, white.refTo) : "";
    /* Rule D at a deletion: the site's versions, where the band reads it
       more than one way. */
    const versions = white.part !== null ? versionsCard([bar.raster.parts[white.part]], bar) : { lines: [] };
    /* A replacement is drawn as its deletion and its insertion: the white
       says the insertion is at the same site (alignment.ts placeClosed). */
    const bubble = white.part !== null ? row.bubbles[bar.raster.parts[white.part]?.bubble ?? -1] : undefined;
    const inserted = bubble?.cls === "replacement" && bubble.aligned ? bubble.aligned.hapMiddle : 0;
    return {
      title: `${lane.label} · deletion`,
      lines: [
        <>
          <span className={VARIANT_CLASS.deletion}>deletion</span> · −{deletionSize(white.bp)} of reference {refCoord(span(white.refFrom, white.refTo))}
        </>,
        ...(inserted ? [<>+{inserted.toLocaleString()} bp inserted at the same site: the mark at {refCoord(where(white.refFrom))}</>] : []),
        white.open === "span"
          ? `the haplotype reads none of this: it goes from ${where(white.refFrom)} to ${where(white.refTo)}, both past what is drawn, with ${
              white.instead ? `${white.instead.toLocaleString()} bp of its own` : "nothing"
            } in between`
          : white.open === "right"
            ? `the haplotype reads the reference up to ${where(white.refFrom - 1)} and next at ${where(white.refTo)}${white.node ? ` (node ${white.node})` : ""}, past the band`
            : white.open === "left"
              ? `the haplotype reads the reference at ${where(white.refFrom - 1)}${white.node ? ` (node ${white.node})` : ""}, before the band, and next at ${where(white.refTo)}`
              : <>reference reads {cardSequence(skipped)}; the haplotype reads nothing here</>,
        ...sitesSkipped(white, lane),
        ...versions.lines,
        rowLine(lane, row),
      ],
      groups: [],
      drawing: versions.drawing,
      width: versions.drawing ? width : undefined,
    };
  };

  /** A row's end where the walk leaves the reference for good. */
  const describeEnd = (bar: BarRow, cap: EndCap): CardContent => {
    const { lane, row } = bar;
    const end = cap.end;
    const ownLow = Math.min(end.own.from, end.own.to);
    const ownHigh = Math.max(end.own.from, end.own.to);
    return {
      title: `${lane.label} · missing data`,
      lines: [
        <>
          {coordLabel(`Reference (${referenceName})`)} {refCoord(where(end.ref))} · node {end.from}, where {lane.label} leaves the reference
        </>,
        ...openEndLines(lane, row, end),
        <>
          {coordLabel(`Alt path (${lane.label})`)} {altCoord(`${row.contig}:${ownLow.toLocaleString()}–${ownHigh.toLocaleString()}`)} ·{" "}
          {plural(end.nodes.length, "node")} past the junction, none of them the reference's
        </>,
        "not an allele: nothing says what reference these bases stand in for, so the row draws none of them",
        rowLine(lane, row),
      ],
      groups: [],
    };
  };

  /** What a lane with nothing drawn says of the search for its haplotype
      along the reference (locate.ts), or of its walks. */
  const lostWhy = (reason: string | undefined) =>
    reason === "contig ends" ? "its contig ends" : reason === "turns back" ? "its path turns back before crossing" : "too much of its own sequence";
  const absentText = (lane: LinearLane): string => {
    const hidden = lane.whole ? hiddenRows(lane.whole) : 0;
    if ((lane.whole?.rows.length ?? 0) > 0) return `no pass of ${lane.label} reads this stretch${hidden ? ` · "+${hidden} cop${hidden === 1 ? "y" : "ies"}" shows every pass` : ""}`;
    const found = lane.located;
    if (!found) {
      return lane.undrawn ? `${plural(lane.undrawn, "walk")} through the band's nodes, none reading its reference` : "nothing here";
    }
    if (found.state === "notSeen") return `not seen on the reference from ${where(found.from)} to ${where(found.to)}`;
    const off =
      found.seenAt === undefined
        ? ""
        : ` ${deletionSize(found.side === "left" ? model.origin - found.seenAt : found.seenAt - model.end)} to the ${found.side}`;
    if (found.state === "lost") return `seen${off}, not followed across: ${lostWhy(found.reason)}`;
    return `seen${off}`;
  };
  /** The faint line in a lane whose line has nothing in the view. */
  const blankWords = (lane: LinearLane): string => {
    const hidden = hiddenRows(lane.whole ?? lane);
    return `no pass of ${lane.label} reads this stretch${hidden ? ` · "+${hidden} cop${hidden === 1 ? "y" : "ies"}" shows every pass` : ""}`;
  };
  /** A row's own coordinates over the reference [a, b) as its parts place
      them, lowest first: what a piece of it draws. Null where none of its
      parts with own bases lies there. */
  const ownOver = (row: Row, a: number, b: number): [number, number] | null => {
    let lo = Infinity;
    let hi = -Infinity;
    for (const part of row.parts) {
      if (!part.own || part.kind === "mark" || part.kind === "inverted") continue;
      const p0 = Math.max(a, part.ref);
      const p1 = Math.min(b, part.ref + part.len);
      if (p1 <= p0) continue;
      if (part.own.to - part.own.from !== part.len) {
        lo = Math.min(lo, part.own.from);
        hi = Math.max(hi, part.own.to);
      } else if (!part.own.reverse) {
        lo = Math.min(lo, part.own.from + (p0 - part.ref));
        hi = Math.max(hi, part.own.from + (p1 - part.ref));
      } else {
        lo = Math.min(lo, part.own.to - (p1 - part.ref));
        hi = Math.max(hi, part.own.to - (p0 - part.ref));
      }
    }
    return lo < hi ? [lo, hi] : null;
  };
  /** A pass by what it draws, its own placed stretch (`extent`), not its
      walk's whole range: two passes of one walk are never named by ranges
      that nest. */
  const passName = (row: Row) => `${row.contig}:${row.extent[0].toLocaleString()}–${row.extent[1].toLocaleString()}${row.flipped ? " (read on the other strand)" : ""}`;
  /** A piece by its contig and the own coordinates of its ends. */
  const pieceName = (row: Row, a: number, b: number) => {
    const own = ownOver(row, a, b);
    return own ? `${row.contig}:${own[0].toLocaleString()}–${own[1].toLocaleString()}${row.flipped ? " (read on the other strand)" : ""}` : passName(row);
  };
  /**
   * A stretch no pass of the haplotype covers: only what the graph and the
   * fetch state. No pass reads these bases; the passes either side, where
   * they stop; the longer sites seen spanning it (a site longer than
   * OWN_SITE_BP covers nothing, as a band elsewhere may not hold its walk);
   * and "+N copies".
   */
  const describeBlank = (lane: LinearLane, from: number, to: number): CardContent => {
    const whole = lane.whole ?? lane;
    const lines: ReactNode[] = [
      <>
        {coordLabel(`Reference (${referenceName})`)} {refCoord(span(from, to))} · {deletionSize(to - from)}
      </>,
      `No pass of ${lane.label} reads these ${(to - from).toLocaleString()} bp, so the line is blank here.`,
    ];
    const pieces = lane.rows.flatMap((row) => (row.pieces ?? []).map(([a, b]) => ({ row, a, b })));
    const left = pieces.filter((one) => one.b <= from).sort((p, q) => q.b - p.b)[0];
    const right = pieces.filter((one) => one.a >= to).sort((p, q) => p.a - q.a)[0];
    /* Each neighbour by the piece drawn, not its walk's whole range. */
    if (left) lines.push(<>On the left, the line draws {altCoord(pieceName(left.row, left.a, left.b))} up to {refCoord(where(left.b))}.</>);
    if (right) lines.push(<>On the right, the line draws {altCoord(pieceName(right.row, right.a, right.b))} from {refCoord(where(right.a))}.</>);
    /* Sites longer than OWN_SITE_BP over it, seen from this region. */
    const seen: ReactNode[] = [];
    for (const row of whole.rows) {
      for (const bubble of row.bubbles) {
        if (bubble.inverted || bubble.cls === "inversion" || bubble.refLen <= OWN_SITE_BP) continue;
        if (bubble.refAt > from || bubble.refAt + bubble.refLen < to) continue;
        seen.push(
          <>
            In the pass {altCoord(passName(row))}, a site of {deletionSize(bubble.refLen)} spans it: {refCoord(span(bubble.refAt, bubble.refAt + bubble.refLen))}
            {bubble.hapSeq.length ? `, with ${bubble.hapSeq.length.toLocaleString()} bp of its own in their place` : ""}. Seen from this region; a band elsewhere may not hold this walk.
          </>,
        );
      }
      for (const out of row.outOfBand) {
        if (out.refFrom > from || out.refTo < to) continue;
        seen.push(
          <>
            In the pass {altCoord(passName(row))}, the walk {out.side === "right" ? "leaves" : "comes to"} the reference at {refCoord(where(out.ref))}
            {out.turns ? " for the other strand" : ""}, {out.side === "right" ? "coming back" : "having left it"} at {refCoord(where(out.side === "right" ? out.refTo : out.refFrom))} ({deletionSize(out.bp)}). Seen from this region.
          </>,
        );
      }
      for (const part of row.parts) {
        if (!part.span || part.span.refFrom > from || part.span.refTo < to) continue;
        seen.push(
          <>
            The walk {altCoord(passName(row))} passes over the band from {refCoord(where(part.span.refFrom))} to {refCoord(where(part.span.refTo))} ({deletionSize(part.span.refTo - part.span.refFrom)}). Seen from this region.
          </>,
        );
      }
    }
    if (seen.length) lines.push(...seen);
    else lines.push("No walk of it seen from this region leaves the reference before this stretch and comes back after it.");
    const hidden = hiddenRows(whole);
    if (hidden) lines.push(`"+${hidden} cop${hidden === 1 ? "y" : "ies"}" shows every pass of ${lane.label} whole.`);
    return { title: `${lane.label} · no pass reads this stretch`, fit: true, lines, groups: [] };
  };
  /* A pass's end on the line (rowsShown.ts passEnds): only what the graph
     states - where the path goes on, and the further pass's stretch. */
  const describePassEnd = (lane: LinearLane, end: PassEnd): CardContent => {
    const whole = lane.whole ?? lane;
    const next = end.next !== null ? whole.rows.find((row) => row.pass.n === end.next) : undefined;
    const stretch = next?.anchored ? refCoord(span(next.anchored[0], next.anchored[1])) : null;
    const hidden = hiddenRows(whole);
    /* Where the pass ends, first: on the reference, and in the haplotype's
       own coordinates, the highest its parts place (own coordinates rise
       along the path, on either strand), its bases before the turn
       included. */
    const ending = whole.rows.find((row) => row.pass.n === end.pass);
    const ownEnd = ending ? Math.max(ending.extent[1], ...ending.parts.filter((part) => part.own).map((part) => part.own!.to)) : null;
    const lines: ReactNode[] = [
      <>
        The pass ends at {refCoord(where(end.at))} of the reference
        {ending && ownEnd !== null ? <>, at {altCoord(`${ending.contig}:${ownEnd.toLocaleString()}`)} of its own</> : null}.
      </>,
      <>
        Its path goes on at {refCoord(where(end.jump.to))} on {end.jump.reverse ? "the other strand" : "the reference's strand"}
        {stretch ? <>, a further pass of this haplotype over {stretch}.</> : ", a further pass of this haplotype, outside the region fetched."}
      </>,
    ];
    if (hidden) lines.push(`"+${hidden} cop${hidden === 1 ? "y" : "ies"}" shows it.`);
    return { title: `${lane.label} · a pass ends here`, fit: true, lines, groups: [] };
  };
  /* A fragment's start or end: a pass's end where its path goes on as a
     further pass says so; any other, what the fragment covers. */
  const describeFragment = (one: FragMark): CardContent => {
    if (one.passEnd) return describePassEnd(one.lane, one.passEnd);
    const start = one.kind === "start";
    return {
      title: `${one.lane.label} · a fragment ${start ? "starts" : "ends"} here`,
      fit: true,
      lines: [
        <>
          The line's fragment of pass {one.pass} {start ? "starts at" : "ends at"} {refCoord(where(start ? one.at : one.at - 1))} of the reference; it covers {refCoord(span(one.from, one.to))}.
        </>,
        start ? "Before it the line reads another pass, or none." : "Past it the line reads another pass, or none.",
      ],
      groups: [],
    };
  };
  const describeAbsent = (lane: LinearLane): CardContent => {
    if ((lane.whole?.rows.length ?? 0) > 0) return describeBlank(lane, Math.max(model.origin, axis.startBp), Math.min(model.end, axis.endBp));
    const found = lane.located;
    if (!found) {
      return {
        title: `${lane.label} · nothing drawn`,
        lines: [
          lane.undrawn
            ? `${plural(lane.undrawn, "walk")} of ${lane.label} pass through nodes of this band, but none reads a node of the reference walk here, so there is nothing to place`
            : `no walk of ${lane.label} passes through the nodes fetched for this band`,
        ],
        groups: [],
      };
    }
    return {
      title: `${lane.label} · nothing here`,
      lines: [
        `no walk of ${lane.label} passes through the nodes fetched for this band`,
        `searched the reference from ${where(found.from)} to ${where(found.to)} for one of its sampled visits: ${found.seenAt === undefined ? "none" : `one at ${where(found.seenAt)}`}`,
        ...(found.state === "lost"
          ? [
              found.reason === "turns back"
                ? "followed from there, its path turned back along the reference before crossing the band"
                : `followed from there, its path ${found.reason === "contig ends" ? "ended" : "ran more than 100 kb of its own sequence"} before reaching the reference past the band`,
            ]
          : []),
        "a path's visits are sampled one in a hundred, so a haplotype that reads the reference only briefly in the stretch searched can be missed",
      ],
      groups: [],
    };
  };

  /** A variant's bubble, where it is one: bins.ts keys it by its index. */
  const variantBubble = (row: Row, variant: BinVariant): RowBubble | null =>
    /^\d+$/.test(variant.key) ? row.bubbles[Number(variant.key)] ?? null : null;
  /** A variant that is no bubble, in words: a white running out of the
      band, a span, or an insertion at the band's edge. */
  const variantWords = (variant: BinVariant): string =>
    variant.key === "span"
      ? `the haplotype reads none of the band from ${where(variant.home)}: it goes on past both its ends`
      : variant.key.startsWith("mark:")
        ? `at the band's edge, before the walk goes on along the reference`
        : `running out of the band to the ${variant.key === "out:left" ? "left" : "right"}, from ${where(variant.home)}${
            variant.inserted ? `, with ${variant.inserted.toLocaleString()} bp of its own` : ""
          }`;

  /**
   * Zoomed out: the bin round the pointer, from `from` to before `to`, on
   * one row, added up from the row's bins (bins.ts) and what the row draws
   * of them (barTiers.ts). Its bases, aligned, deleted and not read; its
   * variants by kind, inversions apart; the bases they insert; the
   * deletions too small to see that start in it; the part under the
   * pointer. Then lists, each the largest first: the variants homed in it,
   * as many as the count line counts; apart from them, the inversions
   * homed in it, which are listed but not counted, and the big variants
   * homed in another bin that only cross it. Its button, on the kept card,
   * zooms in on it.
   */
  const describeBin = (bar: BarRow, from: number, to: number, at: number): CardContent | null => {
    const { lane, row, bins, tiers } = bar;
    if (!binned || !bins || !tiers) return null;
    const B = binned.binBp;
    const i0 = Math.max(0, Math.floor(from / B) - binned.first);
    const i1 = Math.min(binned.count, Math.ceil(to / B) - binned.first);
    const sum = (field: Int32Array) => {
      let n = 0;
      for (let i = i0; i < i1; i++) n += field[i];
      return n;
    };
    const homedHere = (variant: BinVariant) => variant.bin !== null && variant.bin >= i0 && variant.bin < i1;
    const left = axis.px(from);
    const right = axis.pxEnd(to);

    /* The walk over this stretch: its own coordinates, the parts at the
       bin's edges cut in proportion (legendRows.ts, as the legend reads
       the window), and the nodes it reads here in the row's order; a
       mark on the bin's right edge belongs to the next bin. */
    const altSeen = visibleOwn(row, axis.px, left, right, true);
    const nodesHere: string[] = [];
    for (const part of row.parts) {
      const point = part.kind === "mark" || part.len <= 0;
      const inBin = point ? part.ref >= from && part.ref < to : part.ref < to && part.ref + part.len > from;
      if (!inBin) continue;
      for (const id of part.nodes) if (!nodesHere.includes(id)) nodesHere.push(id);
    }

    /* Its variants: those homed in it, and the big ones crossing it from
       another bin, where the row draws them. Only the counted ones homed
       in it go under the count line; a variant that crosses it is counted
       in its own home's bin, and an inversion in none. */
    const homed: number[] = [];
    bins.list.forEach((variant, index) => {
      if (homedHere(variant)) homed.push(index);
    });
    const crossing = tiers.big.filter((big) => !homedHere(bins.list[big.variant]) && big.left < right && big.right > left).map((big) => big.variant);

    /* By kind: those counted, and the inversions apart. */
    const byKind = new Map<string, number>();
    let inversions = 0;
    for (const index of homed) {
      const variant = bins.list[index];
      if (!variant.counted) {
        if (variant.kind === "inversion") inversions += 1;
        continue;
      }
      /* By the name as written: the two kinds of delins are one count. */
      const word = kindWord(variant.kind);
      byKind.set(word, (byKind.get(word) ?? 0) + 1);
    }
    /* An inversion counted here is one found from bases (bins.ts): said, so
       it is not taken for the graph's, which are listed apart below. */
    const counts = [...new Set(KIND_ORDER.map(kindWord))]
      .filter((word) => byKind.has(word))
      .map((word) => `${kindCount(byKind.get(word)!, KIND_ORDER.find((kind) => kindWord(kind) === word)!)}${word === "inversion" ? " found from bases" : ""}`);
    const variants = sum(bins.variants);
    const reverse = sum(bins.reverse);
    const notRead = sum(bins.notRead);
    const inserted = sum(bins.inserted);
    const hidden = tiers.whites.filter((white) => !white.drawn && white.from >= from && white.from < to).length;
    const hit = hitAt(bar.raster, at);

    /* How each listed variant is drawn at this zoom. */
    const big = new Set(tiers.big.map((one) => one.variant));
    const ticked = new Set(tiers.ticks.map((tick) => tick.variant));
    const stripeOf = new Map(tiers.stripes.map((stripe) => [stripe.bin, stripe]));
    const whiteOf = new Map<number, TierWhite>();
    for (const white of tiers.whites) if (white.variant !== null) whiteOf.set(white.variant, white);
    const drawnAs = (index: number, variant: BinVariant): string | null => {
      if (variant.kind === "inversion" && !variant.byBases) return "drawn as one block: its bases are read on the other strand";
      if (variant.kind === "deletion") {
        const white = whiteOf.get(index);
        if (white) return "drawn as a white gap at its true width, at least a screen pixel";
      }
      if (big.has(index)) return "drawn as itself";
      if (ticked.has(index)) return "drawn as a tick at its base";
      const stripe = variant.bin !== null ? stripeOf.get(variant.bin) : undefined;
      if (stripe && variant.counted) return `in a grey stripe: small variants are dense here, ${tiers.cells[stripe.cell].rate.toFixed(1)} per kb`;
      return null;
    };
    /* Rule D zoomed out: a variant whose site the haplotypes counted read
       more than one way, or where the row differs inside a smaller sealed
       site (nestedMarks.ts), by its bubble's first changed part. */
    const nestedOfVariant = (variant: BinVariant): NestedMark | null => {
      if (!/^d+$/.test(variant.key)) return null;
      const b = Number(variant.key);
      const first = row.parts.filter((part) => part.bubble === b && part.kind !== "match").sort((x, y) => x.ref - y.ref)[0];
      return first?.nested ?? null;
    };
    const unitWords = "the haplotypes in the band";
    const itemOf = (index: number): CardItem => {
      const variant = bins.list[index];
      const place = variant.kind === "insertion" ? variant.home + 1 : variant.home;
      const size = variant.size.toLocaleString();
      const bubble = variantBubble(row, variant);
      const how = drawnAs(index, variant);
      const info = nestedOfVariant(variant);
      return {
        key: `variant ${index}`,
        line: (
          <>
            {info ? <><span className={info.kind === "nested" ? "pgv-var-nested" : "pgv-var-multiallelic"}>{info.kind === "nested" ? "nested" : "multiallelic"}</span> · </> : null}
            <span className={KIND_CLASS[variant.kind]}>{kindWord(variant.kind)}</span> · {variant.kind === "insertion" ? `+${size}` : variant.kind === "deletion" ? `−${size}` : size} bp at{" "}
            {refCoord(where(place))}
          </>
        ),
        details: [
          bubble ? bubbleLine(bubble, row) : variantWords(variant),
          ...(how ? [how] : []),
          ...(info
            ? [
                `read ${info.versions} ways among ${unitWords}: this walk's version${info.label ? ` ${info.label}` : ""}${info.seq ? ` ${info.seq.length <= 40 ? info.seq : `(${info.seq.length.toLocaleString()} bp)`}` : " (nothing)"}, in ${info.count.toLocaleString()} of ${info.total.toLocaleString()} haplotypes${info.rank === 1 ? ", the commonest" : ""}; ${info.straight.toLocaleString()} read straight across${info.others ? `; ${info.others.toLocaleString()} anchor other nodes` : ""}`,
              ]
            : []),
          ...(homedHere(variant)
            ? []
            : [
                variant.bin === null
                  ? `crosses this bin; its first base, ${where(variant.home)}, is outside the band`
                  : variant.counted
                    ? `crosses this bin; counted in the bin of its first base, ${where(variant.home)}`
                    : `crosses this bin; listed in the bin of its first base, ${where(variant.home)}`,
              ]),
        ],
      };
    };

    const lines: ReactNode[] = [
      `${sum(bins.bases).toLocaleString()} bp: ${sum(bins.aligned).toLocaleString()} aligned${reverse ? ` (${reverse.toLocaleString()} read on the other strand)` : ""}, ${sum(bins.deleted).toLocaleString()} deleted${
        notRead ? `, ${notRead.toLocaleString()} not read by this walk` : ""
      }`,
      <>
        {coordLabel(`Alt path (${lane.label})`)}{" "}
        {altSeen ? altCoord(`${row.contig}:${altSeen[0].toLocaleString()}–${altSeen[1].toLocaleString()}`) : "no bases of this walk over this stretch"}
        {altSeen ? ` · ${plural(nodesHere.length, "node")}` : ""}
      </>,
      variants ? `${plural(variants, "variant")}: ${counts.join(", ")}` : "no variants",
      ...(() => {
        const n = homed.filter((index) => bins.list[index].counted && nestedOfVariant(bins.list[index])).length;
        return n ? [`${plural(n, "site")} read more than one way among ${unitWords}: listed as nested below`] : [];
      })(),
      ...(inversions ? [`${plural(inversions, "inversion")} as well, not counted: ${inversions === 1 ? "its" : "their"} bases count as read on the other strand`] : []),
      ...(inserted ? [`${inserted.toLocaleString()} bp inserted, which the reference does not have`] : []),
      ...(hidden ? [`${plural(hidden, "deletion")} too small to see, counted in the track's legend`] : []),
      rowLine(lane, row),
      hit ? (
        <>
          under the pointer: {hit.part.byBases ? "an inversion found from bases" : (PART_WORDS[hit.part.kind] ?? hit.part.kind)}, at {refCoord(where(hit.part.ref + hit.offset))}
        </>
      ) : (
        <>under the pointer: {refCoord(where(Math.floor(axis.bpAt(at))))}, where this walk has no bases</>
      ),
    ];
    const groups: CardContent["groups"] = [];
    /* A list, the largest first, every one of them: the card scrolls. */
    const list = (head: string, indexes: number[]) => {
      if (!indexes.length) return;
      const shown = [...indexes].sort((a, b) => bins.list[b].size - bins.list[a].size || a - b);
      groups.push({
        head: `${head} (${indexes.length.toLocaleString()})`,
        items: shown.map(itemOf),
      });
    };
    list("Variants", homed.filter((index) => bins.list[index].counted));
    list("Inversions", homed.filter((index) => !bins.list[index].counted));
    list("Crossing this bin", crossing);
    /* The nodes the walk reads over the bin, in the row's order, every one
       of them (the card scrolls), each with its length and where the
       reference reads it, if it does. */
    if (nodesHere.length) {
      groups.push({
        head: `Nodes here (${nodesHere.length.toLocaleString()})`,
        items: nodesHere.map((id) => ({
          key: `node-${id}`,
          line: (
            <>
              node {id} · {(model.lengths.get(id) ?? 0).toLocaleString()} bp
            </>
          ),
          details: [referenceReads(id) ?? "a node of the haplotype's own: the reference does not read it", ...carriersLine(id)],
        })),
      });
    }
    return {
      title: `${lane.label} · ${span(from, to)}`,
      lines,
      ...(onZoomTo ? { action: { label: "Zoom in here", run: () => zoomTo(from, to) } } : {}),
      groups,
    };
  };

  const showHover = (key: string, build: () => CardContent | null, x: number, y: number) => {
    /* Nothing is asked during a pan, nor where one was let go until the
       pointer leaves the place (dragGuard.ts). */
    if (cardKeptOpen() || heldAt(x, y)) {
      hideHover();
      return;
    }
    hoverCard.current?.show(key, build, x, y);
  };
  const keep = (content: CardContent | null, target: CardTarget, x: number, y: number) => {
    hideHover();
    /* A second click on what the card is about closes it (the user,
       2026-12-06: "clicking the same area make the popup close"). */
    const about = JSON.stringify(target);
    const shut = closedOn.current;
    closedOn.current = null;
    /* The press of this click has just closed the card about this. */
    if (shut && shut.about === about && shut.press === pressId()) return;
    if (card && JSON.stringify(card.target) === about) setCard(null);
    else if (content) setCard({ ...content, x, y, target });
  };
  /* What the card that a press closed was about, and which press. */
  const closedOn = useRef<{ about: string; press: number } | null>(null);
  const closeCard = () => {
    closedOn.current = card ? { about: JSON.stringify(card.target), press: pressId() } : null;
    setCard(null);
  };

  /* The outline round what the pointer is on. Written straight to the
     attribute: a hover is a hundred events long and none of them change
     anything React would need to work out again. */
  /** The hover outline on a box of a row, snapped with the row's canvas (AeroOutline.tsx). */
  const outline = (box: { x: number; y: number; width: number; height: number } | null, canvasTop = 0) => placeOutline(hoverBoxRef.current, box, canvasTop);
  /** Each lane's foot, where its rule is drawn (.pgv-row-rule below): the
      last lane's with the room its legend leaves. */
  const laneFeet = new Set(layout.rows.map((slot, i) => Math.round(slot.top + slot.height + (i === layout.rows.length - 1 ? foot : 0))));
  /** The bar's height in a row: under the marks' band, and, in a lane's
      last row, above the rule at the lane's foot, which is drawn on the
      bar's last pixel row: an outline's white then covers the rule and is
      as tall below the bar as above it (the user, 2026-12-09: "the bottom
      white gap of the highlight is a bit higher than the top white gap of
      the highlight"; the rule's grey made it a pixel taller). */
  const barHeight = (bar: BarRow) => bar.height - barTop - (laneFeet.has(Math.round(bar.top + bar.height)) ? ROW_RULE_PX : 0);
  /** A row's end and the empty stretch past it, outlined. */
  const capBox = (bar: BarRow, cap: EndCap) => {
    const x = Math.min(cap.left, cap.x - 3);
    return { x, y: bar.top + barTop, width: Math.max(cap.right, cap.x + 3) - x, height: barHeight(bar) };
  };
  /** A bin of a row, outlined over the bar. */
  const binBox = (bar: BarRow, from: number, to: number) => ({ x: axis.px(from), y: bar.top + barTop, width: axis.pxEnd(to) - axis.px(from), height: barHeight(bar) });
  /** A mark's outline: round its small triangle, which is over the bar
      with its tip on the bar's top line (BarCanvas.tsx; the user,
      2026-12-06: "the hover border ... is not pos around the bullet": the
      outline goes where the mark is drawn). Zoomed out, the triangle's
      band. */
  const markBox = (bar: BarRow, glyph: MarkGlyph) =>
    glyph.triangle ? { x: glyph.x - 5, y: bar.top, width: 10, height: MARK_BAND + 2 } : { x: glyph.x - MARK_SMALL_HALF - 1, y: bar.top + barTop - MARK_SMALL_TALL - 1, width: 2 * MARK_SMALL_HALF + 2, height: MARK_SMALL_TALL + 2 };
  /** The outline inside a stretch read on the other strand: the piece of
      the block the pointer's base is in - a node both read, a change, a
      deletion - not the whole stretch (the user, 2026-12-07: "highlight
      just the correct area of the is_reversed instead of hovering the
      whole is_reversed stretch"). The piece the card's alignment marks.
      The block and its card are as they were; only the outline is this.

      It follows the rule of a stretch read forward (the user, 2026-12-07:
      "it should follow the same rule as hovering for forward"): at a pixel
      a base or more the part of the row under the pointer; zoomed out a
      deletion's white gap, or else the chunk of the bar round the pointer
      (binAt's chunk, cut at the block's ends). */
  const blockSpan = (bar: BarRow, part: RasterPart, bp: number): [number, number] | null => {
    const data = alignmentOf(bar.row, part.index);
    if (binned && hoverBp > 0) return chunkSpan(data, part, bp, hoverBp);
    return data ? segSpan(data, bp) : null;
  };
  const blockBox = (bar: BarRow, part: RasterPart, span: [number, number] | null) => {
    const sides = span ? spanInBlock(part, axis.px(span[0]), axis.pxEnd(span[1]), BLOCK_PIECE_MIN_PX) : { x: part.left, width: part.right - part.left };
    return { ...sides, y: bar.top + barTop, height: barHeight(bar) };
  };
  const boxOf = (bar: BarRow, target: BarTarget) => {
    if (target.kind === "block") return blockBox(bar, target.part, blockSpan(bar, target.part, target.bp));
    if (target.kind === "base") return { x: target.part.left, y: bar.top + barTop, width: target.part.right - target.part.left, height: barHeight(bar) };
    if (target.kind === "mark") return markBox(bar, target.glyph);
    if (target.kind === "end") return capBox(bar, target.cap);
    if (target.kind === "bin") return binBox(bar, target.from, target.to);
    return { x: target.white.left, y: bar.top + barTop, width: target.white.right - target.white.left, height: barHeight(bar) };
  };
  const onBarHover = (bar: BarRow, target: BarTarget | null) => {
    if (!target || cardKeptOpen()) {
      outline(null);
      hideHover();
      return;
    }
    outline(boxOf(bar, target), bar.top);
    if (target.kind !== "mark") setSiteHot(null);
    if (target.kind === "base") {
      const { part, offset, bp, zoom } = target;
      showHover(`base:${bar.key}:${part.index}:${offset}`, () => describeBase(bar, part, offset, bp, zoom), target.x, target.y);
    } else if (target.kind === "block") {
      /* Built again for each base the pointer moves to: the card follows
         the pointer along the block. */
      const { part, bp } = target;
      showHover(`block:${bar.key}:${part.index}:${bp}`, () => describeBlock(bar, part, bp), target.x, target.y);
    } else if (target.kind === "mark") {
      showHover(`mark:${bar.key}:${target.glyph.x}`, () => describeMark(bar, target.glyph), target.x, target.y);
      /* The bullet's site, its lines lit in every lane. */
      setSiteHot(target.glyph.site ?? target.glyph.parts.map((index) => bar.raster.parts[index].nested?.site ?? bar.raster.parts[index].inSite?.key).find(Boolean) ?? target.glyph.copies ?? null);
    } else if (target.kind === "end") {
      showHover(`end:${bar.key}:${target.cap.x}`, () => describeEnd(bar, target.cap), target.x, target.y);
    } else if (target.kind === "bin") {
      /* Built again only when the part under the pointer changes, which
         its last line names. */
      const { from, to, at } = target;
      const hit = hitAt(bar.raster, at);
      showHover(`bin:${bar.key}:${from}:${hit ? `${hit.part.index}:${hit.offset}` : ""}`, () => describeBin(bar, from, to, at), target.x, target.y);
    } else {
      showHover(`white:${bar.key}:${target.white.left}`, () => describeWhite(bar, target.white), target.x, target.y);
    }
  };
  const onBarPick = (bar: BarRow, target: BarTarget) => {
    if (target.kind === "base") {
      keep(describeBase(bar, target.part, target.offset, target.bp, target.zoom), { kind: "base", row: bar.key, part: target.part.index }, target.x, target.y);
    } else if (target.kind === "block") {
      /* Kept on the piece clicked (zoomed out, the chunk): a click on
         another piece of the block opens that piece's card, one on the
         same piece closes it. */
      const span = blockSpan(bar, target.part, target.bp);
      keep(describeBlock(bar, target.part, target.bp), { kind: "base", row: bar.key, part: target.part.index, ...(span ? { span } : {}) }, target.x, target.y);
    } else if (target.kind === "mark") {
      keep(describeMark(bar, target.glyph), { kind: "mark", row: bar.key, glyph: bar.raster.marks.indexOf(target.glyph) }, target.x, target.y);
    } else if (target.kind === "end") {
      keep(describeEnd(bar, target.cap), { kind: "end", row: bar.key, cap: bar.raster.caps.indexOf(target.cap) }, target.x, target.y);
    } else if (target.kind === "bin") {
      keep(describeBin(bar, target.from, target.to, target.at), { kind: "bin", row: bar.key, from: target.from, to: target.to }, target.x, target.y);
    } else {
      keep(describeWhite(bar, target.white), { kind: "white", row: bar.key, white: bar.raster.whites.indexOf(target.white) }, target.x, target.y);
    }
  };

  /* A haplotype's rows are lit or dimmed as their haplotype is. */
  const dim = (lane: LinearLane) => highlight !== null && highlight !== lane.key;

  /* What a kept card is about, outlined where it is drawn. */
  const kept = card?.target ?? null;
  const keptBox = (() => {
    if (!kept) return null;
    const bar = rowByKey.get(kept.row);
    if (!bar) return null;
    if (kept.kind === "base") {
      const part = bar.raster.parts[kept.part];
      if (part && kept.span) return blockBox(bar, part, kept.span);
      return part ? { x: part.left, y: bar.top + barTop, width: part.right - part.left, height: barHeight(bar) } : null;
    }
    if (kept.kind === "mark") {
      const glyph = bar.raster.marks[kept.glyph];
      return glyph ? markBox(bar, glyph) : null;
    }
    if (kept.kind === "white") {
      const white = bar.raster.whites[kept.white];
      return white ? { x: white.left, y: bar.top + barTop, width: white.right - white.left, height: barHeight(bar) } : null;
    }
    if (kept.kind === "end") {
      const cap = bar.raster.caps[kept.cap];
      return cap ? capBox(bar, cap) : null;
    }
    return binBox(bar, kept.from, kept.to);
  })();

  /* Lanes with nothing drawn: their words, where their one row would be. */
  const emptyLanes = layout.rows
    .filter((slot) => slot.rows === 0)
    .map((slot) => ({ slot, lane: model.lanes.find((lane) => lane.key === slot.key) }))
    .filter((one): one is { slot: (typeof layout.rows)[number]; lane: LinearLane } => !!one.lane);

  return (
    <div className="pgv-linear" style={{ width, height }} onMouseLeave={hideHover}>
      {/* ── The rows ────────────────────────────────────────────────── */}
      {rows.map((bar) => (
        <div
          key={bar.key}
          className={`pgv-lane-slot${bar.clip ? " pgv-lane-piece" : ""}`}
          style={{ top: bar.top, height: bar.height, ...(bar.clip ? { width, clipPath: `inset(0px ${Math.max(0, width - bar.clip[1])}px 0px ${Math.max(0, bar.clip[0])}px)` } : {}) }}
          {...(bar.clip ? { "data-from": Math.round(bar.clip[0]), "data-to": Math.round(bar.clip[1]), "data-row": bar.row.index } : {})}
        >
          <BarCanvas
            raster={bar.raster}
            width={width}
            height={bar.height}
            color={bar.lane.color}
            /* A piece's words (a white's size, "missing data") sit inside
               the piece. */
            view={bar.clip ? [Math.max(axis.viewFromPx, bar.clip[0]), Math.min(axis.viewToPx, bar.clip[1])] : [axis.viewFromPx, axis.viewToPx]}
            /* A piece's slot is cut to its stretch: a mark's number at its
               edge is moved in, whole (BarCanvas.tsx). */
            piece={bar.clip}
            paired={paired}
            siteLines={siteLines}
            show={show}
            dim={dim(bar.lane)}
            /* Zoomed out, the row's tiers: it is drawn from them, and a
               hover or a click reads the bin round the pointer. */
            tiers={bar.tiers ?? undefined}
            binAt={bar.tiers ? (at) => binAt(bar.row, at) : undefined}
            onHover={(target) => onBarHover(bar, target)}
            onPick={(target) => onBarPick(bar, target)}
            onWords={(words) => onBarWords(bar.key, words)}
          />
        </div>
      ))}
      <SiteLines lines={siteLines} width={width} height={height} breaks={lineBreaks} />
      {emptyLanes.map(({ slot, lane }) => (
        <div key={slot.key} className="pgv-lane-slot" style={{ top: slot.top + rowTop(0, paired), height: rowHeightOf(paired) }}>
          <div
            className="pgv-absent"
            style={{ left: (axis.viewFromPx + axis.viewToPx) / 2 }}
            onMouseMove={(event) => showHover(`absent:${lane.key}`, () => describeAbsent(lane), event.clientX, event.clientY)}
            onMouseLeave={hideHover}
          >
            {absentText(lane)}
          </div>
        </div>
      ))}

      {blanks.map((one) => (
        <div
          key={one.key}
          className="pgv-blank"
          style={{ top: one.top, height: tallAt(one.top), left: one.left, width: one.right - one.left }}
          onMouseMove={(event) => showHover(`blank:${one.key}`, () => describeBlank(one.lane, one.from, one.to), event.clientX, event.clientY)}
          onMouseLeave={hideHover}
        >
          {one.words !== null ? (
            <span className="pgv-blank-words" style={{ left: one.words }}>
              {blankWords(one.lane)}
            </span>
          ) : null}
        </div>
      ))}

      {/* Where a fragment of the line starts or ends inside the band: a blue
          circle at a start, a red cross at an end, each two thirds of a
          marker's size above the bar since 2026-12-09 (the user: "Make the x
          and o smaller"), with its ticker down the row (2026-12-08: "Change
          end of fragment design to a little x the size of marker, and a
          ticker |, make this red, and start of fragment as circle same size
          as marker, and blue with ticker"). Where an end and a start meet,
          their tickers side by side on the place. Until then only where a
          pass ends because its path goes on as a further pass, a small blue
          triangle with its line (2026-12-04). */}
      {fragMarks.map((one) => {
        const tall = tallAt(one.top);
        /* Its box about its place: the whole of FRAG_PX alone; where an end
           and a start meet, the end's the half left of the place and the
           start's the half right, so each answers the pointer with its own
           card (until 2026-12-09 both had the whole box, and the start's,
           laid over the end's, took every hover). */
        const box: [number, number] = one.dx === 0 ? [-FRAG_PX / 2, FRAG_PX / 2] : one.kind === "end" ? [-FRAG_PX / 2, 0] : [0, FRAG_PX / 2];
        const wide = box[1] - box[0];
        const mid = one.dx - box[0];
        const tick = (one.dx === 0 ? 0 : one.kind === "end" ? -0.6 : 0.6) - box[0];
        /* The cross's arms, and its foot and the circle's a pixel over the
           bar. */
        const arm = FRAG_GLYPH / 2 - 0.5;
        const low = barTop - 1;
        return (
          <div
            key={one.key}
            className={`pgv-frag-mark pgv-frag-${one.kind}`}
            data-at={one.at}
            data-pass={one.pass}
            style={{ top: one.top, height: tall, left: one.x + box[0], width: wide }}
            onMouseMove={(event) => showHover(`fragment:${one.key}`, () => describeFragment(one), event.clientX, event.clientY)}
            onMouseLeave={hideHover}
          >
            <svg width={wide} height={tall}>
              {one.kind === "end" ? (
                <>
                  <line className="pgv-frag-glyph" x1={mid - arm} y1={low - 2 * arm} x2={mid + arm} y2={low} />
                  <line className="pgv-frag-glyph" x1={mid + arm} y1={low - 2 * arm} x2={mid - arm} y2={low} />
                </>
              ) : (
                <circle cx={mid} cy={low - arm} r={FRAG_GLYPH / 2} />
              )}
              <line className="pgv-frag-ticker" x1={tick} x2={tick} y1={barTop - 0.5} y2={tall} />
            </svg>
          </div>
        );
      })}

      <svg className="pgv-svg pgv-over" width={width} height={height}>
        {/* The foot of each lane: the line between one haplotype and the next. */}
        {layout.rows.map((slot) => (
          <line key={`rule-${slot.key}`} className="pgv-row-rule" x1={0} x2={width} y1={slot.top + slot.height + (slot === layout.rows[layout.rows.length - 1] ? foot : 0) - 0.5} y2={slot.top + slot.height + (slot === layout.rows[layout.rows.length - 1] ? foot : 0) - 0.5} />
        ))}
        <AeroDefs />
        <AeroOutline kind="hover" groupRef={hoverBoxRef} />
        {keptBox && <AeroOutline kind="kept" box={keptBox} canvasTop={kept ? (rowByKey.get(kept.row)?.top ?? 0) : 0} />}
      </svg>

      {card && (
        <KeptPanel x={card.x} y={card.y} floor={cardFloor(card)} onClose={closeCard}>
          <CardBody card={card} openItems={openItems} onToggle={toggleItem} kept />
        </KeptPanel>
      )}
      <HoverCard ref={hoverCard} />
    </div>
  );
}

export default memo(LinearView);
