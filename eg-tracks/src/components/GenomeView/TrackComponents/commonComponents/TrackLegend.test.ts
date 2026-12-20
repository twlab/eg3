import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import TrackModel from "../../../../models/TrackModel";
import TrackLegend from "./TrackLegend";

function legend(height: number, count: number, legendWidth = 120) {
  const trackModel = new TrackModel({ name: "repeat", type: "repeatmasker", options: { label: "RepeatMasker" } });
  return renderToStaticMarkup(createElement(TrackLegend, {
    trackModel, legendWidth, height,
    hiddenItems: count ? { count, xOffset: 400 } : undefined,
  }));
}

it("keeps a full name on hover and reserves space only for visible counts", () => {
  const markup = legend(40, 694);
  expect(markup).toContain('title="RepeatMasker"');
  expect(markup).toContain("694 items hidden");
  expect(markup).toContain("max-height:24px");
  const clear = legend(40, 0);
  expect(clear).not.toContain("items hidden");
  expect(clear).toContain("max-height:40px");
});

it("uses a compact count on a one-row track and keeps the full accessible text", () => {
  const markup = legend(16, 1);
  expect(markup).toContain('aria-label="1 item hidden"');
  expect(markup).toContain(">+1<");
  expect(markup).not.toContain("max-height:0px");
  expect(legend(40, 694, 85)).toContain(">694 hidden<");
});

it.each(["dynamic", "dynamicbed"])("matches %s labels to a repeating hub palette", type => {
  function colors(useDynamicColors: boolean) {
    const trackModel = new TrackModel({
      name: "Series", type,
      options: { useDynamicColors, dynamicColors: ["#106f99", "#b94a43"] },
      tracks: ["A", "B", "C"].map((name, i) => ({
        type: type === "dynamic" ? "bigwig" : "bed", name,
        options: i === 1 ? { color: "green" } : {},
      })),
    });
    const html = renderToStaticMarkup(createElement(TrackLegend, { trackModel, height: 80 }));
    return [...html.matchAll(/style="color:([^;]+);[^"]*">[ABC]<\/div>/g)].map(match => match[1]);
  }
  expect(colors(true)).toEqual(["#106f99", "#b94a43", "#106f99"]);
  expect(colors(false)).toEqual(["blue", "green", "blue"]);
});
