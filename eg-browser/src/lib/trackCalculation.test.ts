import { expect, it } from "vitest";
import { bedGraphResult, calculationWindows } from "./trackCalculation";

it("takes the genomic union of repeated and overlapping windows without joining neighbors", () => {
  const loci = [
    { chr: "chrY", start: 5, end: 8 }, { chr: "chr1", start: 20, end: 45 },
    { chr: "chr1", start: 10, end: 24 }, { chr: "chr1", start: 20, end: 45 },
    { chr: "chr1", start: 48, end: 50 }, { chr: "chr1", start: 45, end: 46 },
  ];
  const before = structuredClone(loci);
  expect(calculationWindows(loci)).toEqual([
    { chr: "chr1", start: 10, end: 45 }, loci[5], loci[4], loci[0],
  ]);
  expect(loci).toEqual(before);
});

it("preserves signed scores, precision, covered zeros and half-open boundaries in the actual file", async () => {
  const result = bedGraphResult([
    { chr: "chr7", start: 0, end: 120, value: -2.125 },
    { chr: "chr7", start: 140, end: 220, value: 0 },
    { chr: "chr8", start: 9, end: 10, value: 1 / 3 },
  ]);
  expect(result).toMatchObject({ min: -2.125, max: 1 / 3, count: 3, covered: 201 });
  expect(await result.data.text()).toEqual(
    "chr7\t0\t120\t-2.125\nchr7\t140\t220\t0\nchr8\t9\t10\t0.3333333333333333\n",
  );
});
