import { useId, useLayoutEffect, useRef } from "react";
import type { MutableRefObject, ReactNode } from "react";

/* ═══════════════════════════════════════════════════════════════════════
   The outline round what the pointer is on, and round what a kept card is
   about, in the linear view and on the ref bar (the user, 2026-11-09: "an
   outline, a lot more stylized ... Frutiger Aero style").

   Outside the box, never over it (the user, 2026-12-09, with a drawing:
   "instead of fitting the whole border into the area ... I want the white
   part to surround the supposed hovered/clicked area ... the blue in the
   diagram would be the blue/greenish outer border. the color stays the
   same and design is the same"). From the box's edge outward: a white
   shine hugging it, square on the inside; the outline itself, a glassy
   stroke running from sky blue through aqua to lime, its corners rounded;
   and a soft aqua glow fading outward from it, blurred, clipped to a ring
   outside the stroke. Until then all three were inside the box, clipped
   to it: the glow fading inward from its edge, the stroke a device pixel
   in from it, the shine inside the stroke, so the outline covered the
   edges of what it outlined.

   An outline outside its box reaches into the row or the track below it,
   since a bar runs to its row's foot: the pangenome's drawing does not
   clip it (.pgv-over, .pgv-shell-linear; TrackFactory.tsx), the track it
   is on is raised over the next one while it shows (raise below), and the
   track list keeps OUTLINE_ROOM under its last track, below its bottom
   line since 2026-12-09 (TrackManager.tsx).

   The hover outline is placed by hand on every pointer move (placeOutline),
   since a hover is a hundred events long and nothing React would need to
   work out again changes; the kept outline is rendered from its box.

   The gradient and the blur are SVG defs, rendered once per drawing
   (AeroDefs); their ids are shared by every view on the page.
   ═══════════════════════════════════════════════════════════════════════ */

export const AERO_STROKE_ID = "pgv-aero-stroke";
export const AERO_GLOW_ID = "pgv-aero-glow";

/** The gradient and the blur the outlines use: once in each drawing's svg. */
export function AeroDefs(): ReactNode {
  return (
    <defs>
      <linearGradient id={AERO_STROKE_ID} x1="0" y1="0" x2="1" y2="1">
        <stop offset="0" stopColor="#7dd3fc" />
        <stop offset="0.45" stopColor="#22d3ee" />
        <stop offset="1" stopColor="#a3e635" />
      </linearGradient>
      <filter id={AERO_GLOW_ID} x="-30%" y="-80%" width="160%" height="260%">
        <feGaussianBlur stdDeviation="1.6" />
      </filter>
    </defs>
  );
}

export interface OutlineBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The screen's device pixels a CSS pixel: 1.25 or 1.5 on a Windows
    display at 125 % or 150 %. Everything below is laid on device pixels,
    so the top and the bottom of an outline are mirror images at any
    scale (the user, at 100 %, saw half a pixel less at the bottom). */
const dpr = (): number => (typeof window !== "undefined" && window.devicePixelRatio) || 1;
/** A CSS length rounded to whole device pixels, at least one. */
const wholeDevice = (css: number): number => Math.max(1, Math.round(css * dpr())) / dpr();

/** The stroke's width, by kind, in CSS pixels before rounding: the kept
    outline is heavier. */
const STROKE_CSS = { hover: 1.2, kept: 2 } as const;
/** The white shine's width before rounding ("make the white a bit
    thicker": two pixels at 100 %). */
const SHINE_CSS = 1.8;
/** How far the glow shows outside the stroke, in CSS pixels. */
const GLOW_OUT = 3;
/** The room the track list keeps under its last track for an outline's
    shine, stroke and glow (TrackManager.tsx): the kept outline's, about
    2 + 2 + 3 px, and a pixel to spare. Since 2026-12-09 it hangs below the
    list's bottom line, so it is no gap (the user: "i want no gaps, and the
    highlight can extend pass the bottom line"); until then 4 px inside the
    line, the glow cut there. */
export const OUTLINE_ROOM = 8;

/** The widths outward from the box's edge, on device pixels. */
const ringOf = (kind: "hover" | "kept") => ({ shine: wholeDevice(SHINE_CSS), stroke: wholeDevice(STROKE_CSS[kind]), glow: GLOW_OUT });

/** The box on the device rows the canvas under it is painted on. The
    browser places the canvas element and this svg, siblings in one
    drawing, on whole device pixels alike; inside the canvas the bar is
    painted so many whole device pixels down and so many tall
    (BarCanvas.tsx paintBar: round(MARK_BAND * sy), round(barHeight *
    sy)). So, in the drawing's own units: the canvas's top, rounded; the
    box's offset in the canvas, rounded; the height, rounded. Rounding
    the box's own edges instead was a device pixel off at some scales
    (110 %: the user saw the bottom cover more). `canvasTop` is the
    canvas's top in the drawing's units. The sides stay where they are. */
const snap = (box: OutlineBox, canvasTop: number): OutlineBox => {
  const d = dpr();
  const canvasDev = Math.round(canvasTop * d);
  const topDev = canvasDev + Math.round((box.y - canvasTop) * d);
  const heightDev = Math.max(1, Math.round(box.height * d));
  return { x: box.x, y: topDev / d, width: box.width, height: heightDev / d };
};

/** A rounded rectangle `out` outside the box, its corners `round`, as a
    path drawn clockwise. */
