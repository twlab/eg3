import { expect, it, vi } from "vitest";
import type { ITrackModel } from "wuepgg3-track";
import { SUPPORTED_TRACK_TYPES } from "wuepgg3-track/src/models/trackTypes";
import { shareTrackFiles } from "./shareTrackFiles";

const base = "https://example.org/";
const url = base + "data.gz";
const data = { role: "data", url, range: true };
const index = { role: "index", url: url + ".tbi", range: false };

function track(type: string, patch: Partial<ITrackModel> = {}): ITrackModel {
  return { id: 1, name: type, type, metadata: {}, isSelected: false, url, ...patch };
}

it("covers all file-backed track types registered by EG3", () => {
  const noFile = SUPPORTED_TRACK_TYPES.filter(type => shareTrackFiles(track(type)).length === 0);
  expect(noFile.sort()).toEqual([
    "dynamic", "dynamicbed", "dynamichic", "dynamiclongrange", "geneannotation", "matplot", "ruler", "snp",
  ]);
});

it("uses the actual coordinate index for each indexed reader", () => {
  for (const type of ["bed", "bedGraph", "refBed", "genomealign", "vcf", "dbedgraph", "omeroidr"]) {
    expect(shareTrackFiles(track(type))).toEqual([data, index]);
  }
  expect(shareTrackFiles(track("BAM"))).toEqual([data, { ...index, url: url + ".bai" }]);
  for (const type of ["bed", "vcf", "bam"]) {
    const indexUrl = base + "separate?rev=2";
    expect(shareTrackFiles(track(type, { indexUrl }))).toEqual([data, { ...index, url: indexUrl }]);
  }
  const versioned = url + "?v=1";
  expect(shareTrackFiles(track("bed", { url: versioned }))[1].url).toBe(versioned + ".tbi");
});

it("checks only a configured refBed name index, independently of the coordinate index", () => {
  const searchIndex = base + "names.tsv.gz";
  const indexUrl = base + "genes.csi?rev=1";
  expect(shareTrackFiles(track("", { filetype: "refBed", indexUrl, options: { searchIndex } }))).toEqual([
    data, { ...index, url: indexUrl }, { role: "names", url: searchIndex, range: false },
  ]);
  expect(shareTrackFiles(track("refbed", { options: { searchIndex: "" } }))).toEqual([data, index]);
});

it("uses the Trix directory rule without copying query parameters onto an inferred address", () => {
  const ix = base + "genes.ix";
  const trix = (searchTrix: string, searchTrixIndex?: string) =>
    shareTrackFiles(track("bigGenePred", { options: { searchTrix, searchTrixIndex } }));
  expect(trix(ix)).toEqual([data, { role: "names", url: ix, range: true },
    { role: "names", url: ix + "x", range: false }]);
  expect(trix(ix + "?v=2").map(f => f.url)).toEqual([url, ix + "?v=2"]);
  expect(trix(ix + "?v=2", base + "directory").map(f => f.url))
    .toEqual([url, ix + "?v=2", base + "directory"]);
});

it("identifies only the unindexed 4DN boundary exception", () => {
  const boundary = "https://4dn-open-data-public.s3.amazonaws.com/fourfront-webprod/wfoutput/1d071487-fc3d-46fd-b652-b5d322b726ae/4DNFI4DXOG39.bed.gz";
  const options = { unindexedBed: true };
  expect(shareTrackFiles(track("bed", { url: boundary, options })))
    .toEqual([{ role: "data", url: boundary, range: false }]);
  expect(shareTrackFiles(track("bed", { options }))).toEqual([data, index]);
  expect(shareTrackFiles(track("bed", { url: boundary, indexUrl: index.url, options })))
    .toEqual([{ ...data, url: boundary }, index]);
});

it("does not inspect arbitrary fields, service tracks or unrelated index settings", () => {
  const extra = { indexUrl: url + ".tbi", datahub: base, metadata: { link: base }, options: { searchIndex: base } };
  for (const type of ["geneAnnotation", "snp", "ruler", "unknown"]) {
    expect(shareTrackFiles(track(type, extra))).toEqual([]);
  }
  for (const type of ["bigWig", "bigBed", "bigInteract", "rgbpeak", "hic", "g3d", "repeatmasker"]) {
    expect(shareTrackFiles(track(type, extra))).toEqual([data]);
  }
  expect(shareTrackFiles(track("bed", { url: "" }))).toEqual([]);
});

it("checks the members of a shared group and skips an entire omitted group", () => {
  const members = [track("bigWig"), track("bedgraph", { url: base + "signal.gz" })];
  for (const type of ["dynamic", "matplot"]) {
    const group = track(type, { url: base + "unused", tracks: members });
    expect(shareTrackFiles(group).map(file => file.url)).toEqual([url, base + "signal.gz", base + "signal.gz.tbi"]);
    const local = track("bed", { fileObj: new File([], "local.bed.gz") });
    const mixed = { ...group, tracks: [group, local] };
    expect(shareTrackFiles(mixed)).toEqual([]);
    expect(shareTrackFiles({ ...group, files: [{} as File] })).toEqual([]);
  }
});

it("matches track URL resolution and preserves invalid addresses for validation", () => {
  vi.stubGlobal("location", { origin: "https://mirror.example" });
  try {
    const mapped = shareTrackFiles(track("bed", { url: "/tracks/peaks.gz", indexUrl: "/index.tbi" }));
    expect(mapped.map(f => f.url)).toEqual(["https://mirror.example/tracks/peaks.gz", "https://mirror.example/index.tbi"]);
    expect(shareTrackFiles(track("bigWig", { url: "https://www.dropbox.com/a.bw" }))[0].url)
      .toBe("https://dl.dropboxusercontent.com/a.bw");
    expect(shareTrackFiles(track("refbed", {
      url: "//[", indexUrl: "broken", options: { searchIndex: "invalid" },
    })).map(f => f.url)).toEqual(["//[", "broken", "invalid"]);
  } finally {
    vi.unstubAllGlobals();
  }
});
