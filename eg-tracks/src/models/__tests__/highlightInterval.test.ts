import { expect, it } from "vitest";
import ChromosomeInterval from "../ChromosomeInterval";
import Feature from "../Feature";
import NavigationContext from "../NavigationContext";
import { clipHighlight, highlightCoordinates, makeHighlight } from "../highlightInterval";

const locus = new ChromosomeInterval("chr17", 7650000, 7650200);
const set = new NavigationContext("Regions", [
  new Feature("Reverse", locus, "-"),
  new Feature("Copy", locus, "+"),
  new Feature("Other", new ChromosomeInterval("chr2", 100, 150), "+"),
]);

it("labels the selected bases on either strand and keeps distinct jump offsets", () => {
  const reverse = makeHighlight(set, { start: 62, end: 127 })!;
  const copy = makeHighlight(set, { start: 273, end: 338 })!;
  expect(highlightCoordinates(set, reverse)).toBe("chr17:7650074-7650138");
  expect(highlightCoordinates(set, copy)).toBe("chr17:7650074-7650138");
  expect(set.parse("Reverse:7650074-7650138")).toMatchObject({ start: reverse.start, end: reverse.end });
  expect(set.parse("Copy:7650074-7650138")).toMatchObject({ start: copy.start, end: copy.end });
});

it("lists every selected segment in display order, including duplicate loci", () => {
  expect(highlightCoordinates(set, { start: 150, end: 250 })).toBe(
    "chr17:7650001-7650050, chr17:7650001-7650050",
  );
  expect(highlightCoordinates(set, { start: 399, end: 401 })).toBe(
    "chr17:7650200-7650200, chr2:101-101",
  );
});

it("uses one-based addresses for ordinary genome highlights and skips alignment gaps", () => {
  const genome = new NavigationContext("Reference", [
    new Feature("chr1", new ChromosomeInterval("chr1", 0, 300), "+"),
    NavigationContext.makeGap(10),
  ]);
  expect(highlightCoordinates(genome, { start: 73, end: 138 })).toBe("chr1:74-138");
  expect(highlightCoordinates(genome, { start: 299, end: 310 })).toBe("chr1:300-300");
});

it("clips selections to the active context and rejects invalid saved intervals", () => {
  expect(clipHighlight(set, { start: -20, end: 10.5 })).toEqual({ start: 0, end: 11 });
  expect(clipHighlight(set, { start: 449, end: 460 })).toEqual({ start: 449, end: 450 });
  expect(makeHighlight(set, { start: 450, end: 500 })).toBeNull();
  expect(makeHighlight(set, { start: 100, end: 50 })).toBeNull();
  expect(makeHighlight(set, { start: NaN, end: 50 })).toBeNull();
});
