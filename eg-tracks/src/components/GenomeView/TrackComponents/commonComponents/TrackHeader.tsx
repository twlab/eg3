import React, { useLayoutEffect, useRef, useState } from "react";

import TrackModel from "../../../../models/TrackModel";
import LinearDrawingModel from "../../../../models/LinearDrawingModel";
import NavigationContext from "../../../../models/NavigationContext";
import { BASE_COLORS, Sequence } from "../GenomeAlignComponents/Sequence";
import { TranslatableG } from "../geneAnnotationTrackComponents/TranslatableG";
import { drawLegendAxis } from "./TrackLegend";
import type { LegendAxisProps } from "./TrackLegend";
import { toneGlass } from "./LegendPanel";

import "./TrackHeader.css";

/* ══════════════════════════════════════════════════════════════════════════
   A track's legend inside its drawing, in the pangenome view
   (PLAN-legend-inside.md, in eg3/claude-memory; the user, 2026-12-06: "back
   to where the legend is inside the bar, and doesn't take 120 or legend
   width space").

   The other views give each track a box in a column on the left, 120 px by
   default. The pangenome view has none: the drawing starts at the left
   edge, and each track's name is a small label over its top-left corner,
   as UCSC writes a track's name over the track. It stays at the view's
   left edge on a pan (TrackFactory's slot, 0 px wide and sticky). What the
   column held moves here:
   - the track's name, with an orb where the colour says something (the
     reference's blue; a haplotype's own track, its haplotype's);
   - the ruler's chromosome, and the bases' colours once bases show; with
     the gaps shown "CHM13" before it, as no CHM13 bar is drawn then;
   - a value track's y-axis, at the data's left edge, taking no width: a
     white ground behind each number and one behind the axis line, the
     data seen between them (the user, 2026-12-06: "The axis shouldn't take
     any width either, it should have the white background for the range
     and axis"; until then it stood on a 32 px strip); the name just after
     the axis line;
   - the loading and "items hidden" chips after the label.
   A haplotype's lane has its labels on its bars instead (LaneLabels.tsx).

   The labels are SOLID: the column's look (a soft fade, a thin edge), not
   glass the data shows through (the user, 2026-12-02: "i don't want the
   legend to be transparent, its confusing to user for them to view
   especially when they are looking for small detailed").

   This came back on 2026-12-06 from commit 281f8e6a, where it was the
   pangenome view's legend from 2026-11-14 to 2026-12-02, with a
   haplotype's rows in a strip above each bar.

   The test tools read the classes TrackLegend-wrap, -label, -chrLabel,
   -subLabels, -note; the wrap's parent's parent is the track.
   ══════════════════════════════════════════════════════════════════════════ */

/** The room at the track's left. */
const EDGE = 4;
/** The axis's grounds (the mock of 2026-12-02: tight round each element,
    a little round at the corners, nearly oval): room round a number, the
    corners' radius, and the axis line's ground, the bracket drawn this wide
    under it. */
const NUM_PAD_X = 3;
const NUM_PAD_Y = 1;
const NUM_ROUND = 5;
const LINE_GROUND = 7;
/** The axis's leftmost ground, from the track's left edge. */
const AXIS_LEFT = 2;
/** Where the axis line stands, from the track's left edge: one place for
    every track, with room at its left for a number of five characters
    ("-55.5", "1.23k"). Until 2026-12-08 the line stood as far left as its
    own numbers let it, so the name after it moved from track to track, and
    again whenever a pan changed a number's width (the user: "i want the
    axis shifted enough so it doesn't keep pushing the legend"). Only a
    wider number still moves its own line, and its name, right. */
const AXIS_LINE = 40;
/** The label's top: 1 px down, so it fits a 16 px CHM13 bar. The label is
    11 px tall, as a haplotype's is (TrackHeader.css). */
const LINE_TOP = 1;

interface TrackHeaderProps {
  trackModel: TrackModel;
  /** What the track's draw gave its legend (TrackFactory's `legend`): the
      props the column's TrackLegend is given. */
  legend: any;
  /** The legend's height, as TrackFactory works it out for the column. */
  height: number;
  /** The track's name. */
  label: string;
  /** The user's colour for the legend's words (options.legendFontColor). */
  fontColor?: string;
  /** An orb before the name, in this colour. */
  orb?: string;
  /** The name's colour: the reference's blue on CHM13's own row. */
  ink?: string;
  /** A haplotype's own track: its label is glass in the haplotype's bar's
      colour, edged in `ring`, as the haplotype's own label is. */
  tone?: string;
  ring?: string;
  /** Words before the ruler's chromosome: "CHM13" with the gaps shown. */
  over?: string;
  /** The pangenome's own tracks: drawn on the view's light ground in both
      themes, so their labels stay light. */
  light?: boolean;
  /** CHM13's own row: the label lets the pointer through to the bar,
      which has a card for every node (and the tests hover it there). */
  passThrough?: boolean;
  /** The loading and hidden chips, as TrackFactory makes them. */
  chips?: React.ReactNode;
}

