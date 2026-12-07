import React, { useState } from "react";

import { toneGlass } from "../../commonComponents/LegendPanel";
import { MARK_BAND } from "./BarCanvas";
import { blockRing, blockTone } from "./blockColor";
import { CopyRulers } from "./CopyRulerView";
import type { LaneRulers } from "./copyRuler";
import type { LegendRow } from "./legendRows";
import { toggleRows } from "./rowsShown";

import "../../commonComponents/LegendPanel.css";
import "./LaneLabels.css";

/* ══════════════════════════════════════════════════════════════════════════
   A haplotype's labels on its bars, in the pangenome view with its legend
   inside the drawing (PLAN-legend-inside.md, in eg3/claude-memory).

   The user, 2026-12-06: "back to where the legend is inside the bar, and
   doesn't take 120 or legend width space", and, asked where, "On the bar
   itself"; then, the same day: "For hap bar and ref walk it can be top left
   at the white space". So a label is at the top-left of the white band
   above its bar, where the insertions' marks are (BarCanvas.tsx MARK_BAND,
   12 px), not over the bar; no strip is added, so a row stays 44 px. With
   the gaps shown the band is above the row's stretch of CHM13 (its "ref
   walk"), and the label names both: "HG002#1 to CHM13".

   - The haplotype's line (the default): one label in its row's band, at
     the view's left edge: the orb, the name, "to CHM13" with the gaps
     shown, and the control "+N copies". The region on screen, the pieces
     on screen and the note ("26 deletions too small to see") are in its
     hover: the label stays short.
   - Every row shown (legend.rulers): each ruler band (CopyRulerView.tsx,
     drawn here over the data) keeps its own names; the lane's title (the
     orb, the name, "N rows", and on the first "hide N copies") at the
     band's top-left; each row a label in its band with its number, as its
     pin on the ruler, and "reverse" on a row read on the other strand; its
     region in its hover. The label under the pointer lights its row's pin
     and line on the ruler, and a pin under the pointer lights its label.

   SOLID: the column's glass in the haplotype's bar's colour (LegendPanel
   toneGlass), not see-through (the user, 2026-12-02: "i don't want the
   legend to be transparent").

   The test tools read: TrackLegend-wrap (this element; its parent's parent
   is the track), TrackLegend-label (the name, read and not seen),
   TrackLegend-row with data-region, -row-dim, -row-hot, -row-head,
   TrackHeader-pin, TrackHeader-more with data-hidden, TrackHeader-title,
   TrackLegend-note (read and not seen).
   ══════════════════════════════════════════════════════════════════════════ */

/** The room at the view's left edge. */
const EDGE = 4;
/** A label's height: it fits the white band above the bar (a row is the
    marks' band, the bar and a rule: laneLayout.ts ROW_H). */
const LABEL_H = 11;
/** A ruler band's title, down from the band's top: above the band's own
    names (CopyRulerView.tsx, the first at RULER.refY). */
const TITLE_TOP = 6;

export interface LaneLabelsProps {
  /** The haplotype's name. */
  name: string;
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
    /** With the gaps shown each row is a pair, the reference's stretch above
        its bar (pairRow.ts): the label says what it is paired to. */
    pair?: { name: string };
  } | null;
  selected?: boolean;
  /** The user's colour for the words. */
  fontColor?: string;
  /** The loading and hidden chips (TrackFactory). */
  chips?: React.ReactNode;
}

