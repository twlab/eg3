import { pointer, polygonContains } from "d3";
import { useCallback, useState, type PointerEvent } from "react";
import type { PlotProps } from "./plotData";
import { constrain, zoomAxis, type Pair, type Scale, type View } from "./plotGeometry";

type Mode = "zoom" | "pan" | "select" | "lasso";
type Drag = { points: Pair[]; x: Scale; y: Scale };
type Event = PointerEvent<SVGGElement>;

function coordinates(event: Event, x: Scale, y: Scale): Pair {
  const [px, py] = pointer(event.nativeEvent, event.currentTarget);
  const [left, right] = x.range();
  const [bottom, top] = y.range();
  return [Math.max(left, Math.min(px, right)), Math.max(top, Math.min(py, bottom))];
}

export function usePlotGestures(data: PlotProps, bounds: View, x: Scale, y: Scale, setView: (v?: View) => void, initialSelection: number[]) {
  const [mode, setMode] = useState<Mode>("zoom");
  const [drag, setDrag] = useState<Drag>();
  const [panel, setPanel] = useState(0);
  const [hover, setHover] = useState<Pair>();
  const [selected, setSelected] = useState(() => new Set(initialSelection));
  const reset = useCallback(() => {
    setView(undefined);
    setSelected(new Set());
    setHover(undefined);
    setDrag(undefined);
  }, [setView]);
  const zoom = (factor: number) =>
    setView({
      x: zoomAxis(x.domain() as Pair, factor, bounds.x),
      y: zoomAxis(y.domain() as Pair, factor, bounds.y),
    });
  const handlers = {
    onPointerDown(event: Event) {
      if (event.button !== 0 || !event.isPrimary) return;
      event.currentTarget.setPointerCapture(event.pointerId);
      setDrag({ points: [coordinates(event, x, y)], x, y });
      setHover(undefined);
    },
    onPointerMove(event: Event) {
      if (!event.isPrimary) return;
      const p = coordinates(event, x, y);
      if (!drag) {
        setPanel(Number(event.currentTarget.dataset.panel ?? 0));
        setHover(p);
        return;
      }
      const [start] = drag.points;
      if (mode === "pan") {
        const pan = (scale: Scale, delta: number, domain: Pair) =>
          constrain(scale.range().map((v) => scale.invert(v + delta)) as Pair, domain);
        setView({
          x: pan(drag.x, start[0] - p[0], bounds.x),
          y: pan(drag.y, start[1] - p[1], bounds.y),
        });
      } else {
        setDrag({ ...drag, points: mode === "lasso" ? [...drag.points, p] : [start, p] });
      }
    },
    onPointerUp(event: Event) {
      if (!drag || !event.isPrimary) return;
      setDrag(undefined);
      if (mode === "pan") return;
      const [[sx, sy]] = drag.points;
      const [ex, ey] = coordinates(event, x, y);
      const left = Math.min(sx, ex),
        right = Math.max(sx, ex);
      const top = Math.min(sy, ey),
        bottom = Math.max(sy, ey);
      if (mode === "zoom") {
        if (right - left < 4 || bottom - top < 4) {
          setPanel(Number(event.currentTarget.dataset.panel ?? 0));
          setHover([ex, ey]);
          return;
        }
        setView({
          x: constrain([x.invert(left), x.invert(right)], bounds.x),
          y: constrain([y.invert(bottom), y.invert(top)], bounds.y),
        });
      } else if (data.kind === "scatter") {
        const result = new Set<number>();
        data.points.forEach((point, i) => {
          const px = x(point.x),
            py = y(point.y);
          if (
            mode === "lasso"
              ? polygonContains(drag.points, [px, py])
              : px >= left && px <= right && py >= top && py <= bottom
          )
            result.add(i);
        });
        setSelected(result);
      }
    },
    onPointerLeave() {
      setHover(undefined);
    },
    onPointerCancel() {
      setDrag(undefined);
      setHover(undefined);
    },
    onDoubleClick: reset,
  };
  return { handlers, hover, panel, mode, setMode, zoom, reset, selected, clearSelection: () => setSelected(new Set()), drag: drag?.points };
}
