import { expect, it } from "vitest";
import { chordDiagram, circletDiagram, curvePath, ribbonPath, sectorPath } from "./layout";

const locus = (start: number, end: number) => ({ chr: "chr2", start, end });

it("allocates one diagonal and one undirected ribbon with signed score totals", () => {
  const pairs = [
    { a: "chr2", b: "chr2", score: 5, count: 7 },
    { a: "chr2", b: "chr10", score: -5, count: 1 },
    { a: "chr10", b: "chr10", score: 0, count: 2 },
  ];
  const { sectors, bands } = chordDiagram(pairs, "score");
  expect(sectors.map(s => s.chr)).toEqual(["chr2", "chr10"]);
  expect(bands.map(b => b.value)).toEqual([5, -5]);
  expect(bands[0].from).toBe(bands[0].to);
  expect(bands[1].from.start).toBeCloseTo(bands[0].from.end);
  expect(sectors[0].end - sectors[0].start).toBeCloseTo(2 * (sectors[1].end - sectors[1].start));
  expect(chordDiagram(pairs, "count").bands.map(b => b.value)).toEqual([7, 1, 2]);
  expect(chordDiagram(pairs.slice(-1), "score")).toEqual({ sectors: [], bands: [] });
});

it("clips flanks to the ring and projects reverse segments in display order", () => {
  const link = { locus1: locus(91, 114), locus2: locus(210, 220), score: 0 };
  const { sectors, bands } = circletDiagram([link], [locus(100, 150), { ...locus(200, 250), reverse: true }], 5, 500);
  expect(bands[0].from.start).toBe(sectors[0].start);
  const span = sectors[1].end - sectors[1].start;
  expect(bands[0].to.start).toBeCloseTo(sectors[1].start + 0.5 * span);
  expect(bands[0].to.end).toBeCloseTo(sectors[1].start + 0.9 * span);
  expect([ribbonPath(bands[0]), curvePath(bands[0]), sectorPath(sectors[1])].join("")).not.toMatch(/NaN|Infinity/);
});

it("limits the drawn curves by absolute score, never duplicates repeated loci and preserves input order", () => {
  const links = [1, -9, 3].map(score => ({ locus1: locus(10, 11), locus2: locus(10, 11), score }));
  const { bands } = circletDiagram(links, [locus(0, 50), locus(0, 50)], 0, 2);
  expect(bands.map(b => b.value)).toEqual([3, -9]);
  expect(links.map(b => b.score)).toEqual([1, -9, 3]);
  expect(curvePath(bands[0])).toContain("C");
});
