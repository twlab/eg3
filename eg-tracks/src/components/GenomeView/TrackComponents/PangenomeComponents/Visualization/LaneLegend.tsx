import React, { useEffect, useId, useLayoutEffect, useState, useSyncExternalStore } from "react";

import { LegendPanel, LegendWords, legendMeasure, monoUnit } from "../../commonComponents/LegendPanel";
import { LEGEND_INSET, LEGEND_MAX_SIZE, LEGEND_MIN_SIZE, LEGEND_PAD, fillSize, leadOf, lineOf, placeWords, rangeLines, tallOf, textWidth } from "../../commonComponents/legendFit";
import type { FitOptions, LegendLine, Placed } from "../../commonComponents/legendFit";
import { blockRing, blockTone } from "./blockColor";
import { CopyRulers } from "./CopyRulerView";
import type { LaneRulers } from "./copyRuler";
import { RULER_H, rowHeightOf } from "./laneLayout";
import { setLaneFoot } from "./laneFoot";
import type { LegendRow } from "./legendRows";
import { toggleRows } from "./rowsShown";

/* ══════════════════════════════════════════════════════════════════════════
   A haplotype's legend in the legend column (PLAN-tracks-gaps.md stage 2,
   in eg3/claude-memory; the mock diagrams/tracks-mock).

   One glass panel a row, level with the row and as tall, in the
   haplotype's bar's colour:
   - the row drawn by default: the haplotype's name with its orb, and the
     row's own range on screen (legendRows.ts); a further default row has
     its range alone;
   - a haplotype that reads a stretch of the reference more than once
     (PLAN-copies-simple.md): the control "+N copies", beside the name when
     both fit the line, else under the words of the lane's last panel;
   - every row shown (legend.rulers, PLAN-ruler-view.md): a title panel as
     tall as each ruler's band (the name, "5 rows", and on the first "hide
     N copies"), then a panel a row with the row's number as on its pin on
     the ruler, its range, and "reverse" on a row read on the other
     strand. The ruler itself is drawn over the data, at the column's
     right (CopyRulerView.tsx);
   - the note ("23 deletions too small to see") at the foot of the last
     panel.

   The lane's cell is its drawing's height and 2 px, as every track's is
   (TrackLegend.tsx legendCellHeight); `flush`, as TrackFactory gives it
   since 2026-12-08, the drawing's height alone, the last panel running to
   the drawing's foot (the user, 2026-12-06: "remove the slight bottom
   padding below each track"). When the last panel's words, the control
   and the note need more, the cell is taller and the track with it; the
   drawing stays where it is.

   The test tools read: TrackLegend-wrap (this element, whose parent's
   parent is the track), TrackLegend-label (the name, whole, read and not
   seen), TrackLegend-row with data-region, -row-dim, -row-hot,
   TrackHeader-pin, TrackHeader-more with data-hidden, TrackHeader-title,
   TrackLegend-note. The TrackHeader- names are kept from the glass header
   these were in (TrackHeader.tsx, deleted 2026-12-02); no style reads them.
   ══════════════════════════════════════════════════════════════════════════ */

/** The control's height, and the room it and the note take under words. */
const MORE_H = 13;
const MORE_ROOM = 14;
const NOTE_ROOM = 12;
/** A ruler's title keeps this under its words for the control. */
const TITLE_ROOM = 17;

let measure: CanvasRenderingContext2D | null | undefined;
/** How wide words are in a face; `rough` px a letter where the page cannot
    say. */
function wordsWidth(text: string, font: string, rough: number): number {
  if (typeof document === "undefined") return text.length * rough;
  if (measure === undefined) measure = document.createElement("canvas").getContext("2d");
  if (!measure) return text.length * rough;
  measure.font = font;
  const width = measure.measureText(text).width;
  return width > 0 ? Math.ceil(width) : text.length * rough;
}
/** The control's width: its words in its face, its padding and edge. */
const moreWidth = (text: string) => wordsWidth(text, '600 10px "Segoe UI", system-ui, sans-serif', 5.6) + 16;
/** The note's words as they fit the panel: "23 deletions too small to see",
    or "23 deletions hidden" in a column too narrow for that. The whole
    words are in the hover. */
