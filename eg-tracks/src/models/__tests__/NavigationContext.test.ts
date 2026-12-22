import { describe, expect, it } from "vitest";
import ChromosomeInterval from "../ChromosomeInterval";
import { Feature } from "../Feature";
import NavigationContext from "../NavigationContext";

describe("navigation within a large region set", () => {
  // The last four windows overlap, appear out of genomic order and include
  // the same locus on both strands. Alignment gaps can split a label in two.
  const feature = (label: string, start: number, end: number, strand = "+") =>
    new Feature(label, new ChromosomeInterval("chr1", start, end), strand);
  const set = new NavigationContext("peaks", [
    ...Array.from({ length: 80 }, (_, i) =>
      feature(`peak-${i}`, 1000 + 10 * i, 1010 + 10 * i)),
    feature("chr1", 50, 90, "-"), // 800–840
    NavigationContext.makeGap(3),
    feature("short", 62, 64), // 843–845
    feature("chr1", 50, 90), // 845–885
    feature("long", 0, 100), // 885–985
  ]);

  it("clips the viewport to each segment in display order, with or without gaps", () => {
    const loci = (start: number, end: number, gaps = true) =>
      set.getFeaturesInInterval(start, end, gaps).map(segment => segment.getLocus());
    expect(loci(839, 846)).toMatchObject([
      { chr: "chr1", start: 50, end: 51 },
      { chr: "", start: 0, end: 3 },
      { chr: "chr1", start: 62, end: 64 },
      { chr: "chr1", start: 50, end: 51 },
    ]);
    expect(loci(840, 843, false)).toEqual([]);
    expect(loci(841, 845, false)).toMatchObject([{ start: 62, end: 64 }]);
    expect(loci(843, 843)).toEqual([]);
    expect(loci(-30, 1)).toMatchObject([{ start: 1000, end: 1001 }]);
    expect(loci(984, 990)).toMatchObject([{ start: 99, end: 100 }]);
    expect(loci(985, 990)).toEqual([]);
    expect(() => loci(846, 845)).toThrow(RangeError);
  });

  it("finds nested and repeated genomic matches in display order at half-open edges", () => {
    const positions = (start: number, end: number) =>
      set.convertGenomeIntervalToBases({ chrom: "chr1", start, end })
        .map(interval => [interval.start, interval.end]);
    expect(positions(63, 66)).toEqual([[824, 827], [844, 845], [858, 861], [948, 951]]);
    expect(positions(64, 65)).toEqual([[825, 826], [859, 860], [949, 950]]);
    expect(positions(90, 91)).toEqual([[975, 976]]);
    expect(positions(100, 1000)).toEqual([]);
  });

  it("keeps the first matching label ahead of chromosome fallback", () => {
    expect(set.parse("chr1")).toMatchObject({ start: 817, end: 823 });
    expect(set.parse("chr1:64-66")).toMatchObject({ start: 824, end: 827 });
    expect(set.parse("chr1:65-long:88")).toMatchObject({ start: 825, end: 973 });
    expect(set.parse("short:64-66", { exactInterval: true })).toBeUndefined();
  });
});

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
