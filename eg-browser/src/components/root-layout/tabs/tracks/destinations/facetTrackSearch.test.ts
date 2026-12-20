import { expect, it } from "vitest";
import { indexFacetTracks } from "./facetTrackSearch";

const track = {
  name: "sample001", label: "Astrocyte signal", type: "bigwig", datahub: "Eye atlas",
  id: 1, isSelected: false, url: "https://example.org/signal.bw",
  metadata: { genome: "hg38", Sample: ["Retina", { name: "Glia" }], Assay: "ATAC", Replicate: 3 },
};
const other = { ...track, id: 2, name: "sample002", label: "Astrocyte peaks", type: "bigbed" };

it("filters immediately, replaces the query and restores all original rows on clear", () => {
  const rows = [track, other];
  const search = indexFacetTracks(rows);
  expect(search("unmatched-label")).toEqual({ matches: [], similar: false });
  expect(search("peaks").matches).toEqual([other]);
  expect(search("signal").matches).toEqual([track]);
  expect(search("  ").matches).toBe(rows);
});

it("matches words across fields and preserves distinct rows that reference the same file", () => {
  const search = indexFacetTracks([track, other]);
  expect(search(" GLIA   sample001 bigwig HG38 atlas 3 atac ")).toEqual({ matches: [track], similar: false });
  expect(search("atac glia").matches).toEqual([track, other]);
  expect(search("glia hg19").matches).toEqual([]);
  expect(search("example.org").matches).toEqual([]);
});

it("marks spelling suggestions and keeps them out of direct matches", () => {
  const search = indexFacetTracks([track, other]);
  expect(search("AstrocytX")).toEqual({ matches: [track, other], similar: true });
  expect(search("sample001")).toEqual({ matches: [track], similar: false });
  expect(indexFacetTracks([other])("signal").matches).toEqual([]);
});

it("distinguishes identically named 4DN files by accession without matching unrelated details", () => {
  const one = { ...track, details: { accession: "4DNFIYT914XX", internal: "unrelated" } };
  const two = { ...track, url: "https://example.org/other.bw", details: { accession: "4DNFI4FY4TX6" } };
  const search = indexFacetTracks([one, two]);
  expect(search("4dnfiyt914xx")).toEqual({ matches: [one], similar: false });
  expect(search("unrelated").matches).toEqual([]);
});
