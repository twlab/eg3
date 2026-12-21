import { expect, it } from "vitest";
import { trackWindow } from "./trackWindow";
import { visibleBounds } from "./TrackComponents/commonComponents/numerical/NumericalScale";

it("uses the visible portion of the cache at both ends and in the middle", () => {
  const values = [10, 1, 50, 2, 9, 3];
  for (const [start, max] of [[0, 10], [2, 50], [4, 9]]) {
    const { viewWindow } = trackWindow(2, start, 2, false);
    expect(visibleBounds(values, [], viewWindow)).toEqual({ min: 0, max });
  }
});

it("applies the pan offset once and ignores it for a whole-genome view", () => {
  expect(trackWindow(500, 100, 520, false)).toMatchObject({
    viewWindow: { start: 120, end: 620 }, xOffset: 20,
  });
  expect(trackWindow(500, 125, 480, true)).toMatchObject({
    viewWindow: { start: 0, end: 500 }, xOffset: 0,
  });
  expect(trackWindow(500, undefined, undefined, false).viewWindow).toMatchObject({ start: 500, end: 1000 });
});
