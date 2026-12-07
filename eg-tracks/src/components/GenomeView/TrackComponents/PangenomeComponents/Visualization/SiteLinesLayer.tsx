import { memo, useMemo, useSyncExternalStore } from "react";

import { HALF_ROOF_PX, lineStretches, siteLineXs } from "./siteLines";
import type { SiteLine, WordBox } from "./siteLines";

/* ══════════════════════════════════════════════════════════════════════════
   The sites' thin lines over a stretch of the drawing (siteLines.ts;
   PLAN-site-bullets.md): down through a haplotype's rows (LinearView.tsx)
   and in the strip above the reference bar (RefBar.tsx). One path a kind,
   pale; the site under the pointer in full colour. The pointer goes
   through them.

   Down the rows a place is drawn once, however many sites have a line
   there (siteLineXs). In the strip each site's two lines slant up from the
   reference bar to one point, `apex` pixels down, under the site's number
   (the user, 2026-12-06: "I want the top to do a /\ to the number"); a
   section with one line goes straight up to it.

   Which site is under the pointer is one value for the whole view, since
   every lane and the reference bar are separate drawings: the bullet or
   the count under the pointer sets it, and every drawing lights that
   site's lines.
   ══════════════════════════════════════════════════════════════════════════ */

let hot: string | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
/** The site under the pointer, by its key (nestedMarks.ts SiteSpan), or none. */
export function setSiteHot(key: string | null): void {
  if (key === hot) return;
  hot = key;
  listeners.forEach((listener) => listener());
}
export const useSiteHot = (): string | null => useSyncExternalStore(subscribe, () => hot, () => null);

/** A crisp 1 px line: on the pixel's middle. */
const crisp = (x: number) => Math.round(x) + 0.5;

/* A line's width in whole screen pixels. On a display scaled to 125% or
   150% a 1 px line is 1.25 or 1.5 screen pixels wide, and drawn without
   smoothing it comes out 1 pixel here and 2 there (the user, 2026-12-06:
   "sometimes the line is thicker on the left side or right"; measured: at
   125% one line in four was 2 pixels, at 150% one in two). So the width
   is a whole number of screen pixels, said in CSS pixels. */
const subscribeScale = (listener: () => void) => {
  window.addEventListener("resize", listener);
  return () => window.removeEventListener("resize", listener);
};
const useLineWidths = (): { thin: number; hot: number } => {
  const scale = useSyncExternalStore(subscribeScale, () => window.devicePixelRatio || 1, () => 1);
  const whole = Math.max(1, Math.floor(scale));
  return { thin: whole / scale, hot: (whole + 1) / scale };
};

interface SiteLinesProps {
  lines: SiteLine[];
  width: number;
  height: number;
  /** Above the reference bar: the lines slant up to a point this many
      pixels down, from the foot of the strip. */
  apex?: number;
  /** Down the rows: the words a line would run through (siteLines.ts
      wordsOnLines, in the lane's pixels). A line stops short of them and
      goes on after (the user, 2026-12-06: "make the number of insertion,
      etc appear above the nested and multi lines"). */
  breaks?: WordBox[];
  /** Down the rows: where a tick is drawn, top to bottom, one stretch a
      row - the top half of its bar. A site with no base of the reference
      has no room for two lines and is this tick alone (the user,
      2026-12-07: "just a ticker half way the top |"). */
  ticks?: Array<[number, number]>;
}

function SiteLines({ lines, width, height, apex, breaks, ticks }: SiteLinesProps) {
  const hotKey = useSiteHot();
  const widths = useLineWidths();
  /* The straight lines down the rows; a roof's slants are smoothed, at their CSS width. */
  const thin = apex === undefined ? { strokeWidth: widths.thin } : undefined;
  const thick = apex === undefined ? { strokeWidth: widths.hot } : undefined;
  /* Down the rows: straight lines, each place once. A tick is drawn on
     the rows' stretches only. */
  const down = (places: Array<{ x: number; tick?: true }>) =>
    places
      .map(({ x, tick }) => {
        const whole: Array<[number, number]> = breaks?.length ? lineStretches(x, height, breaks) : [[0, height]];
        const drawn = tick && ticks ? whole.flatMap(([from, to]) => ticks.map(([a, b]): [number, number] => [Math.max(from, a), Math.min(to, b)]).filter(([a, b]) => b > a)) : whole;
        return drawn.map(([from, to]) => `M${crisp(x)} ${from}V${to}`).join("");
      })
      .join("");
  /* In the strip: a roof a site. */
  const roof = (line: SiteLine) => {
    const top = apex ?? 0;
    if (!line.xs.length) return "";
    /* A copies stretch the band's edge cuts: half a roof, from its known
       end up towards the side it goes on to. */
    if (line.open) return `M${crisp(line.xs[0])} ${height}L${line.xs[0] + (line.open === "left" ? -HALF_ROOF_PX : HALF_ROOF_PX) + 0.5} ${top}`;
    if (line.xs.length < 2) return `M${crisp(line.xs[0])} ${height}V${top}`;
    return `M${crisp(line.xs[0])} ${height}L${(line.xs[0] + line.xs[1]) / 2 + 0.5} ${top}L${crisp(line.xs[1])} ${height}`;
  };
  const paths = useMemo(() => {
    if (apex !== undefined) {
      return {
        copies: lines.filter((line) => line.kind === "copies").map(roof).join(""),
        multiallelic: lines.filter((line) => line.kind === "multiallelic").map(roof).join(""),
        nested: lines.filter((line) => line.kind === "nested").map(roof).join(""),
      };
    }
    const places = siteLineXs(lines);
    return {
      copies: down(places.filter((place) => place.kind === "copies")),
      multiallelic: down(places.filter((place) => place.kind === "multiallelic")),
      nested: down(places.filter((place) => place.kind === "nested")),
    };
  }, [lines, height, apex, breaks, ticks]);
  const hotLine = hotKey ? lines.find((line) => line.key === hotKey) : undefined;
  if (!lines.length) return null;
  const look = apex !== undefined ? "pgv-site-line pgv-site-roof" : "pgv-site-line";
  return (
    <svg className="pgv-site-lines" width={width} height={height} aria-hidden="true">
      {paths.copies && <path className={`${look} pgv-site-line-copies`} style={thin} d={paths.copies} />}
      {paths.multiallelic && <path className={`${look} pgv-site-line-multiallelic`} style={thin} d={paths.multiallelic} />}
      {paths.nested && <path className={`${look} pgv-site-line-nested`} style={thin} d={paths.nested} />}
      {hotLine && <path className={`${look} pgv-site-line-${hotLine.kind} pgv-site-line-hot`} style={thick} d={apex !== undefined ? roof(hotLine) : down(hotLine.xs.map((x) => ({ x, ...(hotLine.tick ? { tick: true as const } : {}) })))} />}
    </svg>
  );
}

export default memo(SiteLines);
