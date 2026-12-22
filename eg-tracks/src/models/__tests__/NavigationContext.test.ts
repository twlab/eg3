import { describe, expect, it } from "vitest";
import ChromosomeInterval from "../ChromosomeInterval";
import { Feature } from "../Feature";
import NavigationContext from "../NavigationContext";

describe("navigation on custom contigs (#55)", () => {
  const names = ["chr7", "scaffold_7.1", "unit-42", "sample#1#unit", "alt-2.1"];
  const context = new NavigationContext(
    "test",
    names.map((name) => new Feature(name, new ChromosomeInterval(name, 0, 50000))),
  );

  it.each(names)("preserves the full name of %s and its offset", (name) => {
    const offset = names.indexOf(name) * 50000;
    const expected = { start: offset + 100, end: offset + 20000 };
    expect(context.parse(name + ":101-20000")).toMatchObject(expected);
    expect(context.parse(name + " 101 20000")).toMatchObject(expected);
  });

  it("recognizes the separator between two hyphenated contigs", () => {
    const expected = { start: 100100, end: 200200 };
    expect(context.parse("unit-42:100-alt-2.1:200")).toMatchObject(expected);
    expect(context.parse("unit-42 100 alt-2.1 200")).toMatchObject(expected);
  });

  it("resolves a BED label that matches the chromosome of an earlier region", () => {
    const set = new NavigationContext("peaks", [
      new Feature("first", new ChromosomeInterval("chr1", 200, 400), "+"),
      new Feature("chr1", new ChromosomeInterval("chr1", 500, 700), "-"),
    ]);
    expect(set.parse("first:320-chr1:625")).toMatchObject({ start: 120, end: 275 });
  });

  it.each([
    "chr7: 101-20000",
    "chr7:101 - 20000",
    "chr7: 101 - 20,000",
    "chr7 101 20,000",
    "chr7:1.01e2-2e4",
  ])("accepts pasted coordinates in %s", (input) => {
    expect(context.parse(input)).toMatchObject({ start: 100, end: 20000 });
  });

  it("parses pasted ranges spanning hyphenated contigs", () => {
    expect(context.parse("unit-42: 1,000 - alt-2.1: 2,000")).toMatchObject({
      start: 101000,
      end: 202000,
    });
  });

  it("rejects incomplete or incorrectly grouped coordinates", () => {
    expect(context.parse("chr7:100-")).toBeUndefined();
    expect(context.parse("chr7:10,1-20000")).toBeUndefined();
  });

  it("keeps fractional rounding and a zero start for ordinary regions", () => {
    expect(context.parse("chr7:0-300.8")).toMatchObject({ start: 0, end: 301 });
  });

  it("rejects clipped sequence exports without changing normal navigation", () => {
    const exact = { exactInterval: true };
    expect(context.parse("chr7:49,999-50,000", exact)).toMatchObject({ start: 49998, end: 50000 });
    expect(context.parse("chr7:49999-50001")).toMatchObject({ start: 49998, end: 50000 });
    for (const region of ["chr7:49999-50001", "chr7:0-20", "chr7:1.5-20", "chr7:100-1", "chr7", "chr7:1-alt-2.1:2"]) {
      expect(context.parse(region, exact)).toBeUndefined();
    }
  });

  it("rejects an unknown name without navigating to a matching suffix", () => {
    expect(() => context.parse("unknown-chr7:5-10")).toThrow(RangeError);
  });
});
