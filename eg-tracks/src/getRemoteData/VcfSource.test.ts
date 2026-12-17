import { afterEach, expect, it, vi } from "vitest";
import VcfSource from "./VcfSource";

// Keep the data-source test independent of browser-only worker dependencies.
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));

afterEach(() => {
  vi.restoreAllMocks();
});

it("includes the first base of a VCF query and converts POS only once", async () => {
  const source = new VcfSource([
    new File([], "track.vcf.gz"),
    new File([], "track.vcf.gz.tbi"),
  ]);
  vi.spyOn(source.vcf, "getHeader").mockResolvedValue(
    "##fileformat=VCFv4.2\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\tFORMAT\tsample",
  );
  // Stub the index read but keep Tabix's real VCF interval filtering.
  const metadata = {
    format: "VCF",
    coordinateType: "1-based-closed",
    columnNumbers: { ref: 1, start: 2, end: 0 },
    metaChar: "#",
    refNameToId: { "1": 0 },
    refIdToName: ["1"],
  };
  const lines = [
    "1\t100\t.\tT\tA\t.\tPASS\t.\tGT\t0/1",
    "1\t101\t.\tA\tC\t.\tPASS\t.\tGT\t0/1",
    "1\t102\t.\tGA\tG\t.\tPASS\t.\tGT\t1/1",
    "1\t104\t.\tG\tT\t.\tPASS\t.\tGT\t0/1",
  ];
  vi.spyOn(source.vcf, "getLines").mockImplementation(
    async (chr, start, end, callback) => {
      if (start == null || end == null || typeof callback !== "function") {
        throw new Error("Expected a bounded interval and a line callback.");
      }
      lines.forEach((line, index) => {
        if (source.vcf.checkLine(metadata, chr, start, end, line).overlaps) {
          callback(line, index);
        }
      });
    },
  );

  const [group] = await source.getData(
    [{ chr: "chr1", start: 100, end: 103 }],
    1,
    { ensemblStyle: true },
  );

  expect(group.chr).toBe("chr1");
  expect(group.data).toMatchObject([
    { POS: 101, start: 100, end: 101 },
    { POS: 102, start: 101, end: 103 },
  ]);
  expect(group.data[0].SAMPLES.sample.GT).toEqual(["0/1"]);
});
