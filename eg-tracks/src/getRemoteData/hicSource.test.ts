import { describe, expect, it, vi } from "vitest";
import Chromosome from "../models/Chromosome";
import Genome from "../models/Genome";
import { HicSource } from "./hicSource";

vi.mock("hic-straw/dist/hic-straw.min.js", () => ({ default: class {} }));

describe("Hi-C bin sizes", () => {
  it.each([
    { resolutions: [10_000, 20_000, 50_000] },
    { resolutions: [50_000, 20_000, 10_000] },
    { resolutions: [20_000, 50_000, 10_000] },
  ])("selects a resolution independently of header order $resolutions", ({ resolutions }) => {
    const source = new HicSource("example.hic");
    source.metadata = { resolutions: Object.freeze(resolutions) };
    const view = (width: number) => ({ getWidth: () => width });
    expect(source.getBinSize({}, view(100_000))).toBe(10_000);
    expect(source.getBinSize({}, view(1_100_000))).toBe(20_000);
    expect(source.getBinSize({}, view(3_000_000))).toBe(50_000);
    expect(source.getBinSize({ fetchViewWindowOnly: true }, view(3_300_000))).toBe(20_000);
    expect(source.getBinSize({ binSize: 20_000 }, view(100_000))).toBe(20_000);
  });
});

describe("whole-genome Hi-C overview", () => {
  const genome = new Genome("example", [
    new Chromosome("chr1", 3100), new Chromosome("chr2", 3200), new Chromosome("chrM", 1500),
  ]).makeNavContext();

  function overview() {
    const source = new HicSource("example.hic");
    const chromosomes = [
      { index: 0, name: "All", size: 10 },
      { index: 1, name: "2", size: 3200 },
      { index: 2, name: "ALT", size: 1800 },
      { index: 3, name: "1", size: 3100 },
      { index: 4, name: "MT", size: 1900 },
    ];
    const getMatrix = vi.fn().mockResolvedValue({
      bpZoomData: [{ zoom: { binSize: 1 } }, { zoom: { binSize: 2 } }],
    });
    const getContactRecords = vi.fn().mockResolvedValue([
      { bin1: 0, bin2: 3, counts: 42 },
      { bin1: 1, bin2: 4, counts: 6 },
      { bin1: 2, bin2: 2, counts: 1 }, // unplaced contig
      { bin1: 5, bin2: 3, counts: 1 }, // beyond the file
    ]);
    source.straw = {
      getMetaData: async () => ({ chromosomes, resolutions: [1000, 500] }),
      hicFile: { getMatrix }, getContactRecords,
    };
    return { source, chromosomes, getMatrix, getContactRecords };
  }

  it("queries the actual All matrix and projects bins in file order with aliases and clipping", async () => {
    const { source, getMatrix, getContactRecords } = overview();
    const result = await source.getDataAll(genome);
    const region = { chr: "All", start: 0, end: 10 };
    expect(getMatrix).toHaveBeenCalledWith(0, 0);
    expect(getContactRecords).toHaveBeenCalledWith("NONE", region, region, "BP", 2);
    expect(source.wholeGenomeBinSize).toBe(2000);
    expect(source.currentBinSize).toBe(0);
    expect(result).toMatchObject([
      { locus1: { chr: "chr2", start: 0, end: 2000 }, locus2: { chr: "chr1", start: 1000, end: 3000 }, score: 42 },
      { locus1: { chr: "chr2", start: 2000, end: 3200 }, locus2: { chr: "chrM", start: 0, end: 1500 }, score: 6 },
    ]);
  });

  it("keeps base coordinates if All is already in bp", async () => {
    const { source, chromosomes } = overview();
    chromosomes[0].size = 10000;
    const [contact] = await source.getDataAll(genome);
    expect(contact.locus2).toMatchObject({ chr: "chr2", start: 6, end: 8 });
  });

  it("reports missing overviews without trying pairwise chromosome downloads", async () => {
    const { source, getMatrix, getContactRecords, chromosomes } = overview();
    getMatrix.mockResolvedValue(undefined);
    await expect(source.getDataAll(genome)).rejects.toThrow(/no whole-genome contact map/);
    chromosomes.shift();
    await expect(source.getDataAll(genome)).rejects.toThrow(/no whole-genome contact map/);
    expect(getMatrix).toHaveBeenCalledTimes(1);
    expect(getContactRecords).not.toHaveBeenCalled();
  });
});