export default function LaneLabels({ name, height, color, legend, selected, fontColor, chips }: LaneLabelsProps) {
  /* The row whose label, pin or mark is under the pointer. */
  const [hot, setHot] = useState<number | null>(null);
  if (!(height > 0)) return null;
  const rows = legend?.rows ?? [];
  const rulers = legend?.rulers;
  const more = legend?.more;
  const note = legend?.note;
  const pair = legend?.pair;
  const titled = !!rulers && rows.length > 0;
  const ring = blockRing(color);
  const orb = blockTone(color);
  /* Where a row's label goes: in the white band at the row's top, above the
     bar (and above its stretch of CHM13 with the gaps shown). */
  const labelTop = (rowTop: number) => rowTop + (MARK_BAND - LABEL_H) / 2;
  const look = (extra: string) => ({
    className: ["LaneLabel", selected ? "LaneLabel-selected" : "", extra].filter(Boolean).join(" "),
    style: {
      ...(selected ? {} : { background: toneGlass(color), ["--lane-edge" as any]: ring }),
      ...(fontColor ? { color: fontColor } : {}),
    } as React.CSSProperties,
  });

  const moreButton = more ? (
    <button
      type="button"
      className={`LaneLabel-more TrackHeader-more${more.open ? " TrackHeader-more-open" : ""}`}
      data-hidden={more.hidden}
      title={
        more.open
          ? `Every row of ${name} is shown. Click to hide the ${more.hidden === 1 ? "copy: the row that spans" : `${more.hidden} copies: the rows that span`} only reference another row spans.`
          : `${name} reads some of this reference more than once here. ${more.hidden === 1 ? "One copy is hidden: a row that spans" : `${more.hidden} copies are hidden: rows that each span`} only reference a drawn row spans. A copy may be partial, or lie on another contig. Click to show every row, and where each lies on its linear path.`
      }
      onMouseDown={(event) => event.stopPropagation()}
      onPointerDown={(event) => event.stopPropagation()}
      onClick={(event) => {
        event.stopPropagation();
        toggleRows(more.key);
      }}
    >
      {`${more.open ? "hide " : "+"}${more.hidden} ${more.hidden === 1 ? "copy" : "copies"}`}
    </button>
  ) : null;
  /* The loading and hidden chips stand beside the label, not inside it, as on
     every other track (TrackHeader.tsx's line; the user, 2026-12-06: "for
     the haps its connected to the name, disconnect them to make it
     consistent"). The line is where the label was; the label keeps its look. */
  const withChips = (key: React.Key, top: number, label: React.ReactNode) => (
    <div key={key} className="LaneLabel-line" style={{ left: EDGE, top }}>
      {label}
      {chips}
    </div>
  );
  const orbDot = <span className="LaneLabel-orb" style={{ ["--orb" as any]: orb }} />;
  const nameWords = (
    <>
      <span className="LaneLabel-name">{name}</span>
      {pair ? (
        <span className="LaneLabel-to">
          to <span className="LaneLabel-ref">{pair.name}</span>
        </span>
      ) : null}
    </>
  );
  /* A label's hover: what it names, its region, the pieces or the row, and
     the note. */
  const hoverOf = (row: LegendRow | undefined, head: boolean) =>
    [
      head ? `${name}${pair ? ` to ${pair.name}` : ""}` : null,
      row ? `${row.pin !== undefined ? `row ${row.pin}: ` : ""}${row.lines.join("")}${row.reverse ? " · read on the other strand" : ""}` : null,
      row?.title,
      head && note ? note : null,
    ]
      .filter(Boolean)
      .join("\n");

  let labels: React.ReactNode;
  if (!rows.length) {
    /* No row here: the name where the lane's one row would be. */
    const one = look("TrackLegend-row TrackLegend-row-head");
    labels = withChips(
      "head",
      labelTop(0),
      <div {...one} title={hoverOf(undefined, true)}>
        {orbDot}
        {nameWords}
        {moreButton}
      </div>,
    );
  } else if (!titled) {
    /* The haplotype's line: its label in the first row's band; a further
       row (none since the line of pieces, 2026-12-04, but kept) its own. */
    labels = rows.map((row, n) => {
      const one = look(["TrackLegend-row", n === 0 ? "TrackLegend-row-head" : "", row.dim ? "TrackLegend-row-dim" : ""].filter(Boolean).join(" "));
      const words = (
        <>
          {n === 0 ? orbDot : null}
          {n === 0 ? nameWords : <span className="LaneLabel-name">{name}</span>}
          {row.reverse ? <span className="LaneLabel-tag">reverse</span> : null}
          {n === 0 ? moreButton : null}
        </>
      );
      if (n === 0) {
        return withChips(
          n,
          labelTop(row.top),
          <div {...one} title={hoverOf(row, true)} data-region={row.lines.join("")}>
            {words}
          </div>,
        );
      }
      return (
        <div key={n} {...one} style={{ ...one.style, left: EDGE, top: labelTop(row.top) }} title={hoverOf(row, false)} data-region={row.lines.join("")}>
          {words}
        </div>
      );
    });
  } else {
    /* Every row shown: a title on each ruler band, a numbered label in each
       row's band. */
    const titles = rulers!.rulers.map((ruler, k) => {
      const one = look("TrackHeader-title");
      const title = (
        <div
          key={`title ${ruler.contig}`}
          {...one}
          style={k === 0 ? one.style : { ...one.style, left: EDGE, top: ruler.top + TITLE_TOP }}
          title={`${name} reads some of this reference more than once here${rulers!.nameContigs ? `, on ${ruler.contig}` : ""}: ${ruler.count}. The ruler shows where each row on screen lies on its linear path (its own sequence along its contig).${k === 0 && note ? `\n${note}` : ""}`}
        >
          {orbDot}
          {nameWords}
          <span className="LaneLabel-count">
            {rulers!.nameContigs ? `· ${ruler.contig} ` : ""}· {ruler.count}
          </span>
          {k === 0 ? moreButton : null}
        </div>
      );
      return k === 0 ? withChips(`title ${ruler.contig}`, ruler.top + TITLE_TOP, title) : title;
    });
    const rowLabels = rows.map((row, n) => {
      const one = look(["TrackLegend-row", row.dim ? "TrackLegend-row-dim" : "", hot === n ? "TrackLegend-row-hot LaneLabel-hot" : ""].filter(Boolean).join(" "));
      return (
        <div
          key={n}
          {...one}
          style={{ ...one.style, left: EDGE, top: labelTop(row.top) }}
          title={hoverOf(row, false)}
          data-region={row.lines.join("")}
          onMouseEnter={() => setHot(n)}
          onMouseLeave={() => setHot(null)}
        >
          {row.pin !== undefined ? (
            <span className="LaneLabel-pin TrackHeader-pin" style={{ backgroundColor: color, borderColor: ring }}>
              {row.pin}
            </span>
          ) : (
            orbDot
          )}
          {row.reverse ? <span className="LaneLabel-tag">reverse</span> : null}
        </div>
      );
    });
    labels = (
      <>
        {/* The rulers, over the data: they do not pan. */}
        <div className="LaneLabels-rulers" style={{ width: rulers!.width, height: rulers!.height }}>
          <CopyRulers rulers={rulers!} color={color} name={name} hot={hot} onHot={setHot} />
        </div>
        {titles}
        {rowLabels}
      </>
    );
  }

  return (
    <div className="TrackLegend-wrap LaneLabels">
      {/* Read, not seen: the name and the note, as the test tools find them. */}
      <span className="TrackLegend-label LegendPanel-read">{name}</span>
      {note ? <span className="TrackLegend-note LegendPanel-read">{note}</span> : null}
      {labels}
    </div>
  );
}
