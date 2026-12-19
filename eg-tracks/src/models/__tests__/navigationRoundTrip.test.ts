import { describe, expect, it } from "vitest";
import ChromosomeInterval from "../ChromosomeInterval";
import DisplayedRegionModel from "../DisplayedRegionModel";
import Feature from "../Feature";
import NavigationContext from "../NavigationContext";

const context = new NavigationContext("assembly", [
  new Feature("chr7", new ChromosomeInterval("chr7", 0, 100_000_000)),
  new Feature("sample#1#unit-42", new ChromosomeInterval("sample#1#unit-42", 0, 500)),
]);

describe("navigation strings and zero-based intervals", () => {
  it.each([
    "chr7:1-1", "chr7:101-101", "chr7:27050000-27100000",
    "chr7:99999999-100000000", "sample#1#unit-42:2-456",
    "chr7:99999999-sample#1#unit-42:5",
  ])("preserves %s over repeated parse and display cycles", (value) => {
    const interval = context.parse(value)!;
    let input = value;
    for (let i = 0; i < 10; i++) {
      const region = new DisplayedRegionModel(context, ...context.parse(input)!);
      expect(region.getContextCoordinates()).toEqual(interval);
      input = region.currentRegionAsInput();
      expect(input).toBe(value);
    }
  });

  it("keeps the original feature and strand in a region set with overlapping loci", () => {
    const locus = new ChromosomeInterval("chr7", 100, 200);
    const set = new NavigationContext("set", [
      new Feature("Forward", locus, "+"), new Feature("Reverse", locus, "-"),
    ]);
    const region = new DisplayedRegionModel(set, 150, 190);
    expect(region.currentRegionAsInput()).toBe("Reverse:111-150");
    expect(set.parse(region.currentRegionAsInput())).toMatchObject({ start: 150, end: 190 });
    expect(set.parse("Forward:111-150")).toMatchObject({ start: 10, end: 50 });
    expect(set.parse("Reverse:20-30")).toBeUndefined();
  });

  it("keeps both bounds stable across toolbar pans and reversible zoom cycles", () => {
    for (const width of [5, 10, 999, 1000, 50001, 65535]) {
      const start = 27_049_999;
      const region = new DisplayedRegionModel(context, start, start + width);
      for (let i = 0; i < 10; i++) {
        region.panLeft().panRight().zoom(2).zoom(0.5).zoom(5).zoom(0.2);
        expect(region.getContextCoordinates()).toMatchObject({ start, end: start + width });
      }
    }
  });

  it("does not accumulate offsets when the first zoom rounds a fractional width", () => {
    const region = new DisplayedRegionModel(context, 1000, 1101);
    region.zoom(0.5).zoom(2);
    const once = region.getContextCoordinates();
    for (let i = 0; i < 10; i++) region.zoom(0.5).zoom(2);
    expect(region.getContextCoordinates()).toEqual(once);
  });
});
