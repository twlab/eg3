import { expect, it } from "vitest";
import { batchTracks } from "./batch";

const host = "https://data.example.org/chr1/";

it("keeps data row order, infers common file types, and leaves unknown types for review", () => {
  const files = [
    "a.bW", "a.bigWig", "b.bedGraph.gz", "b.BED.GZ", "b.bb", "genes.bigGenePred.bb",
    "signal.rgbPeak.bb", "interactions.hic", "other.vcf.bgz", "other.gz", "other.tsv", "other",
  ];
  const { tracks, errors } = batchTracks(["", "  ", ...files.map(f => " " + host + f + " ")], false);
  expect(errors).toEqual([]);
  expect(tracks.map(t => t.name)).toEqual(files);
  expect(tracks.map(t => t.type)).toEqual([
    "bigwig", "bigwig", "bedgraph", "bed", "bigbed", "biggenepred",
    "rgbpeak", "hic", "vcf", "", "", "",
  ]);
});

it("matches full local filenames in any order and ignores the hub configuration", () => {
  const data = "Example genes.refBed.gz";
  const files = [data + ".names.tsv.gz", "hub.config.json", "reads.bam.bai", data + ".tbi", "reads.bam", data];
  expect(batchTracks(files, true)).toEqual({
    tracks: [
      { name: "reads.bam", url: "reads.bam", type: "bam", indexUrl: "reads.bam.bai" },
      { name: data, url: data, type: "refbed", indexUrl: data + ".tbi", searchIndex: data + ".names.tsv.gz" },
    ],
    errors: [],
  });
});

it("keeps independently supplied URLs intact without creating unrequested indexes", () => {
  const a = host + "genes.refbed.gz";
  const b = host + "subdir/genes.refbed.gz";
  expect(batchTracks([a + ".csi?v=3", b, a + "?v=2", a + ".names.tsv.gz?v=4"], false)).toEqual({
    tracks: [
      { url: b, name: "genes.refbed.gz", type: "refbed" },
      { url: a + "?v=2", name: "genes.refbed.gz", type: "refbed",
        indexUrl: a + ".csi?v=3", searchIndex: a + ".names.tsv.gz?v=4" },
    ],
    errors: [],
  });
});

it.each(["genes", "genes.bb"])("recognizes %s.ix and its directory beside genes.bb", stem => {
  const data = host + "genes.bb";
  const ix = host + stem + ".ix";
  expect(batchTracks([ix + "x", data, ix], false)).toEqual({
    tracks: [{ url: data, name: "genes.bb", type: "biggenepred", searchTrix: ix, searchTrixIndex: ix + "x" }],
    errors: [],
  });
});

it("flags duplicate data and orphaned or conflicting indexes instead of silently overwriting", () => {
  const f = host + "a.refbed.gz";
  const { tracks, errors } = batchTracks([
    f, f, f + ".tbi", f + ".csi", host + "A.refbed.gz.names.tsv.gz", host + "subdir/a.refbed.gz.tbi",
  ], false);
  expect(tracks).toHaveLength(1);
  expect(tracks[0].indexUrl).toBe(f + ".tbi");
  expect(tracks[0].searchIndex).toBeUndefined();
  expect(errors).toHaveLength(4);
});

it("requires a unique matching Trix track and a primary .ix file", () => {
  const urls = ["a.bb", "a.bigBed", "a.ix", "b.bb", "b.ixx"].map(name => host + name);
  const { tracks, errors } = batchTracks(urls, false);
  expect(tracks.every(t => !t.searchTrix)).toBe(true);
  expect(errors).toEqual(["Ambiguous index: a.ix", "Missing .ix file for b.bb"]);
});

it("reports each index without creating data rows when only sidecars were selected", () => {
  const files = ["genes.refbed.gz.tbi", "genes.refbed.gz.names.tsv.gz", "reads.bam.bai", "a.csi", "b.ix", "b.ixx"];
  expect(batchTracks(files, true)).toEqual({
    tracks: [], errors: files.map(name => "No matching track for " + name),
  });
});

it("does not silently use incompatible sidecars", () => {
  const files = ["a.vcf.gz", "a.vcf.gz.bai", "b.bam", "b.bam.tbi", "c.bw", "c.bw.names.tsv.gz"];
  const { tracks, errors } = batchTracks(files, true);
  expect(errors).toHaveLength(3);
  expect(tracks.every(t => !t.indexUrl && !t.searchIndex)).toBe(true);
});
