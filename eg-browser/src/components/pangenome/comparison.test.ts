import { expect, it } from "vitest";
import { checkCoverage, coveredWindow, displayRegion, examplesFor, graphChoices, initialLanes } from "./comparison";

const bounds = { contig: "chr6", sample: "S", haplotype: 1, start: 10, end: 10000,
  fragments: [{ start: 10, end: 40 }, { start: 80, end: 10000 }] };
const at = (start: number, end: number) => ({ contig: "chr6", start, end });

it("distinguishes reference haplotypes and requires exact contig names", () => {
  const path = { sample: "S", contig: "chr6", haplotype: 1, isReference: true, fragments: 1 };
  const { refs } = graphChoices([path, { ...path, haplotype: 0 }, { ...path, contig: "6" }],
    new Map([["chr6", 10000]]));
  expect(refs.get("S#1")?.get("chr6")).toBe(path);
  expect(refs.get("S#0")?.get("chr6")?.haplotype).toBe(0);
  expect(refs.get("S#1")?.has("6")).toBe(false);
  expect(initialLanes(["HG1#1", "HG11#1", "HG1#2"])).toEqual(["HG1#1", "HG1#2"]);
  expect(initialLanes(["S#1", "T#2"])).toEqual(["S#1"]);
});

it("does not treat gaps, partial views or mismatched assemblies as mapped", () => {
  expect(checkCoverage(at(40, 80), bounds, 10000)).toMatch(/outside/);
  expect(checkCoverage(at(39, 81), bounds, 10000)).toMatch(/boundary/);
  expect(checkCoverage(at(10, 40), bounds, 10000)).toBeUndefined();
  expect(checkCoverage(at(80, 81), bounds, 9999)).toMatch(/assembly/);
  expect(checkCoverage(at(0, 150001), bounds, 160000)).toMatch(/Zoom/);
  expect(coveredWindow(bounds, at(42, 43))).toEqual(at(10, 40));
  expect(displayRegion(at(0, 1))).toBe("chr6:1-1");
});

it("offers built-in coordinates only for the corresponding reference", () => {
  expect(examplesFor("hg38", true)).toBeUndefined();
  expect(examplesFor("hg19", false)).toBeUndefined();
  expect(examplesFor("t2t-chm13-v2.0", false)?.sample).toBe("CHM13");
  expect(displayRegion(examplesFor("hg38", false)!.MICB)).toBe("chr6:31502001-31505200");
});
