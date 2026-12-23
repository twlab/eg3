import { describe, expect, it } from "vitest";
import BinIndexer from "../BinIndexer";
import { reg2bin, reg2bins } from "../binning";

describe("local text track index", () => {
  const block = 2 ** 29;
  const record = (start: number, end: number) => ({ chr: "chr1", start, end });
  const left = record(block - 1, block);
  const right = record(block, block + 1);
  const spanning = record(block - 1, block + 1);
  const far = record(3_000_000_000, 3_000_000_010);
  const index = new BinIndexer([left, right, spanning, far], (item: ReturnType<typeof record>) => item);
  index.init();

  it("preserves ordinary UCSC bins and searches both sides of a block boundary once", () => {
    expect(reg2bin(0, 1)).toBe(4681);
    expect(reg2bins(0, 1)).toEqual([0, 1, 9, 73, 585, 4681]);
    expect(index.get("chr1", block - 1, block)).toEqual([spanning, left]);
    expect(index.get("chr1", block, block + 1)).toEqual([spanning, right]);
    expect(index.get("chr1", block - 1, block + 1)).toEqual([spanning, left, right]);
  });

  it("handles narrow queries above 2^29 and 2^31 without enumerating the whole chromosome", () => {
    expect(reg2bins(600_000_000, 600_000_100)).toHaveLength(6);
    expect(index.get("chr1", far.start, far.end)).toEqual([spanning, far]);
    expect(index.get("chr1", 0, far.end)).toHaveLength(4);
    expect(index.get("chr1", Infinity, Infinity)).toEqual([]);
  });
});
