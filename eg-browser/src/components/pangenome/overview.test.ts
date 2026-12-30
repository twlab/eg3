import { expect, it } from "vitest";
import { density, densityScale, overviewBin, overviewWindow } from "./overview";

const chr = { name: "chr6", length: 212000, called: [100000, 0, 10000], branches: [1000, 0, 500], nodes: [2000, 0, 900] };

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
