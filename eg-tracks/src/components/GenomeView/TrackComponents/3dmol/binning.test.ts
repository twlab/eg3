import { describe, expect, it } from "vitest";
import { findAtomsWithRegion, reg2bin, reg2bins } from "./binning";

describe("3D track bin lookups", () => {
  it("uses half-open bounds when a query ends on a bin boundary", () => {
    const boundary = 1 << 14;
    expect(reg2bins(0, boundary)).toEqual([0, 1, 9, 73, 585, 4681]);
    expect(reg2bins(boundary - 1, boundary + 1)).toEqual([
      0, 1, 9, 73, 585, 4681, 4682,
    ]);
  });

  it("handles invalid and out-of-range intervals without traversing invalid bins", () => {
    expect(reg2bins(NaN, 1)).toEqual([]);
    const limit = 1 << 29;
    expect(reg2bins(limit + 1, limit + 2)).toEqual([0]);
    expect(reg2bins(limit - 1, limit + 2)).toEqual(reg2bins(limit - 1, limit));
  });

  it("places a label centered on an atom boundary in the atom starting there", () => {
    const left = { properties: { start: 0 } };
    const right = { properties: { start: 100 } };
    const keeper = { a: { chr1: { [reg2bin(0, 100)]: [left, right] } } };
    expect(findAtomsWithRegion(keeper, "chr1", 99, 100, 100, ["a"])).toEqual([left]);
    expect(findAtomsWithRegion(keeper, "chr1", 99, 101, 100, ["a"])).toEqual([right]);
  });

  it("returns one matching atom for each visible haplotype", () => {
    const atom = { properties: { start: 0 } };
    const second = { properties: { start: 10 } };
    const bin = reg2bin(0, 100);
    const keeper = {
      a: { chr1: { [bin]: [atom, second] } },
      b: { chr1: { [bin]: [second] } },
    };
    expect(findAtomsWithRegion(keeper, "chr1", 10, 20, 100, ["a", "b"])).toEqual([atom, second]);
    expect(findAtomsWithRegion(keeper, "chr1", 10, 20, 100, ["b"])).toEqual([second]);
  });
});
