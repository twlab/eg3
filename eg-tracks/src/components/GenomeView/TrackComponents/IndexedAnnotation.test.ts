import { expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import FeatureArranger from "../../../models/FeatureArranger";
import NavigationContext from "../../../models/NavigationContext";
import { NumericalAggregator } from "./commonComponents/numerical/NumericalAggregator";
import { trackOptionMap } from "./defaultOptionsMap";
import { formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));

const chr = new Feature("chr1", new ChromosomeInterval("chr1", 0, 500));
const region = new DisplayedRegionModel(new NavigationContext("test", [chr]), 120, 220);
const span = { start: 100, end: 250 };

it("keeps distinct segments clipped to the same window, once per record", () => {
  const row = Object.freeze({ ...span, 3: "offset: -1" });
  const groups = formatDataByType([
    { chr: "chr1", data: [row, { ...row, 3: "offset: 2" }, row] },
  ], "snv", true, [[{ chr: "chr1", ...span }], [{ chr: "chr2", ...span }]]);
  if (!Array.isArray(groups)) throw new Error("Expected grouped segments");
  expect(groups[1]).toEqual([]);
  const result = new FeatureArranger().arrange(
    groups, region, 100, 0, 0, undefined, { start: 0, end: 100 },
  );
  expect(result.placements).toMatchObject([
    { feature: { segmentValue: "-1" } }, { feature: { segmentValue: "2" } },
  ]);
  expect(result.numRowsAssigned).toBe(2);
});

it("sums overlapping 4DN image counts and ignores repeated fetches in density mode", () => {
  const first = { ...span, chr: "chr1", 3: '[{"imageId":1},{"imageId":2}]' };
  const second = { ...first, start: 110, 3: '[{"imageId":3}]' };
  const records = formatDataByType([first, second, first], "omero4dn");
  const [values] = new NumericalAggregator().xToValueMaker(
    records, region, 100, trackOptionMap.omero4dn.defaultOptions,
  );
  expect(values[50]).toBe(3);
});
