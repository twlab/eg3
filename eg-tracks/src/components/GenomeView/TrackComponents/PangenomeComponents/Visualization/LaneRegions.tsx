import React from "react";

import { toneGlass } from "../../commonComponents/LegendPanel";
import { MARK_BAND } from "./BarCanvas";
import { blockRing } from "./blockColor";
import type { LegendRow } from "./legendRows";
import { toggleRows } from "./rowsShown";

import "./LaneLabels.css";

/* ══════════════════════════════════════════════════════════════════════════
   A haplotype's region on screen, beside the legend column (the user,
   2026-12-08: "First in pb only, move the viewregion coordinate to the last
   style to the top right of the legend").

   The lane's panel in the column (LaneLegend.tsx) says whose it is. Each
   row's region on screen (its contig and its own coordinates, and how many
   more pieces its line has) is a small solid label just right of the
   column, in the white band at the top of the row, in the look the labels
   had when the legend was inside the drawing (LaneLabels.css), its words
   not bold, dark (the user, the same night: "can you make the hap region
   font darker easier to read?"). After the first row's region, left to
   right: the haplotype's control "+N copies" ("make the +n copies after the
   hap region"; in its panel until then), then the loading chip, or once
   loaded "counting sites" while the sites are counted (TrackFactory.tsx),
   as the chips came after the label then. How many more fragments its line
   has is in the region's words, "+N fragments" (the user: "for the and m+
   more piece to +n fragments, move that back with the hap view region
   header"; a chip of its own for some hours). The region's words black and
   bold ("make hap region font darker, still too hard to read"). The labels stay
   put on a pan, as the column does, and follow the window, as the legend's
   rows do.

   The test tools read LaneRegion, with data-region the same as its row
   panel's; TrackHeader-more, with data-hidden.
   ══════════════════════════════════════════════════════════════════════════ */

/** A label's height: it fits the white band above the bar (LaneLabels.tsx). */
const LABEL_H = 11;

export interface LaneRegionsProps {
  /** The haplotype's name, for the control's words. */
  name: string;
  /** The legend's rows (PangenomeTrackView pangenomeLegendOf). */
  rows: LegendRow[];
  /** Rows the view hides by default (rowsShown.ts): the control's. */
  more?: { key: string; hidden: number; open: boolean };
  /** The haplotype's bar's colour. */
  color: string;
  /** From the track's left: just right of the column. */
  left: number;
  selected?: boolean;
  /** The user's colour for the words. */
  fontColor?: string;
  /** The loading chip, after the first row's label (or alone). */
  chip?: React.ReactNode;
}

export default function LaneRegions({ name, rows, more, color, left, selected, fontColor, chip }: LaneRegionsProps) {
  /* In the white band at a row's top, as the labels inside the drawing. */
  const topOf = (rowTop: number) => rowTop + (MARK_BAND - LABEL_H) / 2;
  const look = (dim: boolean) => ({
    className: ["LaneLabel", "LaneRegion", dim ? "LaneRegion-dim" : "", selected ? "LaneLabel-selected" : ""].filter(Boolean).join(" "),
    style: {
      ...(selected ? {} : { background: toneGlass(color), ["--lane-edge" as any]: blockRing(color) }),
      ...(fontColor ? { color: fontColor } : {}),
    } as React.CSSProperties,
  });
  /* The control that shows or hides the haplotype's other rows. */
  const control = more ? (
    <button
      type="button"
      className={`LaneRegion-more TrackHeader-more${more.open ? " TrackHeader-more-open" : ""}`}
      data-hidden={more.hidden}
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
      {`${more.open ? "hide " : "+"}${more.hidden} ${more.hidden === 1 ? "copy" : "copies"}`}
    </button>
  ) : null;
  if (!rows.length) {
    return chip || control ? (
      <div className="LaneLabel-line LaneRegions" style={{ left, top: topOf(0) }}>
        {control}
        {chip}
      </div>
    ) : null;
  }
  return (
    <>
      {rows.map((row, n) => {
        const region = row.lines.join("");
        return (
          <div key={n} className="LaneLabel-line LaneRegions" style={{ left, top: topOf(row.top) }}>
            <span {...look(row.dim)} title={row.title} data-region={region}>
              {region}
              {row.pieces ? (
                <span className="LaneRegion-fragments">
                  {" "}· +{row.pieces} fragment{row.pieces === 1 ? "" : "s"}
                </span>
              ) : null}
            </span>
            {n === 0 ? control : null}
            {n === 0 ? chip : null}
          </div>
        );
      })}
    </>
  );
}
