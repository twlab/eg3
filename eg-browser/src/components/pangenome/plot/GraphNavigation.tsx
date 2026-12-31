import { useCallback, useLayoutEffect, useRef, useState } from "react";
import { displayRegion, type Locus } from "../comparison";
import type { Span } from "./projection";
import { panGraph, wheelFactor, zoomGraph } from "./navigationMath";
import { useTrackCursor } from "./useTrackCursor";

interface Props extends Locus {
  fragment: Span;
  jump: (target: Locus) => void;
  snap?: number;
}

const number = (n: number) => n.toLocaleString("en-US");

// The chart's second column is the common reference axis. Keep pointer
// state here so moving the guide never rebuilds the paths or reads data.
export default function GraphNavigation({ contig, start, end, fragment, jump, snap }: Props) {
  const ruler = useRef<HTMLDivElement>(null);
  const navigate = useRef(jump);
  useLayoutEffect(() => { navigate.current = jump; }, [jump]);
  const [point, setPoint] = useState<{ fraction: number; track: boolean }>();
  const [preview, setPreview] = useState<Span>();
  const fromTrack = useCallback((fraction?: number) => {
    setPoint(fraction === undefined ? undefined : { fraction, track: true });
  }, []);
  const width = end - start;
  // The existing 5mC readout snaps to the midpoint of a reference
  // dinucleotide and reports its first base. Share that exact guide.
  const site = point?.track ? undefined : snap;
  const fraction = site === undefined ? point?.fraction : (site + 1 - start) / width;
  const marker = useTrackCursor({ ruler, width: 0, follow: fromTrack,
    fraction: !point || point.track || preview ? undefined : fraction });

  useLayoutEffect(() => {
    const axis = ruler.current!;
    const chart = axis.parentElement!;
    const view = { start, end };
    let drag: { id: number; x: number; width: number; target: Element } | undefined;
    let moved = false;
    let wheel: { fraction: number; pixels: number; timer?: number } | undefined;
    const clear = () => setPoint(undefined);
    function commit(span: Span) {
      setPreview(undefined);
      clear();
      if (span.start !== start || span.end !== end) navigate.current({ contig, ...span });
    }
    function cancel() {
      if (drag) {
        moved = true;
        if (drag.target.hasPointerCapture(drag.id)) drag.target.releasePointerCapture(drag.id);
      }
      drag = undefined;
      window.clearTimeout(wheel?.timer);
      wheel = undefined;
      setPreview(undefined);
      clear();
    }
    function hit(e: MouseEvent) {
      if (!(e.target instanceof Element) || e.target.closest("button, a, input, select")) return;
      const rect = axis.getBoundingClientRect();
      if (rect.width && e.clientX >= rect.left && e.clientX < rect.right) return rect;
    }
    function down(e: PointerEvent) {
      if (!e.isPrimary) return cancel();
      moved = false;
      const rect = hit(e);
      if (!rect || !(e.target instanceof Element) || e.button || e.altKey || e.ctrlKey || e.shiftKey || e.metaKey) return;
      cancel();
      // Capture on the original element so taps still reach the exact SVG
      // marker and a touch never transfers implicit capture to the chart.
      e.target.setPointerCapture(e.pointerId);
      drag = { id: e.pointerId, x: e.clientX, width: rect.width, target: e.target };
    }
    function move(e: PointerEvent) {
      if (drag) {
        if (drag.id !== e.pointerId) return;
        if (!(e.buttons & 1)) return cancel();
        const dx = e.clientX - drag.x;
        if (!moved && Math.abs(dx) < 5) return;
        moved = true;
        setPreview(panGraph(view, fragment, dx / drag.width));
        return;
      }
      const rect = hit(e);
      if (!rect || e.buttons || wheel || e.pointerType === "touch") return clear();
      setPoint({ fraction: (e.clientX - rect.left) / rect.width, track: false });
    }
    function up(e: PointerEvent) {
      if (!drag || drag.id !== e.pointerId) return;
      const { x, width } = drag;
      drag = undefined;
      if (moved) commit(panGraph(view, fragment, (e.clientX - x) / width));
    }
    function click(e: MouseEvent) {
      if (moved && e.detail) {
        e.preventDefault();
        e.stopPropagation();
      }
    }
    function scroll(e: WheelEvent) {
      const rect = hit(e);
      if (!rect || drag || !e.deltaY || Math.abs(e.deltaX) > Math.abs(e.deltaY) ||
          e.ctrlKey || e.metaKey || e.shiftKey || e.altKey || !e.cancelable) return;
      e.preventDefault();
      clear();
      // Coalesce a trackpad burst into a single region change and undo
      // entry, independent of how often the browser emits wheel events.
      wheel ??= { fraction: (e.clientX - rect.left) / rect.width, pixels: 0 };
      window.clearTimeout(wheel.timer);
      wheel.pixels += e.deltaY * (e.deltaMode === 1 ? 32 : e.deltaMode === 2 ? 300 : 1);
      const next = zoomGraph(view, fragment, wheel.fraction, wheelFactor(wheel.pixels));
      setPreview(next);
      wheel.timer = window.setTimeout(() => { wheel = undefined; commit(next); }, 150);
    }
    function escape(e: KeyboardEvent) {
      if (e.key === "Escape" && (drag || wheel)) {
        e.stopPropagation();
        cancel();
      }
    }
    function lost(e: PointerEvent) {
      if (e.pointerId === drag?.id) cancel();
    }
    chart.addEventListener("pointerdown", down);
    chart.addEventListener("pointermove", move);
    chart.addEventListener("pointerleave", clear);
    chart.addEventListener("pointercancel", lost);
    chart.addEventListener("lostpointercapture", lost);
    chart.addEventListener("click", click, true);
    chart.addEventListener("wheel", scroll, { passive: false });
    window.addEventListener("pointerup", up);
    window.addEventListener("keydown", escape, true);
    window.addEventListener("blur", cancel);
    return () => {
      chart.removeEventListener("pointerdown", down);
      chart.removeEventListener("pointermove", move);
      chart.removeEventListener("pointerleave", clear);
      chart.removeEventListener("pointercancel", lost);
      chart.removeEventListener("lostpointercapture", lost);
      chart.removeEventListener("click", click, true);
      chart.removeEventListener("wheel", scroll);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("keydown", escape, true);
      window.removeEventListener("blur", cancel);
      window.clearTimeout(wheel?.timer);
    };
  }, [contig, start, end, fragment]);

  const pos = fraction === undefined ? undefined : site ?? Math.min(end - 1, start + Math.floor(width * fraction));
  return <div className="eg-pg-navigation" ref={ruler} aria-hidden>
    {marker}
    {preview ? <>
      <div className="eg-pg-window" style={{
        left: 100 * Math.min(1, Math.max(0, (preview.start - start) / width)) + "%",
        right: 100 * Math.min(1, Math.max(0, (end - preview.end) / width)) + "%",
      }} />
      <span className="eg-pg-destination">{displayRegion({ contig, ...preview })} · {number(preview.end - preview.start)} bp</span>
    </> : point && fraction !== undefined && pos !== undefined &&
      <div className="eg-pg-cursor" style={{ left: fraction * 100 + "%" }}>
        <span style={fraction > .5 ? { right: 0 } : { left: 0 }}>{number(pos + 1)}</span>
      </div>}
  </div>;
}
