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
  /** The colour scale, in even steps: few to many. A loop's haplotypes, the ridge's sites. */
  scale: number[][];
  /** Size labels and the note on fitted heights. */
  note: string;
}
const theme = (link: string, scale: number[][], note: string): Theme => ({
  link,
  linkStrong: link.replace(/[\d.]+\)$/, "0.7)"),
  scale,
  note,
});
/* The user's four colours (2026-12-26): #9290C3, #535C91, #1B1A55, #070F2B. On the light ground
   more is darker. The two darkest do not show on the dark ground: there more is lighter, between
   the two lightest. */
export const THEME: Record<Ground, Theme> = {
  dark: theme(
    "rgba(200, 210, 230, 0.35)",
    [
      [83, 92, 145],
      [146, 144, 195],
    ],
    "#aeb6c2",
  ),
  light: theme(
    "rgba(100, 116, 139, 0.4)",
    [
      [146, 144, 195],
      [83, 92, 145],
      [27, 26, 85],
      [7, 15, 43],
    ],
    "#64748b",
  ),
};

/* The panel: one height at every zoom (the user, 2026-12-26: "set a specific height like genome
   navigator"), with TOP_PAD px over the tallest loop and the ruler's AXIS px under the line.
   Without the ruler the panel keeps FOOT px under the line. 70 px is the genome navigator's
   height (the user, 2026-12-26, of 120 px: "lower the height more, you draw them too tall"); the
   loops' and bows' heights below follow from it. */
export const PANEL_H = 70;
export const AXIS = 22;
export const RULER_H = 22;
export const TOP_PAD = 14;
export const FOOT = 4;

/* Strokes (the user, 2026-12-26: "make the drawing less thick, like the hills, the connectors,
   grey jump connects between node"): a node or a hill 1.75 px (it was 3), a grey link 0.9 px
   (1.25), a deletion's bow 1 px (1.5). The reference line stays 3 px, with REF_FOOT px kept under
   its middle. The pointer finds a stroke within 6 px. */
export const STROKE = 1.75;
export const REF_W = 3;
export const REF_FOOT = 3;
export const LINK_W = 0.9;
export const BOW_W = 1;
export const HIT = 6;
/** The most a loop rises over the line. One that would rise more is drawn smaller, as a whole. */
export const ROOM = PANEL_H - TOP_PAD - AXIS - REF_FOOT;

/* The glass look (the user, 2026-12-26: "a little 3d? some outline glow? some glass style
   frudiger aero"). Each stroke has a soft glow round it and a thin light line along its top; the
   reference line is shaded light to dark across its width; a hill has a see-through fill under
   it, stronger at its top. GLASS false draws the flat strokes. */
export const GLASS = true as boolean;
export const GLOW_PX = 3; // the glow reaches this far past a stroke, in all
export const GLOW_ALPHA = 0.16;
export const SHINE_ALPHA = 0.5; // the light line along a stroke's top
export const DOME_TOP_ALPHA = 0.3; // a hill's fill at its top
export const DOME_FOOT_ALPHA = 0.04; // and at the line
/* The aura over the ridge (the user, 2026-12-26: "make the higher denisty areas like the black,
   exude a bigger and intense aura"): a haze in the scale's colour rising from the line, from
   AURA_PX[0] px tall at AURA_ALPHA[0] where few sites are to AURA_PX[1] px at AURA_ALPHA[1]
   where the most are. */
export const AURA_PX = [2, 18];
export const AURA_ALPHA = [0.05, 0.7];
export const AURA_LEVELS = 24;
/** The reference line across its width: top, middle (BLUE), bottom. */
export const REF_GLASS = ["#7dbcff", "#0762E5", "#0346a6"];
/** A site narrower than half a pixel is not drawn on its own. */
export const FOLD_PX = 0.5;

/* A site's shape (the user, 2026-12-26: "the circles, to show variants is bit unpleasant to look
   at", pointing to the mock-up's "The ribbon opens"). "hump": a low smooth rise that leaves the
   line level and comes back level, as that row drew a site. "loop": the circle on legs, as long
   as the site's bases. */
export const LOOP_STYLE = "hump" as "hump" | "loop";
/** A hump is at least this many times as wide as it is tall. */
export const HUMP_WIDE = 1.6;

/* How a site's commonest version is laid out at a zoom. */
export const LANE = 5; // px between lanes
export const END_GAP = STROKE / 2 + 0.5; // a node's stroke stops this short of each end
export const DOT_R = 1.25; // a node too short for a stroke: a dot
export const WIDE_FREE = 160; // px: up to this wide a loop ignores its neighbours' room
export const MIN_LEGS = 14; // px: a loop's legs never closer than this
export const MAX_LEGS = 240; // nor further apart than this
export const LONG_PX = 6; // longer than its stretch by max(6 px, 30 %): a loop of its own
export const LONG_FR = 0.3;
export const BRANCH_ROOM = 120; // px of room along its base for a longer version's loop
export const CAP_FR = 0.4; // a longer version is held to 40 % of the panel's height (a hump: of a loop's room)
export const LANE_K = 0.3; // a lane version over a stretch under 1.5 px only from 0.3 px a base
export const LANE_MIN = 1.5;
export const STEP = 1.5; // px between the points of a curve
export const MAX_SAMPLES = 3000;
export const MAX_DEPTH = 3;

/* One look at every zoom. */
/* A site's smallest loop: logH of its size (8 to 40) times SIZE_UP, so that the largest sites'
   just fills the panel's room; at most 1.8. A site under 50 bases: half of 50 bases' loop, at
   least 4 px. */
export const SIZE_UP = Math.min(1.8, ROOM / 40);
export const SMALL_LOOP = Math.max(4, Math.round(SIZE_UP * 4.4));
/* A deletion's bow: 22 % of its width, between these heights. */
export const BOW_MAX = Math.min(64, Math.round(ROOM * 0.8));
export const BOW_MIN = Math.min(16, Math.round(ROOM * 0.4));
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