const roundedPath = (box: OutlineBox, out: number, round: number): string => {
  const x = box.x - out;
  const y = box.y - out;
  const w = box.width + 2 * out;
  const h = box.height + 2 * out;
  const r = Math.max(0, Math.min(round, w / 2, h / 2));
  return `M${x + r} ${y}H${x + w - r}A${r} ${r} 0 0 1 ${x + w} ${y + r}V${y + h - r}A${r} ${r} 0 0 1 ${x + w - r} ${y + h}H${x + r}A${r} ${r} 0 0 1 ${x} ${y + h - r}V${y + r}A${r} ${r} 0 0 1 ${x + r} ${y}Z`;
};

/** The tracks raised over the next one while an outline on them shows, by
    how many outlines show on each. */
const raised = new WeakMap<HTMLElement, number>();

/** Raises the track the outline is on over the tracks after it, or lets
    it down: an outline reaches into the track below, which would paint
    over it. The track is the list's item (TrackManager's SortableList). */
function raise(group: SVGGElement, on: boolean): void {
  const was = group.dataset.raised === "1";
  if (was === on) return;
  const host = group.closest(".SortableItem") as HTMLElement | null;
  if (!host) return;
  group.dataset.raised = on ? "1" : "";
  const count = Math.max(0, (raised.get(host) ?? 0) + (on ? 1 : -1));
  raised.set(host, count);
  host.style.position = count ? "relative" : "";
  host.style.zIndex = count ? "3" : "";
}

/** Places a hover outline group on a box, or hides it. Each element's
    display is set too, so a check reading the stroke alone sees it. */
export function placeOutline(group: SVGGElement | null, box: OutlineBox | null, canvasTop: number): void {
  if (!group) return;
  const parts = group.querySelectorAll<SVGElement>("rect, path");
  if (!box) {
    group.style.display = "none";
    parts.forEach((part) => (part.style.display = "none"));
    raise(group, false);
    return;
  }
  group.style.display = "";
  const snapped = snap(box, canvasTop);
  group.querySelectorAll<SVGRectElement>("rect[data-out]").forEach((rect) => {
    const out = Number(rect.dataset.out ?? 0);
    rect.setAttribute("x", String(snapped.x - out));
    rect.setAttribute("y", String(snapped.y - out));
    rect.setAttribute("width", String(Math.max(1, snapped.width + 2 * out)));
    rect.setAttribute("height", String(Math.max(1, snapped.height + 2 * out)));
    rect.setAttribute("rx", rect.dataset.round ?? "0");
  });
  /* The glow's clip: the ring from the stroke's outer edge outward. */
  group.querySelectorAll<SVGPathElement>("path[data-ring]").forEach((path) => {
    const [inner, outer] = (path.dataset.ring ?? "0 0").split(" ").map(Number);
    path.setAttribute("d", `${roundedPath(snapped, outer, outer)}${roundedPath(snapped, inner, inner)}`);
  });
  parts.forEach((part) => (part.style.display = ""));
  raise(group, true);
}

/** An outline: `hover`, placed later by placeOutline through `groupRef`
    and hidden at first; or `kept`, placed on `box` once laid out, the same
    way. `canvasTop` is the top, in the svg's units, of the canvas the box
    sits on. */
export function AeroOutline({ kind, box, canvasTop = 0, groupRef }: { kind: "hover" | "kept"; box?: OutlineBox; canvasTop?: number; groupRef?: React.Ref<SVGGElement> }): ReactNode {
  const main = kind === "hover" ? "pgv-hover-node" : "pgv-kept-node";
  const own = useRef<SVGGElement | null>(null);
  const setRef = (element: SVGGElement | null) => {
    own.current = element;
    if (typeof groupRef === "function") groupRef(element);
    else if (groupRef) (groupRef as MutableRefObject<SVGGElement | null>).current = element;
  };
  /* The kept outline is placed once it is in the document, where its
     screen position is known, and let down when it goes. */
  useLayoutEffect(() => {
    if (kind !== "kept" || !box) return;
    const group = own.current;
    placeOutline(group, box, canvasTop);
    return () => placeOutline(group, null, 0);
  }, [kind, box?.x, box?.y, box?.width, box?.height, canvasTop]);
  /* The hover outline is let down when its drawing goes. */
  useLayoutEffect(() => {
    const group = own.current;
    return () => {
      if (group) raise(group, false);
    };
  }, []);
  const { shine, stroke, glow } = ringOf(kind);
  const clipId = useId();
  return (
    <g ref={setRef} className={`pgv-aero pgv-aero-${kind}`} style={{ display: "none" }}>
      <clipPath id={clipId}>
        <path data-ring={`${shine + stroke} ${shine + stroke + glow}`} clipRule="evenodd" />
      </clipPath>
      {/* The box itself, drawn as nothing: what the outline is round (the checks read it). */}
      <rect className="pgv-aero-box" data-out={0} data-round={0} />
      {/* The glow, fading outward from the stroke's outer edge. */}
      <rect className="pgv-aero-glow" data-out={shine + stroke} data-round={shine + stroke} clipPath={`url(#${clipId})`} />
      {/* The shine, hugging the box: its inner edge on the box's, square. */}
      <rect className="pgv-aero-shine" data-out={shine / 2} data-round={shine / 2} strokeWidth={shine} />
      {/* The stroke round the shine. Its class is the one the checks read. */}
      <rect className={main} data-out={shine + stroke / 2} data-round={shine + stroke / 2} strokeWidth={stroke} />
    </g>
  );
}
