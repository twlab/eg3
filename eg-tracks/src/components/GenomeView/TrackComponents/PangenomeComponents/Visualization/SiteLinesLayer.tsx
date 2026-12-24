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

   The site a kept card is about stays lit the same way while the card is
   open, wherever the pointer is (the user, 2026-12-23, agreed to "Keep
   the open site lit": a site's card opens on a click only and floats
   beside the view, so its lines say which site it is about).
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

/* The sites that kept cards are about: one a drawing that keeps a card
   (each lane's view and the reference bar hold their own), by the
   drawing. Read as one string, the keys a line each, so a drawing is
   worked out again only when the set changes. */
const keptBy = new Map<object, string>();
let keptKeys = "";
/** The site (or copies stretch) the card kept by `owner` is about, by its
    key, or none: `owner` is the drawing that keeps the card. */
export function setSiteKept(owner: object, key: string | null): void {
  if (key === null) keptBy.delete(owner);
  else keptBy.set(owner, key);
  const next = [...new Set(keptBy.values())].sort().join("\n");
  if (next === keptKeys) return;
  keptKeys = next;
  listeners.forEach((listener) => listener());
}
const useSiteKept = (): string => useSyncExternalStore(subscribe, () => keptKeys, () => "");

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
}

function SiteLines({ lines, width, height, apex, breaks }: SiteLinesProps) {
  const hotKey = useSiteHot();
  const keptKey = useSiteKept();
  const widths = useLineWidths();
  /* The straight lines down the rows; a roof's slants are smoothed, at their CSS width. */
  const thin = apex === undefined ? { strokeWidth: widths.thin } : undefined;
  const thick = apex === undefined ? { strokeWidth: widths.hot } : undefined;
  /* Down the rows: straight lines, each place once. */
  const down = (xs: number[]) =>
    xs
      .map((x) =>
        breaks?.length
          ? lineStretches(x, height, breaks)
              .map(([from, to]) => `M${crisp(x)} ${from}V${to}`)
              .join("")
          : `M${crisp(x)} 0V${height}`,
      )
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
      copies: down(places.filter((place) => place.kind === "copies").map((place) => place.x)),
      multiallelic: down(places.filter((place) => place.kind === "multiallelic").map((place) => place.x)),
      nested: down(places.filter((place) => place.kind === "nested").map((place) => place.x)),
    };
  }, [lines, height, apex, breaks]);
  const hotLine = hotKey ? lines.find((line) => line.key === hotKey) : undefined;
  const keptLines = useMemo(() => {
    if (!keptKey) return [];
    const keys = new Set(keptKey.split("\n"));
    return lines.filter((line) => keys.has(line.key));
  }, [lines, keptKey]);
  if (!lines.length) return null;
  const look = apex !== undefined ? "pgv-site-line pgv-site-roof" : "pgv-site-line";
  return (
    <svg className="pgv-site-lines" width={width} height={height} aria-hidden="true">
      {paths.copies && <path className={`${look} pgv-site-line-copies`} style={thin} d={paths.copies} />}
      {paths.multiallelic && <path className={`${look} pgv-site-line-multiallelic`} style={thin} d={paths.multiallelic} />}
      {paths.nested && <path className={`${look} pgv-site-line-nested`} style={thin} d={paths.nested} />}
      {keptLines.map((line) => (
        <path key={line.key} className={`${look} pgv-site-line-${line.kind} pgv-site-line-hot pgv-site-line-kept`} style={thick} d={apex !== undefined ? roof(line) : down(line.xs)} />
      ))}
      {hotLine && !keptLines.includes(hotLine) && <path className={`${look} pgv-site-line-${hotLine.kind} pgv-site-line-hot`} style={thick} d={apex !== undefined ? roof(hotLine) : down(hotLine.xs)} />}
    </svg>
  );
}

export default memo(SiteLines);