/** The ruler's key: the chromosome on screen (two joined by a dash when
    the region spans them; gaps left out), and whether a base is wide
    enough to be drawn as its letter, which is when the bases' colours
    help. As TrackLegend works it out for the column. */
function rulerKeyOf(legend: any): { chrom: string; bases: boolean } | null {
  const region = legend?.trackViewRegion;
  const selected = legend?.selectedRegion;
  if (!region || !selected) return null;
  const bases =
    new LinearDrawingModel(region, legend.trackWidth).basesToXWidth(1) >
    Sequence.MIN_X_WIDTH_PER_BASE;
  const names: string[] = selected
    .getFeatureSegments()
    /* A gap by what it is, not by its name: the pangenome's own gaps are
       named for their size ("1 bp gap"), and one at the view's left edge
       was written as the chromosome, "1 bp gap–chr6". */
    .filter((s: any) => s && !NavigationContext.isGapFeature(s.feature))
    .map((s: any) => s.feature.getName());
  const ends = [names[0], names[names.length - 1]].filter(
    (name, i, all) => name && all.indexOf(name) === i,
  );
  return { chrom: ends.join("–"), bases };
}

/** A y-axis at the data's left edge, taking no width: the column's axis
    (drawLegendAxis), drawn the same, with a white ground behind each number
    and one behind the axis line, the bracket drawn wide under it; the data
    shows between them. Its line at AXIS_LINE, further right only for a
    number too wide for that: `onRight` is told where its line's ground
    ends, for the name. */
function HeaderAxis({
  top,
  axis,
  onRight,
}: {
  top: number;
  axis: LegendAxisProps;
  onRight?: (x: number) => void;
}) {
  const gRef = useRef<SVGGElement | null>(null);
  /* Where the axis line is, from the track's left edge. */
  const [lineX, setLineX] = useState(AXIS_LINE);
  useLayoutEffect(() => {
    const g = gRef.current;
    drawLegendAxis(g, axis);
    if (!g) return;
    const NS = "http://www.w3.org/2000/svg";
    /* The leftmost ground, from the line (the numbers are left of it). */
    let left = -LINE_GROUND / 2;
    for (const text of Array.from(g.querySelectorAll("text"))) {
      if (!(text.textContent ?? "").trim()) continue;
      const b = (text as SVGTextElement).getBBox();
      if (!(b.width > 0)) continue;
      const tall = b.height + 2 * NUM_PAD_Y;
      const ground = document.createElementNS(NS, "rect");
      ground.setAttribute("class", "TrackHeader-num-ground");
      ground.setAttribute("x", String(b.x - NUM_PAD_X));
      ground.setAttribute("y", String(b.y - NUM_PAD_Y));
      ground.setAttribute("width", String(b.width + 2 * NUM_PAD_X));
      ground.setAttribute("height", String(tall));
      ground.setAttribute("rx", String(Math.min(NUM_ROUND, tall / 2)));
      text.parentNode?.insertBefore(ground, text);
      left = Math.min(left, b.x - NUM_PAD_X);
    }
    /* The axis's line: drawLegendAxis gives its paths the class svg-line-bg
       in place of d3's "domain". */
    for (const path of Array.from(g.querySelectorAll("path"))) {
      const ground = path.cloneNode(false) as SVGPathElement;
      ground.setAttribute("class", "TrackHeader-line-ground");
      path.parentNode?.insertBefore(ground, path);
      left = Math.min(left, (path as SVGPathElement).getBBox().x - LINE_GROUND / 2);
    }
    setLineX(Math.max(AXIS_LINE, AXIS_LEFT - left));
  }, [
    axis.axisScale,
    axis.axisScaleReverse,
    axis.height,
    axis.hideFirstAxisLabel,
    axis.noShiftFirstAxisLabel,
  ]);
  useLayoutEffect(() => {
    onRight?.(lineX + LINE_GROUND / 2);
  }, [lineX, onRight]);
  const tall = axis.axisScaleReverse ? axis.height * 0.5 : axis.height;
  return (
    <svg
      className="TrackHeader-axis"
      width={lineX + LINE_GROUND}
      height={tall}
      style={{ top }}
      aria-hidden="true"
    >
      <TranslatableG
        innerRef={(node) => {
          gRef.current = node;
        }}
        x={lineX}
      />
    </svg>
  );
}

