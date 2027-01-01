import { expect, it } from "vitest";
import { density, densityScale, nearbyBins, overviewBin, overviewWindow } from "./overview";

const chr = { name: "chr6", length: 212000, called: [100000, 0, 10000], branches: [1000, 0, 500], nodes: [2000, 0, 900] };
const data = { version: 1, chromosomes: [chr], binSize: 100000, sourceHash: "", reference: "GRCh38#0" };

it("reports whole-bin graph context, including gaps and the actual terminal bin width", () => {
  const locus = { contig: "chr6", start: 99999, end: 200000 };
  const bins = nearbyBins(data, locus, chr.length)!;
  expect(bins.map(bin => bin.overlaps)).toEqual([true, true, false]);
  expect(bins.map(bin => bin.rate)).toEqual([10, null, 50]);
  expect(bins[0]).toMatchObject({ called: 100000, branches: 1000 });
  expect(bins[2].window).toEqual({ contig: "chr6", start: 200000, end: 212000 });
  expect(nearbyBins(data, { ...locus, start: 100000 }, chr.length)?.map(b => b.overlaps)).toEqual([false, true, false]);
  expect(nearbyBins(data, locus, chr.length + 1)).toBeUndefined();
  expect(nearbyBins(data, { ...locus, contig: "6" }, chr.length)).toBeUndefined();
  expect(nearbyBins(data, { ...locus, end: chr.length + 1 }, chr.length)).toBeUndefined();
});

it("locates both high-complexity chr1 windows with two flanking bins on either side", async () => {
  const { default: hprc } = await import("./example/hprc-overview.json");
  for (const [width, covered] of [[50000, 1], [150000, 3]]) {
    const locus = { contig: "chr1", start: 144250000 - width / 2, end: 144250000 + width / 2 };
    const bins = nearbyBins(hprc, locus, 248956422)!;
    expect(bins).toHaveLength(covered + 4);
    expect(bins.filter(b => b.overlaps)).toHaveLength(covered);
    expect(bins[Math.floor(bins.length / 2)]).toMatchObject({
      window: { contig: "chr1", start: 144200000, end: 144300000 }, overlaps: true,
      branches: 19976, called: 100000, rate: 199.76,
    });
  }
});

it("pools counts with their denominators and distinguishes gaps from zero branch density", () => {
  expect(density(chr, "branches", 0, 3)).toBeCloseTo(1500 / 110);
  expect(density(chr, "branches", 1, 2)).toBeNull();
  expect(density({ ...chr, branches: [0] }, "branches", 0, 1)).toBe(0);
  expect(density(chr, "nodes", 2, 3)).toBe(90);
  expect(densityScale({ version: 1, chromosomes: [chr], binSize: 100000, sourceHash: "", reference: "" }, "branches")).toBe(50);
});

it("maps a click at 90% of chr6 by its actual length, including the short terminal bin", () => {
  expect(overviewBin(170805979, 100000, .9)).toBe(1537);
  expect(overviewBin(170805979, 100000, 1)).toBe(1708);
  expect(overviewBin(200000, 100000, 1)).toBe(1);
  expect(overviewBin(16569, 100000, .9)).toBe(0);
});

it("clips the terminal bin and zooms to the center of its actual span", () => {
  expect(overviewWindow(chr, 100000, 2, 100000)).toEqual({ contig: "chr6", start: 200000, end: 212000 });
  expect(overviewWindow(chr, 100000, 2, 10000)).toEqual({ contig: "chr6", start: 201000, end: 211000 });
});
