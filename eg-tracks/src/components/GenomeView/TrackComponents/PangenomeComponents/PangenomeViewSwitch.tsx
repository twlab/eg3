import { useSyncExternalStore } from "react";
import type { ViewMode } from "./Visualization/pangenomeViewState";
import { gapScale, subscribeGapScale } from "./Visualization/gapAxis";
import BaseChecksBox from "./BaseChecksBox";
import VariantShowSwitches from "./VariantShowSwitches";
import "./PangenomeViewSwitch.css";

/* ══════════════════════════════════════════════════════════════════════════
   Which view the pangenome graph is drawn in, in TrackManager's toolbar
   where a genome's region readout and metadata button are. Every track
   follows it: the band is laid out for the view chosen (see
   fetchPangenomeData), so the ruler and the HPRC tracks stay under the
   graph in each. Beside it, the view's scale, and in the linear view
   the switches of what is marked (VariantShowSwitches.tsx). The keys to
   the bars' greys and the reference bar's stripes stood here until
   2026-12-07 (the user: "remove node break and small var in the toolbar
   the whole thing").
   ══════════════════════════════════════════════════════════════════════════ */

const VIEWS: Array<[ViewMode, string, string]> = [
  ["linear", "Linear", "Each haplotype a bar of its own, with its tracks under it"],
  ["tube", "Tube", "Every haplotype a tube through the graph's nodes"],
  ["variants", "Variants", "The window as sites and the walks through them"],
];

/* How far apart two bubbles can be and still be one site: the shortest
   shared stretch that separates two, in bases. Auto picks what fits the
   window; the tube map can also draw every node as it is. */
const GROUPINGS: Array<[number, string]> = [
  [0, "auto"],
  [1, "every bubble"],
  [10, "10 bp apart"],
  [50, "50 bp apart"],
  [100, "100 bp apart"],
  [500, "500 bp apart"],
];
const TUBE_GROUPINGS: Array<[number, string]> = [[-1, "every node"], ...GROUPINGS];

/** The view's scale in words: how many pixels a base gets while it gets
    at least one, and how many bases a pixel holds once it does not. */
function scaleText(basePerPixel: number): { text: string; narrow: boolean } {
  if (!(basePerPixel > 0)) return { text: "", narrow: false };
  if (basePerPixel <= 1) {
    const px = 1 / basePerPixel;
    return { text: `1 bp = ${px >= 10 ? Math.round(px) : px.toFixed(1)} px`, narrow: false };
  }
  const bp =
    basePerPixel >= 10000
      ? `${(basePerPixel / 1000).toFixed(basePerPixel >= 100000 ? 0 : 1)} Kb`
      : basePerPixel >= 100
        ? `${Math.round(basePerPixel)} bp`
        : `${basePerPixel.toFixed(1)} bp`;
  return { text: `1 px = ${bp}`, narrow: true };
}

