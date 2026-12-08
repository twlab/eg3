import React from "react";

import {
  CHIP_PAD,
  LEGEND_INSET,
  LEGEND_MIN_SIZE,
  LEGEND_PAD,
  MONO_UNIT,
  leadOf,
  lineOf,
} from "./legendFit";
import type { FitOptions, LegendLine, Placed } from "./legendFit";

import "./LegendPanel.css";

/* ══════════════════════════════════════════════════════════════════════════
   A track's legend as one glass panel (PLAN-tracks-gaps.md stage 2, in
   eg3/claude-memory; the mock diagrams/tracks-mock).

   The legend column is solid and beside the data, never over it. Each
   track's cell of it is one panel: a soft fade from top to foot, a thin
   light edge, the words from its top in the page's own font at x-small, as
   the original legend's (legendFit.ts; monospace words filling the panel
   from 2026-12-02 to 2026-12-08). White glass for
   a track; in the pangenome view a haplotype's panel, and its tracks'
   panels, are glass in the haplotype's bar's colour, a little lighter than
   the bar.

   The edge is a CSS outline drawn inside the box, never a border: the
   cell's width is the legend's width exactly, so the data's left edge does
   not move (the user, 2026-12-02).
   ══════════════════════════════════════════════════════════════════════════ */

/** The words' face: the page's own (eg-browser index.css), which the
    original legend's label took (the user, 2026-12-08: "change the font and
    font size back to the original"). LegendPanel.css says the same. Until
    then the mock's monospace, Consolas. Not monospace: a line's width is
    measured (legendMeasure). */
export const LEGEND_FACE = "-apple-system, BlinkMacSystemFont, sans-serif";

let measuring: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** How wide words are in the legend's face at a size, bold or not, as this
    page draws them; nothing off a page (the tests), where legendFit counts
    monospace letters. */
export function legendMeasure(): FitOptions["measure"] {
  if (typeof document === "undefined") return undefined;
  if (measuring === undefined) {
    try {
      measuring = document.createElement("canvas").getContext("2d");
    } catch {
      measuring = null;
    }
  }
  const ctx = measuring;
  if (!ctx) return undefined;
  return (text, size, bold) => {
    const key = `${bold ? "b" : "n"}${size}|${text}`;
    let width = widths.get(key);
    if (width === undefined) {
      ctx.font = `${bold ? "700 " : "400 "}${size}px ${LEGEND_FACE}`;
      width = ctx.measureText(text).width;
      /* A pan writes new ranges: the list is let go of now and then. */
      if (widths.size > 4000) widths.clear();
      widths.set(key, width);
    }
    return width;
  };
}

let measured: number | null = null;
/** How wide a letter of the legend's face is, per pixel of font size, on
    this page. */
export function monoUnit(): number {
  if (measured !== null) return measured;
  if (typeof document === "undefined") return MONO_UNIT;
  try {
    const ctx = document.createElement("canvas").getContext("2d");
    if (!ctx) return MONO_UNIT;
    ctx.font = `100px ${LEGEND_FACE}`;
    const width = ctx.measureText("0").width / 100;
    measured = width > 0.3 && width < 0.9 ? width : MONO_UNIT;
  } catch {
    measured = MONO_UNIT;
  }
  return measured;
}

