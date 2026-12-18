import { expect, it, vi } from "vitest";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import FeatureArranger from "../../../models/FeatureArranger";
import NavigationContext from "../../../models/NavigationContext";
import { formatDataByType } from "./displayModeComponentMap";

vi.mock("../TrackManager", () => ({}));

const record = Object.freeze({
  chr: "1", start: 100, end: 200, 3: "110", 4: "190", 5: "+",
  6: "Example", 7: "tx1", 8: "coding", 9: "100,180,", 10: "120,200,",
});

it("keeps the assembly chromosome from a refBed locus group", () => {
  function render(records: any[]) {
    const genes = formatDataByType(records, "refbed");
    if (!Array.isArray(genes)) throw new Error("Could not format refBed data");
    return genes[0].locus.chr;
  }
  expect(render([{ chr: "1", data: [record] }])).toBe("1");
  expect(render([{ chr: "chr1", data: [record] }])).toBe("chr1");
  expect(render([record])).toBe("chr1");
});

it("places distinct isoforms with the same span once per transcript", () => {
  const genes = formatDataByType([
    record, { ...record, 7: "tx2", 9: "100,170," }, { ...record },
  ], "refbed");
  if (!Array.isArray(genes)) throw new Error("Could not format refBed data");
  const chr = new Feature("chr1", new ChromosomeInterval("chr1", 0, 500));
  const region = new DisplayedRegionModel(new NavigationContext("test", [chr]));
  const result = new FeatureArranger().arrange(
    genes, region, 500, 0, 0.5, undefined, { start: 0, end: 500 },
  );
  expect(result.placements).toMatchObject([
    { feature: { id: "tx1" } }, { feature: { id: "tx2" } },
  ]);
  expect(result.numRowsAssigned).toBe(2);
});