const noteWords = (note: string, width: number) =>
  wordsWidth(note, '9px "Segoe UI", system-ui, sans-serif', 4.6) <= width - 15 ? note : note.replace(" too small to see", " hidden");

/* One size for every haplotype's label on the page: the largest that fits
   them all (the mock: two haplotypes' names side by side in two sizes read
   as two kinds of thing). Each lane says its own best size here and reads
   the least. */
const bestSizes = new Map<string, number>();
const sizeListeners = new Set<() => void>();
const subscribeSizes = (listener: () => void) => {
  sizeListeners.add(listener);
  return () => {
    sizeListeners.delete(listener);
  };
};
const leastSize = () => (bestSizes.size ? Math.min(...bestSizes.values()) : Infinity);
function useSharedSize(own: number): number {
  const id = useId();
  useEffect(() => {
    bestSizes.set(id, own);
    for (const listener of [...sizeListeners]) listener();
    return () => {
      bestSizes.delete(id);
      for (const listener of [...sizeListeners]) listener();
    };
  }, [id, own]);
  return Math.min(own, useSyncExternalStore(subscribeSizes, leastSize, leastSize));
}

export interface LaneLegendProps {
  /** The haplotype's name. */
  name: string;
  /** The legend column's width. */
  width: number;
  /** The lane's height: its drawing's. */
  height: number;
  /** The haplotype's bar's colour. */
  color: string;
  /** What the draw gave the legend (PangenomeTrackView pangenomeLegendOf). */
  legend?: {
    rows?: LegendRow[];
    rulers?: LaneRulers;
    more?: { key: string; hidden: number; open: boolean };
    note?: string;
    /** With the gaps shown each row is a pair, the reference's stretch
        above it (pairRow.ts): the label says what it is paired to, "to
        CHM13", and a row is taller. */
    pair?: { name: string };
  } | null;
  selected?: boolean;
  /** The user's colour for the words. */
  fontColor?: string;
  /** No room under the lane: the cell is the drawing's height. */
  flush?: boolean;
}

/** How tall the panels are together, at the least: the drawing's height and
    1 px, the cell 1 px more; `flush`, the drawing's height and the cell
    the same. */
const spanOf = (props: LaneLegendProps) => (props.flush ? props.height : props.height + 1);
const footOf = (props: LaneLegendProps) => (props.flush ? 0 : 1);

/** How tall the lane's cell is: the drawing's height and 2 px, or what the
    last panel's words need with the control and the note under them.
    `shared` is the size every lane on the page uses, once known. */
function layoutOf(props: LaneLegendProps, fit: FitOptions, shared = Infinity) {
  const { name, legend } = props;
  const rows = legend?.rows ?? [];
  const rulers = legend?.rulers;
  const more = legend?.more;
  const note = legend?.note;
  const titled = !!rulers && rows.length > 0;
  const moreText = more ? `${more.open ? "hide " : "+"}${more.hidden} ${more.hidden === 1 ? "copy" : "copies"}` : "";
  const moreW = more ? moreWidth(moreText) : 0;
  /* Beside the name when both fit the line at the smallest letters. */
  const beside = !!more && !titled && leadOf(0, true, LEGEND_MIN_SIZE) + textWidth(name, LEGEND_MIN_SIZE, true, fit) + 4 + moreW + 5 <= fit.maxW;

  /* A row's words at a size. The first default row carries the name. */
  const wordsOf = (n: number) => (size: number): LegendLine[] => {
    const row = rows[n];
    const head: LegendLine[] =
      !titled && n === 0 ? [[{ text: name, bold: true, ...(beside ? { room: 4 + moreW } : {}) }], ...(legend?.pair ? [[{ text: `to ${legend.pair.name}` }]] : [])] : [];
    return [
      ...head,
      ...rangeLines(row.contig, row.own[0], row.own[1], size, fit, head.length),
      ...(row.reverse ? [[{ text: "reverse", dim: true }]] : []),
      /* A line of pieces: how many more are on screen (rowsShown.ts). */
      ...(row.pieces ? [[{ text: `and ${row.pieces} more piece${row.pieces === 1 ? "" : "s"}`, dim: true }]] : []),
    ];
  };

  const last = rows.length - 1;
  /* What sits under the last panel's words. */
  const under = (more && !titled && !beside ? MORE_ROOM : 0) + (note ? NOTE_ROOM : 0);
  const topOf = (n: number) => rows[n].top;
  /* A row's panel is as tall as the row; the last runs to the cell's foot. */
  const span = spanOf(props);
  const roomOf = (n: number) => (n === last ? span - topOf(n) : rowHeightOf(!!legend?.pair));
  /* One size for every row of the lane: the largest that fits them all. */
  const best = rows.length ? Math.min(...rows.map((_, n) => fillSize(wordsOf(n), roomOf(n) - (n === last ? under : 0) - 4, fit))) : LEGEND_MAX_SIZE;
  const size = Math.max(LEGEND_MIN_SIZE, Math.min(best, shared));
  /* The last panel, taller where its words, the control and the note
     need it: a pixel over the words and one under. */
  const need = rows.length ? tallOf(wordsOf(last)(size).length, size) + under + 2 : 0;
  const lastTall = rows.length ? Math.max(roomOf(last), need) : span;
  const cell = (rows.length ? topOf(last) + lastTall : span) + footOf(props);
  return { rows, rulers, more, note, titled, moreText, moreW, beside, wordsOf, last, under, topOf, roomOf, best, size, lastTall, cell };
}