export default function TrackHeader({
  trackModel,
  legend,
  height,
  label,
  fontColor,
  orb,
  ink,
  tone,
  ring,
  over,
  light,
  passThrough,
  chips,
}: TrackHeaderProps) {
  /* Where the axis's line's ground ends, once drawn: the name follows it. */
  const [axisRight, setAxisRight] = useState<number | null>(null);
  const note: string | undefined = legend?.note;
  const isRuler = trackModel.type === "ruler";
  const ruler = isRuler ? rulerKeyOf(legend) : null;
  const name = isRuler
    ? ""
    : trackModel?.options?.label
      ? trackModel.options.label
      : label || "";

  /* A matplot's or a dynamic track's own tracks, each in its colour. */
  const subTracks =
    trackModel.type in { matplot: "", dynamic: "", dynamicbed: "" } &&
    trackModel.tracks?.length
      ? trackModel.tracks.map((track: any) => ({
          name: track?.label || track?.options?.label || track?.name || "",
          color: track?.options?.color || "blue",
        }))
      : [];

  /* The y-axis, and methylc's second one for its other strand under it,
     given what the column's two TrackLegends are given (TrackFactory). */
  const axes: Array<{ top: number; axis: LegendAxisProps }> = [];
  if (legend?.axisScale && height > 0) {
    axes.push({
      top: 0,
      axis: {
        height,
        axisScale: legend.axisScale,
        noShiftFirstAxisLabel: legend.noShiftFirstAxisLabel,
      },
    });
  }
  const reverse = legend?.reverseStrandLegendProps;
  if (reverse?.axisScale && reverse.height > 0) {
    axes.push({
      /* Under the first, as the column stacked their boxes: methylc's own
         box takes its height and no more (TrackLegend.tsx). */
      top: height + (trackModel.type === "methylc" ? 0 : 2),
      axis: {
        height: reverse.height,
        axisScale: reverse.axisScale,
        axisScaleReverse: reverse.axisScaleReverse,
        hideFirstAxisLabel: reverse.hideFirstAxisLabel,
        noShiftFirstAxisLabel: reverse.noShiftFirstAxisLabel,
      },
    });
  }
  const left = axes.length
    ? (axisRight ?? AXIS_LINE + LINE_GROUND / 2) + 2
    : EDGE;
  const hasLabel = !!(name || over || ruler?.chrom || subTracks.length || note);
  /* A track drawn 0 px tall has no label: CHM13's own row with the gaps
     shown, which each row's pair stands in for (its label would lie over
     the first haplotype's). */
  if (!(height > 0)) return null;

  const title = [
    isRuler ? `Ruler${over ? `: ${over}` : ""}` : name,
    ruler?.chrom,
    ...subTracks.map((track) => track.name),
    note,
  ]
    .filter(Boolean)
    .join("\n");
  const glass = [
    "TrackHeader-glass",
    "TrackHeader-label",
    tone && !trackModel.isSelected ? "TrackHeader-toned" : "",
    passThrough ? "TrackHeader-pass" : "",
    trackModel.isSelected ? "TrackHeader-selected" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <div
      className={`TrackHeader TrackLegend-wrap${light ? " TrackHeader-light" : ""}`}
    >
      {axes.map((one, i) => (
        <HeaderAxis
          key={i}
          top={one.top}
          axis={one.axis}
          onRight={i === 0 ? setAxisRight : undefined}
        />
      ))}
      <div className="TrackHeader-line" style={{ left, top: LINE_TOP }}>
        {hasLabel && (
          <div
            className={glass}
            title={title}
            style={{
              ...(fontColor ? { color: fontColor } : {}),
              ...(tone && !trackModel.isSelected
                ? {
                    background: toneGlass(tone),
                    ["--th-edge" as any]: ring ?? tone,
                  }
                : {}),
            }}
          >
            {orb && (
              <span
                className="TrackHeader-orb"
                style={{ ["--orb" as any]: orb }}
              />
            )}
            {isRuler && over && <span className="TrackHeader-over">{over}</span>}
            {name && (
              <span
                className="TrackLegend-label"
                style={ink && !fontColor ? { color: ink } : undefined}
              >
                {name}
              </span>
            )}
            {ruler?.chrom && (
              <span className="TrackLegend-chrLabel">{ruler.chrom}</span>
            )}
            {ruler?.bases && (
              <span className="TrackHeader-bases" aria-hidden="true">
                {Object.entries(BASE_COLORS).map(([base, color]) => (
                  <span key={base} style={{ backgroundColor: color }}>
                    {base}
                  </span>
                ))}
              </span>
            )}
            {subTracks.length > 0 && (
              <span className="TrackLegend-subLabels">
                {subTracks.map((track, i) => (
                  <span key={i} style={{ color: track.color }}>
                    {track.name}
                  </span>
                ))}
              </span>
            )}
            {note && <span className="TrackLegend-note">{note}</span>}
          </div>
        )}
        {chips}
      </div>
    </div>
  );
}
