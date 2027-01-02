import type { PointerEvent } from "react";
import { expect, it, vi } from "vitest";
import OpenInterval from "../../../models/OpenInterval";
import { SelectableArea } from "./SelectableArea";

function selection() {
  const selected = vi.fn();
  const area = new SelectableArea({
    ...SelectableArea.defaultProps,
    dragLimits: new OpenInterval(80, 240),
    onAreaSelected: selected,
  });
  area.setState = update => Object.assign(area.state, update);
  return { area, selected };
}

function point(x: number, pointerType = "touch") {
  return {
    pointerType, clientX: x + 18, clientY: 50,
    currentTarget: { getBoundingClientRect: () => ({ left: 18, top: 12 }) },
    preventDefault() {},
  } as PointerEvent;
}

it("ignores finger jitter and touches starting in the legend but retains precise mouse selections", () => {
  const { area, selected } = selection();
  area.dragStart(point(50));
  area.dragEnd(point(150));
  area.dragStart(point(100));
  area.drag(point(103));
  expect(area.getSelectedSpan()).toBeUndefined();
  area.dragEnd(point(103));
  expect(selected).not.toHaveBeenCalled();
  area.dragStart(point(100, "mouse"));
  area.dragEnd(point(103, "mouse"));
  expect(selected).toHaveBeenCalledWith(new OpenInterval(100, 103));
});

it("discards a canceled selection and clips the next drag to the plot on release", () => {
  const { area, selected } = selection();
  area.dragStart(point(120));
  area.drag(point(280));
  expect(area.getSelectedSpan()).toEqual(new OpenInterval(120, 240));
  area.cancel();
  expect(area.getSelectedSpan()).toBeUndefined();
  area.dragEnd(point(190));
  expect(selected).not.toHaveBeenCalled();
  area.dragStart(point(210));
  area.drag(point(120));
  area.dragEnd(point(60));
  expect(selected).toHaveBeenCalledWith(new OpenInterval(80, 210));
});