export default function PangenomeViewSwitch({
  mode,
  onChange,
  fontSize,
  tubeGrouping,
  onTubeGrouping,
  variantGrouping,
  onVariantGrouping,
  basePerPixel,
  gaps,
  onGaps,
}: {
  mode: ViewMode;
  onChange: (mode: ViewMode) => void;
  fontSize: number;
  /** Bases per pixel in the view, for the scale readout. */
  basePerPixel?: number;
  /** Linear view, "Show gaps": room is let into the reference wherever a
      drawn row has an insertion, and each row is drawn as a pair with the
      reference (PLAN-tracks-gaps.md stage 3). */
  gaps?: boolean;
  onGaps?: (gaps: boolean) => void;
  tubeGrouping: number;
  onTubeGrouping: (grouping: number) => void;
  variantGrouping: number;
  onVariantGrouping: (grouping: number) => void;
}) {
  const grouping =
    mode === "tube"
      ? {
          value: tubeGrouping,
          options: TUBE_GROUPINGS,
          onChange: onTubeGrouping,
          title:
            "Draw the tubes through each site's unique walks, with the stretches everyone shares drawn short - or every node as it is. Auto picks what fits the window.",
        }
      : mode === "variants"
        ? {
            value: variantGrouping,
            options: GROUPINGS,
            onChange: onVariantGrouping,
            title:
              "Which bubbles count as one site. Bubbles closer together than this are one site, and their combinations are its walks. Auto picks what fits the window.",
          }
        : null;
  /* With the gaps shown the view is squeezed to hold them: the scale is
     the one the rows are drawn at (gapAxis.ts), and the reference's own
     bar, with its stripes, is not drawn. */
  const drawnScale = useSyncExternalStore(subscribeGapScale, gapScale, gapScale);
  const perPixel = gaps && mode === "linear" && drawnScale ? 1 / drawnScale : (basePerPixel ?? 0);
  const scale = scaleText(perPixel);
  /* Each item on one line, the row wrapping where the toolbar is too
     narrow for it. */
  return (
    <div
      className="flex items-center gap-1 px-2"
      style={{ whiteSpace: "nowrap", flexWrap: "wrap", flexShrink: 1 }}
    >
    <div
      className="flex items-center gap-1"
      role="radiogroup"
      aria-label="Graph view"
    >
      {VIEWS.map(([value, label, title]) => {
        const on = mode === value;
        return (
          <button
            key={value}
            type="button"
            role="radio"
            aria-checked={on}
            title={title}
            onClick={() => onChange(value)}
            className="pgv-view-button rounded-xs px-2 py-0.5 cursor-pointer transition-colors"
            style={{
              fontSize: `${Math.max(12, fontSize - 1)}px`,
              border: on ? "1px solid #1d4ed8" : "1px solid #d1d5db",
              backgroundColor: on ? "#eff6ff" : "transparent",
              color: on ? "#1d4ed8" : "var(--font-color)",
            }}
          >
            {label}
          </button>
        );
      })}
    </div>
      {mode === "linear" && onGaps && (
        <button
          type="button"
          role="switch"
          aria-checked={!!gaps}
          className="pgv-gaps-toggle rounded-xs px-2 py-0.5 cursor-pointer transition-colors"
          title={
            gaps
              ? "The gaps are shown: room is let into the reference wherever a drawn row has an insertion, so its bases are drawn, and each row has its own stretch of the reference above it. Click to hide them."
              : "Show the gaps: let room into the reference wherever a drawn row has an insertion, so its bases are drawn and a track of that haplotype runs through them. The view is squeezed to hold them."
          }
          onClick={() => onGaps(!gaps)}
          style={{
            fontSize: `${Math.max(12, fontSize - 1)}px`,
            border: gaps ? "1px solid #1d4ed8" : "1px solid #d1d5db",
            backgroundColor: gaps ? "#eff6ff" : "transparent",
            color: gaps ? "#1d4ed8" : "var(--font-color)",
          }}
        >
          Show gaps
        </button>
      )}
      {/* The base checks (BaseChecksBox.tsx): what the linear view works out
          by reading bases, on top of the graph. */}
      {mode === "linear" && <BaseChecksBox fontSize={fontSize} />}
      {scale.text && (
        <span
          title={
            scale.narrow
              ? "A base is narrower than a pixel now: the bars are drawn by bins, not base by base"
              : "Each base of the view gets at least this many pixels"
          }
          className="px-1"
          style={{
            fontSize: `${Math.max(12, fontSize - 1)}px`,
            fontStyle: "italic",
            fontVariantNumeric: "tabular-nums",
            color: scale.narrow ? "#b45309" : "var(--font-color)",
          }}
        >
          {scale.text}
        </span>
      )}
      {/* What the linear view marks: all, and kind by kind. */}
      {mode === "linear" && <VariantShowSwitches fontSize={fontSize} />}
      {grouping && (
        <label
          className="flex items-center gap-1 pl-1"
          title={grouping.title}
          style={{ fontSize: `${Math.max(12, fontSize - 1)}px`, color: "var(--font-color)" }}
        >
          group
          <select
            aria-label="Group"
            value={grouping.value}
            onChange={(event) => grouping.onChange(Number(event.target.value))}
            className="rounded-xs px-1 cursor-pointer"
            style={{
              border: "1px solid #d1d5db",
              backgroundColor: "var(--bg-color)",
              color: "var(--font-color)",
            }}
          >
            {grouping.options.map(([bp, label]) => (
              <option key={bp} value={bp}>
                {label}
              </option>
            ))}
          </select>
        </label>
      )}
    </div>
  );
}
