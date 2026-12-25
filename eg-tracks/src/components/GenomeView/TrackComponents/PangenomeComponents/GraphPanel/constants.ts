/* The graph panel's numbers and colours. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */

export type Ground = "dark" | "light";

/** The reference line. */
export const BLUE = "#0762E5";

export interface GroundColours {
  ground: string;
  text: string;
  tick: string;
  ring: string;
}
export const GROUNDS: Record<Ground, GroundColours> = {
  dark: { ground: "#373737", text: "#e6e8ec", tick: "#8b929c", ring: "#ffffff" },
  light: { ground: "#ffffff", text: "#17202e", tick: "#94a3b8", ring: "#17202e" },
};

export interface Theme {
  /** The grey of a link; drawn at alpha 0.7 (linkStrong). */
  link: string;
  linkStrong: string;
  /** The colour scale: few haplotypes (also the ridge's yellow) to all of them. */
  low: number[];
  high: number[];
  /** Size labels and the note on fitted heights. */
  note: string;
}
const theme = (link: string, low: number[], high: number[], note: string): Theme => ({
  link,
  linkStrong: link.replace(/[\d.]+\)$/, "0.7)"),
  low,
  high,
  note,
});
export const THEME: Record<Ground, Theme> = {
  dark: theme("rgba(200, 210, 230, 0.35)", [255, 214, 10], [214, 30, 30], "#aeb6c2"),
  light: theme("rgba(100, 116, 139, 0.4)", [214, 158, 0], [185, 28, 28], "#64748b"),
};

/* The panel: its height between HMIN and HMAX px, with TOP_PAD px over the tallest loop and the
   ruler's AXIS px under the line. Without the ruler the panel keeps FOOT px under the line. */
export const HMIN = 120;
export const HMAX = 460;
export const AXIS = 22;
export const RULER_H = 22;
export const TOP_PAD = 14;
export const FOOT = 4;

/* Strokes: a node and the reference 3 px; the pointer finds a stroke within 6 px. */
export const STROKE = 3;
export const HIT = 6;
/** A site narrower than half a pixel is not drawn on its own. */
export const FOLD_PX = 0.5;

/* How a site's commonest version is laid out at a zoom. */
export const LANE = 5; // px between lanes
export const END_GAP = STROKE / 2 + 0.5; // a node's stroke stops this short of each end
export const DOT_R = 1.5; // a node too short for a stroke: a dot
export const WIDE_FREE = 160; // px: up to this wide a loop ignores its neighbours' room
export const MIN_LEGS = 14; // px: a loop's legs never closer than this
export const MAX_LEGS = 240; // nor further apart than this
export const LONG_PX = 6; // longer than its stretch by max(6 px, 30 %): a loop of its own
export const LONG_FR = 0.3;
export const BRANCH_ROOM = 120; // px of room along its base for a longer version's loop
export const CAP_FR = 0.4; // a longer version is held to 40 % of the panel's most
export const LANE_K = 0.3; // a lane version over a stretch under 1.5 px only from 0.3 px a base
export const LANE_MIN = 1.5;
export const STEP = 1.5; // px between the points of a curve
export const MAX_SAMPLES = 3000;
export const MAX_DEPTH = 3;

/* One look at every zoom. */
export const SMALL_LOOP = 8; // px: the smallest loop of a site under 50 bases
export const SIZE_UP = 1.8; // a site's smallest loop: logH of its size times this
export const OWN_PX = 1; // a site under 50 bases is drawn on its own from 1 px
export const FP_CLEAR = 1; // px kept between two loops
export const DASH = [3, 2]; // a deletion's bow

/* Sizes: from 50 bases a site's smallest height grows with the log of its size. */
export const LARGE_MIN = 50;
export const LOG_POINTS: [number, number][] = [
  [Math.log10(50), 8],
  [Math.log10(300), 14],
  [3, 20],
  [4, 30],
  [5, 40],
];
export const LABELS_MAX = 5; // size labels on the five largest loops in view
export const LABEL_CLEAR = 6; // px from every other mark
export const LABEL_FONT = "10px system-ui, sans-serif";
export const RULER_FONT = "11px system-ui, sans-serif";

/* The ridge: sites not drawn on their own, counted per pixel and smoothed, 1 to 3 px thick. */
export const CORE_MIN = 1;
export const CORE_MAXPX = 3;
export const TINT_SIGMA = 8;
export const KR = Math.ceil(3 * TINT_SIGMA);
export const KER: number[] = [];
for (let d = -KR; d <= KR; d++) KER.push(Math.exp(-(d * d) / (2 * TINT_SIGMA * TINT_SIGMA)));
/** The kernel's sum: a smoothed count of a steady density, against its count a pixel. */
export const KER_SUM = KER.reduce((a, b) => a + b, 0);

export const SQ2 = Math.SQRT2;
