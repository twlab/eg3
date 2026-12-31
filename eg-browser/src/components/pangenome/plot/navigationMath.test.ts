import { expect, it } from "vitest";
import { panGraph, wheelFactor, zoomGraph } from "./navigationMath";

const fragment = { start: 100, end: 10100 };
const view = { start: 2000, end: 3000 };

it("moves the reference opposite the drag and preserves its width at fragment ends", () => {
  expect(panGraph(view, fragment, .25)).toEqual({ start: 1750, end: 2750 });
  expect(panGraph(view, fragment, -.1)).toEqual({ start: 2100, end: 3100 });
  expect(panGraph(view, fragment, 50)).toEqual({ start: 100, end: 1100 });
  expect(panGraph(view, fragment, -50)).toEqual({ start: 9100, end: 10100 });
});

it("keeps the pointer anchor through odd and even windows without drift", () => {
  for (const f of [0, .237, .5, .78, 1]) {
    const a = { start: 900, end: 1901 };
    const b = zoomGraph(a, fragment, f, 500 / 1001);
    expect(b.end - b.start).toBe(500);
    expect(b.start + Math.round(f * 500)).toBe(a.start + Math.round(f * 1001));
    expect(zoomGraph(b, fragment, f, 1001 / 500)).toEqual(a);
  }
});

it("protects tiny windows, the graph display limit and fragment boundaries", () => {
  expect(zoomGraph(view, fragment, 0, .0001)).toEqual({ start: 2000, end: 2005 });
  const tiny = { start: 101, end: 103 };
  expect(zoomGraph(tiny, fragment, 1, .5)).toEqual(tiny);
  expect(zoomGraph(tiny, fragment, 1, 10)).toEqual({ start: 100, end: 120 });
  expect(zoomGraph(view, fragment, .5, 100)).toEqual(fragment);
  expect(zoomGraph(view, { start: 0, end: 200000 }, 1, 1000)).toEqual({ start: 0, end: 150000 });
});

it("combines wheel deltas and caps extreme bursts", () => {
  expect(wheelFactor(-300)).toBe(.5);
  expect(wheelFactor(300)).toBe(2);
  expect(wheelFactor(0)).toBe(1);
  expect(wheelFactor(-100000)).toBe(.125);
  expect(wheelFactor(100000)).toBe(8);
});
