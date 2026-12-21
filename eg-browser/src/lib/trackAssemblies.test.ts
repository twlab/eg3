import { expect, it } from "vitest";
import { trackAssemblies } from "./trackAssemblies";

it("offers the same assemblies for catalog, remote and restored alignments, primary first", () => {
  expect(trackAssemblies({ genomeId: "hg38", tracks: [
    { filetype: "genomealign", querygenome: "mm10", metadata: { genome: "hg38" } },
    { type: "genomealign", querygenome: "mm10" },
    { type: "genomeAlign", metadata: { genome: "panTro6" } },
    { filetype: "genomealign", querygenome: "hg38" },
  ] })).toEqual(["hg38", "mm10", "panTro6"]);
});

it("ignores unrelated track metadata and prefers an explicit type over filetype", () => {
  expect(trackAssemblies(null)).toEqual([]);
  expect(trackAssemblies({ genomeId: "hg19", tracks: [
    { type: "bigwig", metadata: { genome: "mm9" } },
    { type: "bed", filetype: "genomealign", querygenome: "mm10" },
    { type: "genomealign" },
  ] })).toEqual(["hg19"]);
});