export default function LaneLegend(props: LaneLegendProps) {
  const { name, width, height, color, selected, fontColor } = props;
  /* The row whose panel, pin or mark is under the pointer. */
  const [hot, setHot] = useState<number | null>(null);
  const fit: FitOptions = { maxW: width - 2 * LEGEND_INSET, led: true, unit: monoUnit(), measure: legendMeasure() };
  /* This lane's own best size, then the page's. */
  const shared = useSharedSize(layoutOf(props, fit).best);
  /* The room the words need under the drawing, which the lane's bars take
     so they reach the track's foot (laneFoot.ts; the user, 2026-12-08: "in
     pb increase the bar height till it reach the bottom"). */
  const room = props.flush && height > 0 ? layoutOf(props, fit, shared).cell - height : 0;
  useLayoutEffect(() => {
    setLaneFoot(name, room);
  }, [name, room]);
  useLayoutEffect(() => () => setLaneFoot(name, 0), [name]);
  if (!(height > 0)) return null;
  const { rows, rulers, more, note, titled, moreText, beside, wordsOf, last, under, topOf, roomOf, size, lastTall, cell } = layoutOf(props, fit, shared);
  const ring = blockRing(color);
  const orb = blockTone(color);
  const glass = { width, tone: color, ring, selected, color: fontColor };

  const moreButton = (style: React.CSSProperties) =>
    more ? (
      <button
        type="button"
        className={`LegendPanel-more TrackHeader-more${more.open ? " TrackHeader-more-open" : ""}`}
        data-hidden={more.hidden}
        style={style}
        title={
          more.open
            ? `Every row of ${name} is shown. Click to hide the ${more.hidden === 1 ? "copy: the row that spans" : `${more.hidden} copies: the rows that span`} only reference another row spans.`
            : `${name} reads some of this reference more than once here. ${more.hidden === 1 ? "One copy is hidden: a row that spans" : `${more.hidden} copies are hidden: rows that each span`} only reference a drawn row spans. A copy may be partial, or lie on another contig. Click to show every row, and where each lies in its own sequence.`
        }
        onMouseDown={(event) => event.stopPropagation()}
        onPointerDown={(event) => event.stopPropagation()}
        onClick={(event) => {
          event.stopPropagation();
          toggleRows(more.key);
        }}
      >
        {moreText}
      </button>
    ) : null;
  const noteLine = note ? (
    <span className="TrackLegend-note LegendPanel-note" style={{ bottom: 2 }} title={note}>
      {noteWords(note, width)}
    </span>
  ) : null;

  /* A haplotype with no row here, or past the size limit: its name. */
  if (!rows.length) {
    const span = spanOf(props);
    const placed = placeWords(() => [[{ text: name, bold: true }]], span, { ...fit, size: Math.min(size, fillSize(() => [[{ text: name, bold: true }]], span - 4, fit)) });
    return (
      <div className="TrackLegend-wrap LaneLegend" style={{ width, height: cell }}>
        <span className="TrackLegend-label LegendPanel-read">{name}</span>
        <LegendPanel {...glass} height={span} top={0} title={name}>
          <span aria-hidden="true">
            <LegendWords placed={placed} orb={orb} />
          </span>
          {noteLine}
        </LegendPanel>
      </div>
    );
  }

  /* Each ruler's title: a panel as tall as the ruler's band. */
  const titles = titled
    ? rulers!.rulers.map((one, k) => {
        const lines = (): LegendLine[] => [[{ text: name, bold: true }], ...(rulers!.nameContigs ? [[{ text: one.contig }]] : []), [{ text: one.count }]];
        const room = k === 0 && more ? TITLE_ROOM : 0;
        const placed = placeWords(lines, RULER_H, { ...fit, under: room });
        return (
          <LegendPanel
            key={`title ${one.contig}`}
            {...glass}
            className="TrackHeader-title"
            height={RULER_H}
            top={one.top}
            title={`${name} reads some of this reference more than once here${rulers!.nameContigs ? `, on ${one.contig}` : ""}: ${one.count}. The ruler shows where each row on screen lies on its linear path (its own sequence along its contig).`}
          >
            <span aria-hidden="true">
              <LegendWords placed={placed} orb={orb} />
            </span>
            {/* Read, not seen: the title's words on one line. */}
            <span className="LegendPanel-read">
              {name} {rulers!.nameContigs ? `· ${one.contig} ` : ""}· {one.count}
            </span>
            {k === 0 ? moreButton({ left: LEGEND_INSET + LEGEND_PAD - 2, top: placed.top + placed.height + 3 }) : null}
          </LegendPanel>
        );
      })
    : null;

  const pinned = rows.some((row) => row.pin !== undefined);
  const panels = rows.map((row, n) => {
    const tall = n === last ? lastTall : roomOf(n);
    const foot = n === last ? under : 0;
    const placed: Placed = placeWords(wordsOf(n), tall, { ...fit, under: foot, size });
    const first = !titled && n === 0;
    const classes = ["TrackLegend-row", row.dim ? "TrackLegend-row-dim LegendPanel-dimmed" : "", first ? "TrackLegend-row-head" : "", titled && hot === n ? "TrackLegend-row-hot" : ""].filter(Boolean).join(" ");
    return (
      <LegendPanel
        key={n}
        {...glass}
        className={classes}
        height={tall}
        top={topOf(n)}
        title={row.title}
        dataRegion={row.lines.join("")}
        hot={titled && hot === n}
        onMouseEnter={titled ? () => setHot(n) : undefined}
        onMouseLeave={titled ? () => setHot(null) : undefined}
      >
        <span aria-hidden="true">
          <LegendWords
            placed={placed}
            orb={first ? orb : undefined}
            pin={titled && row.pin !== undefined ? { n: row.pin, color, ring } : undefined}
            /* A row with no number, in a lane with numbered rows, starts where they do. */
            led={first || (titled && pinned)}
          />
        </span>
        {first && beside ? moreButton({ right: 4, top: placed.top + 1 + (lineOf(placed.size) - MORE_H) / 2 }) : null}
        {n === last && more && !titled && !beside ? moreButton({ left: LEGEND_INSET + LEGEND_PAD - 2, top: placed.top + placed.height }) : null}
        {n === last ? noteLine : null}
      </LegendPanel>
    );
  });

  return (
    <div className="TrackLegend-wrap LaneLegend" style={{ width, height: cell }}>
      <span className="TrackLegend-label LegendPanel-read">{name}</span>
      {titles}
      {panels}
      {titled ? (
        /* The rulers, over the data at the column's right: they do not pan. */
        <div className="LaneLegend-rulers" style={{ left: width, width: rulers!.width, height: rulers!.height }}>
          <CopyRulers rulers={rulers!} color={color} name={name} hot={hot} onHot={setHot} />
        </div>
      ) : null}
    </div>
  );
}
