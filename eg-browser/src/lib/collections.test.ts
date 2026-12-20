import { expect, it } from "vitest";
import { categoriesFor, collectionSource, projectsFor } from "./collections";

it("shows collections only for supported, non-custom assemblies", () => {
  expect(projectsFor({ genomeId: "hg38" })).toEqual(["ENCODE", "4DN"]);
  expect(projectsFor({ genomeId: "hg38", customGenome: true })).toEqual([]);
  expect(projectsFor({ genomeId: "hg19" })).toEqual(["ENCODE"]);
  expect(projectsFor({ genomeId: "galGal5" })).toEqual(["4DN"]);
  for (const genomeId of ["hg380", "GCF_000001405.40", "__proto__", ""]) {
    expect(projectsFor({ genomeId })).toEqual([]);
  }
});

it("resolves only existing assembly and category pairs", () => {
  expect(categoriesFor("ENCODE", "mm9")).toEqual(["signals", "hic"]);
  expect(categoriesFor("ENCODE", "ce11")).toEqual(["chip", "other"]);
  expect(categoriesFor("ENCODE", "dm6")).toEqual(["chip", "other"]);
  expect(categoriesFor("ENCODE", "mm10")).toEqual(["chip", "signals", "hic", "other"]);
  expect(collectionSource("mm10", "4dn", null).url).toMatch(/4dn_GRCm38_tracks\.txt$/);
  expect(collectionSource("danRer11", "4dn", null).assembly).toBe("GRCz11");
  expect(collectionSource("hg19", "chip", "https://mirror.org/site/index.json").url)
    .toBe("https://mirror.org/site/hg19/collections/encode-chip.json");
  expect(() => collectionSource("mm9", "chip", null)).toThrow();
  expect(() => collectionSource("hg19", "4dn", null)).toThrow();
});
