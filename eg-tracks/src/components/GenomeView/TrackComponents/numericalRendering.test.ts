import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import OpenInterval from "../../../models/OpenInterval";
import { GroupedTrackManager } from "./GroupedTrackManager";
import { numericalAxis, numericalBounds } from "./commonComponents/numerical/NumericalScale";
import NumericalTrack, { DEFAULT_OPTIONS } from "./commonComponents/numerical/NumericalTrack";

vi.mock("../TrackManager", () => ({}));

const view = new OpenInterval(1, 3);
const positive = [100, 2, 6, 0];
const flank = [-9, null, null, -10];
const negative = [null, -2, -6, null];

function svg(forward, reverse, options = {}, groupScale = {}) {
  return renderToStaticMarkup(createElement(NumericalTrack, {
    options: { ...DEFAULT_OPTIONS, ...options },
    xvaluesData: [forward, reverse, true, true],
    trackModel: { type: "bigwig", options },
    viewWindow: view, width: 4, forceSvg: true,
    initialLoad: true, dataIdx: 0, legendWidth: 120, groupScale,
  }));
}

describe("numerical track baselines (#157)", () => {
  it("ignores both cached flanks until they enter the viewport", () => {
    expect(numericalBounds(positive, flank, view, {})).toEqual({ min: 0, max: 6 });
    expect(numericalBounds(positive, flank, { start: 1, end: 4 }, {}))
      .toEqual({ min: -10, max: 10 });
    const markup = svg(positive, flank);
    expect(markup).toContain("<title>6 to 0</title>");
    expect(markup).toContain('<rect x="2" y="2" width="1" height="38" fill="blue"');
    expect(markup).not.toMatch(/darkorange|<hr/);
  });

  it("uses the same zero on both sides of a mixed-sign axis", () => {
    const markup = svg(positive, negative);
    expect(markup).toContain("<title>6 to -6</title>");
    expect(markup).toContain('<rect x="2" y="2" width="1" height="18" fill="blue"');
    expect(markup).toContain('<rect x="2" y="20" width="1" height="18" fill="darkorange"');
    const axis = numericalAxis(-2, 6, 40);
    expect(axis(0)).toBe(29);
    const grouped = svg(positive, flank, { group: 1 }, {
      1: { min: { a: -2, b: 0 }, max: { a: 0, b: 6 } },
    });
    expect(grouped).toContain('<rect x="2" y="2" width="1" height="27" fill="blue"');
  });

  it("preserves a fixed zero maximum and never draws negative-height overflow caps", () => {
    const bounds = { yScale: "fixed", yMin: -4, yMax: 0 };
    const markup = svg(positive, negative, bounds);
    expect(markup).toContain("<title>0 to -4</title>");
    expect(markup).toContain('fill="darkgreen"');
    expect(markup).not.toContain('fill="blue"');
    expect(svg(positive, negative, { ...bounds, yMax: 100, displayMode: "bar" }))
      .not.toMatch(/height="-|NaN/);
  });

  it("scales negative-only and empty windows without a phantom positive half", () => {
    expect(numericalBounds([], negative, view, {})).toEqual({ min: -6, max: 0 });
    expect(numericalBounds([null, 0, NaN], flank, view, {})).toEqual({ min: 0, max: 1 });
    expect(numericalAxis(-6, 0, 40)(0)).toBe(0);
    expect(numericalAxis(2, 6, 40)(0)).toBe(40);
  });

  it("keeps the full height of positive heatmap rows with a negative flank", () => {
    const markup = svg(positive, flank, { height: 15 });
    expect(markup).toContain('x="2" y="0" width="1" height="15" fill="blue" fill-opacity="1"');
  });
});

describe("independent group scales (#105)", () => {
  function track(id: string, group: number, fixed = false) {
    return {
      id, trackModel: { type: id === "b" ? "bedgraph" : "bigwig" },
      configOptions: { group, yScale: fixed ? "fixed" : "auto", yMin: 0, yMax: 12 },
      data: [id],
    };
  }

  it.each([true, false])("computes all groups and updates the bins (fixed first = %s)", (first) => {
    const manager = new GroupedTrackManager();
    const bins = vi.spyOn(manager.aggregator, "xToValueMaker").mockImplementation(
      ([id]) => [positive, id === "b" ? negative : flank, true, true],
    );
    const caches = { a: {}, b: {}, c: {}, d: {} };
    const state = { current: { caches } };
    const fixed = track("a", 1, true);
    const tracks = [fixed, track("b", 2), track("c", 1), track("d", 2)];
    if (!first) tracks.reverse();
    const groups = () => manager.getGroupScale(tracks, 4, view, 0, state, true);
    expect(groups()).toEqual({
      1: { scale: "fixed", min: { a: 0 }, max: { a: 12 } },
      2: { scale: "auto", min: { b: -6, d: 0 }, max: { b: 6, d: 6 } },
    });
    expect(bins).toHaveBeenCalledTimes(4);
    fixed.configOptions.yScale = "auto";
    expect(groups()[1]).toEqual({ scale: "auto", min: { a: 0, c: 0 }, max: { a: 6, c: 6 } });
    fixed.configOptions.yScale = "fixed";
    expect(groups()[1].max).toEqual({ a: 12 });
    expect(bins).toHaveBeenCalledTimes(4);
  });
});
