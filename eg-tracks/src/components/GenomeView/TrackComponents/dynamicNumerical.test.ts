import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import NavigationContext from "../../../models/NavigationContext";
import OpenInterval from "../../../models/OpenInterval";
import TrackModel from "../../../models/TrackModel";
import { getHoverTooltip } from "./commonComponents/HoverToolTips/HoverToolTip";
import { GroupedTrackManager } from "./GroupedTrackManager";
import { trackOptionMap } from "./defaultOptionsMap";
import { displayModeComponentMap, formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));
const scene = vi.hoisted(() => vi.fn((_props: any) => null));
vi.mock("./AnimatedPlots", () => import("./DynamicRenderers"));
vi.mock("./commonComponents/numerical/PixiScene", () => ({ PixiScene: scene }));

const chr = new Feature("chr1", new ChromosomeInterval("chr1", 0, 12));
const visRegion = new DisplayedRegionModel(new NavigationContext("test", [chr]));
const viewWindow = new OpenInterval(3, 9);
const trackModel = new TrackModel({
  name: "Series", type: "dynamic", tracks: [
    { name: "A", type: "bigWig", options: { label: "Before" } },
    { name: "After", type: "bedGraph" },
  ],
});
const data = [
  [{ chr: "chr1", data: [
    Object.freeze({ start: 0, end: 1, score: -80 }),
    Object.freeze({ start: 4, end: 5, score: 6 }),
    Object.freeze({ start: 7, end: 8, score: 0 }),
  ] }],
  [{ chr: "chr1", data: [
    Object.freeze({ start: 4, end: 5, 3: "-4" }),
    Object.freeze({ start: 7, end: 8, 3: "0" }),
    Object.freeze({ start: 10, end: 11, 3: "90" }),
  ] }],
];

function cached(width: number, options = {}) {
  const manager = new GroupedTrackManager();
  const cache = { xvalues: undefined as number[][] | undefined };
  const state = { current: { caches: { series: [cache] } } };
  const group = {
    id: "series", trackModel, visRegion, configOptions: options,
    data: [{ dataCache: data }, { dataCache: data }, { dataCache: data }],
  };
  manager.getGroupScale([group], width, viewWindow, 0, state);
  return cache.xvalues!;
}

function render(options = {}, xvaluesData?: number[][]) {
  renderToStaticMarkup(displayModeComponentMap.dynamic({
    trackModel, xvaluesData, formattedData: formatDataByType(data, "dynamic"),
    trackState: { visWidth: 12, visRegion, viewWindow },
    configOptions: { ...trackOptionMap.dynamic.defaultOptions, ...options },
  }));
  return scene.mock.lastCall![0];
}

it("draws the same signed bigWig and bedGraph frames from the cache and a direct draw", () => {
  const first = render();
  const redraw = render({}, cached(12));
  expect(redraw.xToValue).toEqual(first.xToValue);
  expect(first.xToValue[4]).toEqual([6, -4]);
  expect(first.xToValue[7]).toEqual([0, 0]);
  expect(first.xToValue[6]).toEqual([null, null]);
  expect(first.viewWindow).toEqual(viewWindow);
  expect(first.scales).toMatchObject({ min: -4, max: 6 });
  expect(first.dynamicLabels).toEqual(["Before", "After"]);
});

it("aggregates both signs in each pixel before applying the selected statistic", () => {
  expect(cached(1).map(frame => frame[0])).toEqual([-74 / 3, 86 / 3]);
  expect(cached(1, { aggregateMethod: "MAX" }).map(frame => frame[0])).toEqual([6, 90]);
  expect(cached(1, { aggregateMethod: "MIN" }).map(frame => frame[0])).toEqual([-80, -4]);
});

it("preserves explicit frame labels and a fixed zero maximum", () => {
  const rendered = render({ dynamicLabels: ["1", "2"], yScale: "fixed", yMin: -12, yMax: 0 });
  expect(rendered.dynamicLabels).toEqual(["1", "2"]);
  expect(rendered.scales).toMatchObject({ min: -12, max: 0 });
});

it("shows the parent palette, units, a real zero and a missing value at one locus", () => {
  const model = new TrackModel({
    name: "Series", type: "dynamic", tracks: trackModel.tracks,
    options: { useDynamicColors: true, dynamicColors: ["#106f99", "#b94a43"] },
  });
  const result = getHoverTooltip.dynamic({
    trackModel: model, width: 12, viewRegion: visRegion, relativeX: 0,
    data: [[0], [null]], unit: "RPM",
  });
  const html = renderToStaticMarkup(result.toolTip);
  expect(html).toContain("background-color:#106f99");
  expect(html).toContain("background-color:#b94a43");
  expect(html).toMatch(/Before.*0\.00.*RPM.*After.*No data/);
  expect(html).toContain("chr1:1-1");
});

it("keeps a zero baseline for negative dynamic bedGraph samples", () => {
  const renderArray = (values: number[]) => {
    renderToStaticMarkup(displayModeComponentMap.dbedgraph({
      trackModel: new TrackModel({ name: "Array", type: "dbedgraph" }),
      xvaluesData: Array(12).fill(values), formattedData: [], initialLoad: true,
      trackState: { visWidth: 12, visRegion, viewWindow },
      configOptions: trackOptionMap.dbedgraph.defaultOptions,
    }));
    return scene.mock.lastCall![0].scales;
  };
  const negative = renderArray([-4, -4]);
  expect(negative).toMatchObject({ min: -4, max: 0 });
  expect(negative.valueToY(-4)).toBeGreaterThan(negative.valueToY(0));
  expect(renderArray([0, 0])).toMatchObject({ min: 0, max: 1 });
});
