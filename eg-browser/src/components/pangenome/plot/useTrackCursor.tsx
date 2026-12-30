import { useLayoutEffect, useRef, useState, type RefObject } from "react";
import { createPortal } from "react-dom";

// Use a temporary overlay in this workspace's track viewport. It is not
// a saved highlight, and must not receive clicks, drag events or focus.
export function useTrackCursor({ ruler, fraction, width }: {
  ruler: RefObject<HTMLDivElement | null>;
  fraction: number;
  width: number;
}) {
  const [target, setTarget] = useState<{ parent: HTMLElement; left: number; pixels: number }>();
  const marker = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const node = ruler.current;
    const tracks = node?.closest(".eg-workspace")?.querySelector<HTMLElement>(".eg-main [data-eg-scroll-root]");
    const parent = tracks?.parentElement;
    const row = tracks?.querySelector<HTMLElement>("[data-eg-legend-width]");
    if (!node || !tracks || !parent || !row) return;
    const origin = tracks.scrollLeft;
    // TrackManager scrolls a buffered band before committing each new
    // window. Follow that movement until the next graph query takes over.
    function scroll() {
      if (marker.current && tracks) marker.current.style.translate = (origin - tracks.scrollLeft) + "px";
    }
    const measure = () => {
      const bounds = tracks.getBoundingClientRect();
      const legend = Number(row.dataset.egLegendWidth);
      const pixels = bounds.width - legend;
      if (!node.clientWidth || !(pixels > 0)) return setTarget(undefined);
      setTarget({ parent, left: bounds.left - parent.getBoundingClientRect().left + legend, pixels });
    };
    const observer = new ResizeObserver(measure);
    for (const el of [node, tracks, row]) observer.observe(el);
    tracks.addEventListener("scroll", scroll);
    measure();
    return () => {
      tracks.removeEventListener("scroll", scroll);
      observer.disconnect();
    };
  }, [ruler]);
  if (!target) return null;
  return createPortal(<div className="eg-seq-clip" aria-hidden
    style={{ left: target.left, width: target.pixels }}>
    <div className="eg-seq-cursor" ref={marker}
      style={{ left: fraction * 100 + "%", width: Math.max(2, width * target.pixels) }} />
  </div>, target.parent);
}
