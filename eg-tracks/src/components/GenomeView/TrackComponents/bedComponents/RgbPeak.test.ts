import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import RgbPeak, { peakScore } from "./RgbPeak";
import { computeBarScale, thinBars } from "./scoreBars";

const item = (start: number, end: number, score: number, strand = ".") => ({
  xSpan: { start, end },
  isReverse: false,
  feature: { start, end, score, strand, color: "rgb(0,127,131)", name: "Peak" },
});

it("scales visible peaks independently of the prefetched flanks", () => {
  const peaks = [item(0, 20, 900), item(20, 50, 500), item(50, 70, 250)];
  const groups = [{ placedFeatures: peaks }];
  const { scale } = computeBarScale(peakScore, groups, {}, 102, { start: 20, end: 70 });
  expect(scale.domain()).toEqual([500, 0]);
  expect(scale(250)).toBe(52);
  const fixed = computeBarScale(peakScore, groups, { yScale: "fixed", yMax: 1000 }, 102);
  expect(fixed.scale(500)).toBe(52);
});

it("retains the tallest sub-pixel peak and its color without inflating zero scores", () => {
  const tallest = item(0.1, 0.4, 850);
  const zero = item(1, 50, 0, "+");
  const groups = [{ placedFeatures: [item(0, 0.1, 10), tallest, zero] }];
  expect(thinBars(peakScore, groups)[0].placedFeatures).toEqual([zero, tallest]);
  const { scale, isFlat } = computeBarScale(peakScore, [{ placedFeatures: [zero] }], {}, 40);
  expect(isFlat).toBe(true);
  const html = renderToStaticMarkup(createElement(RgbPeak, { placement: zero, scale }));
  expect(html).toContain('height="1"');
  expect(html).toContain('fill="rgb(0,127,131)"');
  expect(html).not.toMatch(/NaN|polyline|<text/);
});

it("only draws labels and directional arrows that fit, reversing arrows with the view", () => {
  const placement = item(10, 90, 100, "+");
  const { scale } = computeBarScale(peakScore, [{ placedFeatures: [placement] }], {}, 40);
  const render = (strand: string, isReverse: boolean) => renderToStaticMarkup(createElement(RgbPeak, {
    scale, placement: { ...placement, feature: { ...placement.feature, strand }, isReverse },
  }));
  expect(render(".", false)).toContain(">Peak</text>");
  expect(render(".", false)).not.toContain("polyline");
  expect(render("+", false)).toContain("polyline");
  expect(render("+", false)).not.toBe(render("-", false));
  expect(render("+", false)).toBe(render("-", true));
});
