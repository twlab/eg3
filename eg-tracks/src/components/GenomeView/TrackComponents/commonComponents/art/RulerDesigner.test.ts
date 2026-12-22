import { expect, it } from "vitest";
import ChromosomeInterval from "../../../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../../../models/DisplayedRegionModel";
import Feature from "../../../../../models/Feature";
import NavigationContext from "../../../../../models/NavigationContext";
import RulerDesigner from "./RulerDesigner";

const designer = new RulerDesigner();
const chr4 = new NavigationContext("plant", [
  new Feature("chr4", new ChromosomeInterval("chr4", 0, 18_600_000)),
]);

it("labels alternate long coordinates without dropping ticks or changing their grid on pan", () => {
  const start = 15_669_218;
  const width = 1219;
  const region = new DisplayedRegionModel(chr4, start - 1976, start + 2 * 1976);

  for (const left of [width, width + 103]) {
    const window = { start: left, end: left + width };
    const elements = designer.design(region, width * 3, window);
    const labels = elements.filter(e => e?.type === "text");
    const ticks = elements.filter(e => e?.props.strokeWidth === 2);
    const visible = labels.filter(e => e.props.x >= left && e.props.x < window.end);
    expect(visible.length).toBeGreaterThanOrEqual(9);
    for (const [i, { props }] of visible.entries()) {
      expect(Number(props.children) % 200).toBe(0);
      expect(ticks.some(t => t.props.x1 === props.x)).toBe(true);
      if (i) expect(props.x - visible[i - 1].props.x).toBeCloseTo(200 * width / 1976);
    }
    expect(ticks[1].props.x1 - ticks[0].props.x1).toBeCloseTo(100 * width / 1976);
    expect(elements.some(e => e?.props.strokeWidth === 1 && e.props.y1 < 0)).toBe(true);
  }
});

it("prevents collisions across adjacent forward and reverse regions", () => {
  const context = new NavigationContext("set", [
    new Feature("forward", new ChromosomeInterval("chr4", 100, 201), "+"),
    new Feature("reverse", new ChromosomeInterval("chr4", 300, 500), "-"),
  ]);
  const elements = designer.design(new DisplayedRegionModel(context), 301);
  const labels = elements.filter(e => e?.type === "text");
  expect(labels.map(e => e.props.children)).toEqual(["100", "200", "400"]);
  expect(elements.some(e => e?.props.x1 === 101)).toBe(true);
});

it("keeps region boundary ticks between grid lines without labeling across a divider", () => {
  const context = new NavigationContext("set", [
    new Feature("forward", new ChromosomeInterval("chr4", 115, 315), "+"),
    new Feature("reverse", new ChromosomeInterval("chr2", 1301, 1501), "-"),
  ]);
  context._isRegionSet = true;
  const region = new DisplayedRegionModel(context);
  for (const width of [400, 40]) {
    const elements = designer.design(region, width);
    const ticks = elements.filter(e => e?.props.strokeWidth === 2);
    expect(ticks.some(tick => tick.props.x1 === width / 2)).toBe(true);
    const labels = elements.filter(e => e?.type === "text");
    if (width === 40) {
      expect(labels).toHaveLength(0);
      continue;
    }
    expect(labels.map(e => e.props.children)).toContain("1501");
    for (const { props } of labels) {
      const size = designer._elementFactory.labelWidth(props.children);
      const anchor = props.style.textAnchor;
      const left = props.x - (anchor === "start" ? 0 : anchor === "end" ? size : size / 2);
      expect(left + size <= 194 || left >= 206).toBe(true);
    }
  }
});

it("shows each base only once at high zoom and keeps edge labels inside unpadded SVGs", () => {
  const region = new DisplayedRegionModel(chr4, 15_670_019, 15_670_021);
  const labels = designer.design(region, 1600).filter(e => e?.type === "text");
  expect(labels.map(e => e.props.children)).toEqual(["15670019", "15670020"]);
  expect(labels[0].props.style.textAnchor).toBe("start");
  expect(designer.design(region, 0)).toEqual([]);
});
