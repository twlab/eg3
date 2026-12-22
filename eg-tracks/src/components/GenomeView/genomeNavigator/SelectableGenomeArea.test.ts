import { expect, it } from "vitest";
import ChromosomeInterval from "../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import Feature from "../../../models/Feature";
import NavigationContext from "../../../models/NavigationContext";
import OpenInterval from "../../../models/OpenInterval";
import { SelectableGenomeArea } from "./SelectableGenomeArea";

it("clips a drag in a panned region set before converting alignment gaps", () => {
  const context = new NavigationContext("Set", [
    new Feature("First", new ChromosomeInterval("chr3", 150, 200)),
    NavigationContext.makeGap(10),
    new Feature("Last", new ChromosomeInterval("chr1", 200, 250), "-"),
  ]);
  const dragLimits = new OpenInterval(20, 130);
  const select = (xOffset: number) => new SelectableGenomeArea({
    selectableRegion: new DisplayedRegionModel(context), dragLimits, xOffset,
  }).getSelectedBases(dragLimits);
  expect(select(-20)).toEqual(new OpenInterval(0, 80));
  expect(select(20)).toEqual(new OpenInterval(20, 100));
});
