import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

// Render only within the originating workspace. Sequence pins a selected
// site. The graph follows the pointer in either viewport without moving
// or dispatching synthetic mouse events to the underlying tracks.
export function useTrackCursor({ ruler, fraction, width, follow }: {
  ruler: RefObject<HTMLDivElement | null>;
  fraction?: number;
  width: number;
  follow?: (fraction?: number) => void;
}) {
  const [target, setTarget] = useState<{ parent: HTMLElement; left: number; pixels: number; visible: number }>();
  const marker = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ruler.current;
    const tracks = node?.closest(".eg-workspace")?.querySelector<HTMLElement>(".eg-main [data-eg-scroll-root]");
    const parent = tracks?.parentElement;
    const row = tracks?.querySelector<HTMLElement>("[data-eg-legend-width]");
    if (!node || !tracks || !parent || !row) return;
    const origin = tracks.scrollLeft;
    const clear = () => follow?.();
    // The buffered band can move before the next region is committed.
    // Hide hover guides during a pan and keep a selected base pinned.
    const scroll = () => {
      if (follow) clear();
      else if (marker.current) marker.current.style.translate = (origin - tracks.scrollLeft) + "px";
    };
    const geometry = () => {
      const bounds = tracks.getBoundingClientRect();
      const current = row.isConnected ? row : tracks.querySelector<HTMLElement>("[data-eg-legend-width]");
      const legend = Number(current?.dataset.egLegendWidth);
      const pixels = bounds.width - legend;
      // Metadata covers part of the right edge without changing bp/px.
      const visible = Math.min(pixels, Number(current?.dataset.egPlotWidth ?? pixels));
      return { left: bounds.left + legend, pixels, visible };
    };
    const hover = (e: PointerEvent) => {
      if (e.buttons || e.pointerType === "touch") return clear();
      const { left, pixels, visible } = geometry();
      const x = e.clientX - left;
      follow?.(x >= 0 && x < visible ? x / pixels : undefined);
    };
    const measure = () => {
      const { left, pixels, visible } = geometry();
      if (!node.clientWidth || !(visible > 0)) return setTarget(undefined);
      setTarget({ parent, left: left - parent.getBoundingClientRect().left, pixels, visible });
    };
    const observer = new ResizeObserver(measure);
    for (const el of [node, tracks, row]) observer.observe(el);
    const resize = new MutationObserver(measure);
    resize.observe(row, { attributes: true, attributeFilter: ["data-eg-legend-width", "data-eg-plot-width"] });
    tracks.addEventListener("scroll", scroll);
    if (follow) {
      tracks.addEventListener("pointermove", hover, true);
      tracks.addEventListener("pointerleave", clear);
      tracks.addEventListener("pointerdown", clear, true);
    }
    measure();
    return () => {
      tracks.removeEventListener("scroll", scroll);
      tracks.removeEventListener("pointermove", hover, true);
      tracks.removeEventListener("pointerleave", clear);
      tracks.removeEventListener("pointerdown", clear, true);
      observer.disconnect();
      resize.disconnect();
    };
  }, [ruler, follow]);
  if (!target || fraction === undefined) return null;
  return createPortal(<div className="eg-seq-clip" aria-hidden
    style={{ left: target.left, width: target.visible }}>
    <div className={follow ? "eg-pg-track-cursor" : "eg-seq-cursor"} ref={marker}
      style={{ left: fraction * target.pixels, width: follow ? 1 : Math.max(2, width * target.pixels) }} />
  </div>, target.parent);
}
