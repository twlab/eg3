import { expect, it } from "vitest";
import { parseSiteGenome } from "../genome-hub/SiteGenome";
import { moveRegion, parseRegion } from "./region";

const config = parseSiteGenome({
  id: "mini",
  chromosomes: [{ name: "chr1", length: 20 }, { name: "scaffold-2.1", length: 12345 }],
  defaultRegion: "chr1:1-20",
}, "mini");

it("round trips a single base on a hyphenated contig without coordinate drift", () => {
  const locus = parseRegion(config, "  scaffold-2.1: 12,345 - 12,345  ");
  expect(locus).toEqual({
    chr: "scaffold-2.1", start: 12345, end: 12345, length: 12345,
    region: "scaffold-2.1:12345-12345",
  });
  // The internal interval starts after chr1 and uses zero-based half-open offsets.
  expect(config.navContext.parse(locus.region)).toMatchObject({ start: 12364, end: 12365 });
  expect(moveRegion(locus, 0.5)).toBe(locus.region);
  expect(moveRegion(locus, 1, 0.5)).toBe(locus.region);
  expect(moveRegion(locus, 1, -0.5)).toBe("scaffold-2.1:12344-12344");
  expect(moveRegion(locus, 2)).toBe("scaffold-2.1:12344-12345");
});

it("clips navigation at both contig boundaries without changing the requested span", () => {
  const first = parseRegion(config, "chr1:1-1");
  expect(config.navContext.parse(first.region)).toMatchObject({ start: 0, end: 1 });
  expect(moveRegion(first, 1, -0.5)).toBe(first.region);
  expect(moveRegion(first, 2)).toBe("chr1:1-2");
  const middle = parseRegion(config, "chr1:6-15");
  expect(moveRegion(middle, 0.5)).toBe("chr1:9-13");
  expect(moveRegion(middle, 1, -0.5)).toBe("chr1:1-10");
  expect(moveRegion(middle, 1, 0.5)).toBe("chr1:11-20");
  expect(moveRegion(middle, 3)).toBe("chr1:1-20");
});

it("rejects malformed, cross-contig and out-of-bounds inputs instead of clipping", () => {
  for (const region of [
    "", "chr1", "chr1:0-1", "chr1:12-4", "chr1:1-21", "chr1:1-2.5", "missing:1-2",
    "scaffold-2.1:1-123,45", "chr1:10-scaffold-2.1:20", "__proto__:1-2",
  ]) expect(() => parseRegion(config, region)).toThrow(RangeError);
});