const channel = (hex: string, at: number) => parseInt(hex.slice(at, at + 2), 16);
/** A colour let towards white: `part` of it kept. */
export function letTowardsWhite(hex: string, part: number): string {
  if (!/^#[0-9a-f]{6}$/i.test(hex)) return hex;
  return `rgb(${[1, 3, 5].map((at) => Math.round(255 - (255 - channel(hex, at)) * part)).join(", ")})`;
}
/** A haplotype's glass: its bar's colour, a quarter of it at the top and
    two thirds at the foot. */
export const toneGlass = (color: string) =>
  `linear-gradient(${letTowardsWhite(color, 0.25)}, ${letTowardsWhite(color, 0.65)})`;

export interface LegendPanelProps {
  width: number;
  height: number;
  /** From the top of what holds it, when it is one of several panels. */
  top?: number;
  /** A haplotype's bar's colour: the glass is that colour. */
  tone?: string;
  /** The edge's colour on a toned panel. */
  ring?: string;
  /** The track is selected. */
  selected?: boolean;
  /** Under the pointer's row, in a lane with rulers. */
  hot?: boolean;
  /** The words' colour, when the user chose one. */
  color?: string;
  className?: string;
  title?: string;
  style?: React.CSSProperties;
  children?: React.ReactNode;
  onMouseEnter?: () => void;
  onMouseLeave?: () => void;
  dataRegion?: string;
}

/** One panel: the whole of a track's cell, or of a row's. */
export function LegendPanel({
  width,
  height,
  top,
  tone,
  ring,
  selected,
  hot,
  color,
  className,
  title,
  style,
  children,
  onMouseEnter,
  onMouseLeave,
  dataRegion,
}: LegendPanelProps) {
  const classes = [
    "LegendPanel",
    tone ? "LegendPanel-toned" : "",
    selected ? "LegendPanel-selected" : "",
    hot ? "LegendPanel-hot" : "",
    className ?? "",
  ]
    .filter(Boolean)
    .join(" ");
  return (
    <div
      className={classes}
      title={title}
      data-region={dataRegion}
      onMouseEnter={onMouseEnter}
      onMouseLeave={onMouseLeave}
      style={{
        width,
        height,
        ...(top !== undefined ? { position: "absolute", left: 0, top } : {}),
        ...(tone && !selected
          ? {
              background: toneGlass(tone),
              ["--legend-edge" as any]: ring ?? tone,
            }
          : {}),
        ...(color ? { color } : {}),
        ...style,
      }}
    >
      {children}
    </div>
  );
}

export interface LegendWordsProps {
  placed: Placed;
  /** An orb in this colour leads the first line. */
  orb?: string;
  /** A numbered pin leads the first line: its number and its colours. */
  pin?: { n: number; color: string; ring: string };
  /** Wraps the bold pieces of the first line: the track's name, which the
      test tools read as the legend's label. */
  labelClass?: string;
  /** Wraps every line but the name's. */
  restClass?: string;
  /** Whether the first line keeps the lead's room; an orb or a pin does by
      itself. A row with no number among numbered rows starts where they
      do. */
  led?: boolean;
}

/** A panel's words, placed line by line as legendFit placed them. */
export function LegendWords({ placed, orb, pin, labelClass, restClass, led: keepLead }: LegendWordsProps) {
  const { size, lines, top } = placed;
  const led = keepLead ?? !!(orb || pin);
  const tall = lineOf(size);
  const k = size / LEGEND_MIN_SIZE;
  const piece = (one: LegendLine[number], key: number, n: number) => {
    const classes = [
      one.bold ? "LegendPanel-bold" : "",
      one.dim ? "LegendPanel-dim" : "",
      one.chip ? "LegendPanel-chip" : "",
      n === 0 && one.bold && !one.chip && labelClass ? labelClass : "",
    ]
      .filter(Boolean)
      .join(" ");
    return (
      <span
        key={key}
        className={classes || undefined}
        style={{
          ...(one.color ? { color: one.color } : {}),
          ...(one.chip ? { padding: `0 ${CHIP_PAD / 2}px` } : {}),
          ...(one.room ? { marginRight: one.room } : {}),
        }}
      >
        {one.text}
      </span>
    );
  };
  return (
    <>
      {pin ? (
        <span
          className="LegendPanel-pin TrackHeader-pin"
          style={{
            left: LEGEND_INSET + 3.5,
            top: top + 1 + (tall - 11) / 2,
            backgroundColor: pin.color,
            borderColor: pin.ring,
          }}
        >
          {pin.n}
        </span>
      ) : orb ? (
        <span
          className="LegendPanel-orb"
          style={{
            left: LEGEND_INSET + LEGEND_PAD + 0.5 * k,
            top: top + 1 + (tall - 7 * k) / 2,
            width: 7 * k,
            height: 7 * k,
            ["--orb" as any]: orb,
          }}
        />
      ) : null}
      {lines.map((line, n) => (
        <div
          key={n}
          className={`LegendPanel-line${n > 0 && restClass ? ` ${restClass}` : ""}`}
          style={{
            left: LEGEND_INSET + leadOf(n, led, size),
            top: top + 1 + n * tall,
            height: tall,
            lineHeight: `${tall}px`,
            fontSize: size,
          }}
        >
          {line.map((one, key) => piece(one, key, n))}
        </div>
      ))}
    </>
  );
}
