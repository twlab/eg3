import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { listUcscHubs, loadUcscHub, type UcscHub } from "./ucscPublicHubs";

const hub: UcscHub = {
  url: "http://ftp.ebi.ac.uk/pub/databases/gencode/update_trackhub/hub.txt",
  name: "GENCODE Annotation Updates",
  description: "Annotations",
  genomes: ["hg38", "mm10"],
};
const signal = new AbortController().signal;
const request = vi.fn();
const file = (name: string) => "https://tracks.example.org/hg38/" + name;
const row = (type: string, name: string) => ({ type, bigDataUrl: file(name) });

beforeEach(() => {
  vi.stubGlobal("fetch", request.mockReset());
});
afterEach(() => {
  vi.unstubAllGlobals();
});

function load(hg38: object) {
  request.mockResolvedValueOnce(Response.json({ hubUrl: hub.url, hg38 }));
  return loadUcscHub(hub, "hg38", signal);
}

it("uses the public UCSC index, with exact assembly IDs and no file requests", async () => {
  const descriptor = {
    hubUrl: hub.url, shortLabel: hub.name, longLabel: " <b>Annotations</b> ",
    dbList: "hg38, mm10,hg38,,",
  };
  request.mockResolvedValueOnce(Response.json({ publicHubs: [
    descriptor,
    { ...descriptor, hubUrl: "https://hub.example.org/hub.txt", dbList: "GCA_009914755.4,hg38reps," },
    { ...descriptor, hubUrl: "https://user:pass@private.example.org/hub.txt" },
    { ...descriptor, dbList: " , , " },
    { ...descriptor, dbList: null }, null,
  ] }));
  const hubs = await listUcscHubs(signal);
  expect(hubs).toEqual([hub, { ...hub, url: "https://hub.example.org/hub.txt", genomes: ["GCA_009914755.4", "hg38reps"] }]);
  expect(request).toHaveBeenCalledWith("https://api.genome.ucsc.edu/list/publicHubs", {
    credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", signal,
  });
  await expect(loadUcscHub(hubs[1], "hg38", signal)).rejects.toThrow(/assembly/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("uses legacy hub URLs only as encoded UCSC IDs and never copies executable or auto-load settings", async () => {
  const { tracks, skipped } = await load({
    GENCODE_Human_Updates: {
      ...row("bigBed 12 + 9", "hg38.bb"),
      shortLabel: "GENCODE Updates", longLabel: "GENCODE Annotation Updates", itemRgb: "on",
      group: "hub_290859", showOnHubLoad: true, visibility: "full", options: { label: "other" },
      metadata: { genome: "hg19" }, tracks: [{}], queryEndpoint: { endpoint: file("outside") },
    },
    JASPAR2026_TFBS_hg38: { ...row("bigBed 6 +", "jaspar.bb"), filterValues: "ignore" },
  });
  expect(request).toHaveBeenCalledTimes(1);
  expect(request).toHaveBeenCalledWith(
    "https://api.genome.ucsc.edu/list/tracks?hubUrl=" + encodeURIComponent(hub.url) + ";genome=hg38;trackLeavesOnly=1",
    expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer", signal }),
  );
  expect(skipped).toBe(0);
  expect(tracks[0]).toEqual({
    url: file("hg38.bb"), type: "bigbedcolor", name: "GENCODE Updates", showOnHubLoad: false,
    metadata: { Group: hub.name, Sample: hub.name, Assay: "bigBed", "UCSC track": "GENCODE_Human_Updates", Description: hub.name },
  });
  expect(tracks[1]).toMatchObject({ type: "bigbed", name: "JASPAR2026_TFBS_hg38" });
});

it("keeps one file across duplicate composite views, with sample and assay facets", async () => {
  const chromatin = {
    ...row("bigBed 9", "CS13_12383_15state.bb"), shortLabel: "CS13_12383_15state",
    parent: "HeartChromHMMStates off", subGroups: "view=15state sampleType=CS13_12383",
  };
  const { tracks, skipped } = await load({
    CS13_12383_15state: chromatin,
    CS13_12383_15state_S: { ...chromatin, parent: "OrganizedBySample" },
    signal: row("bigWig 0 100", "a.bw"),
    genes: row("bigGenePred", "a.bb"),
    peaks: row("bigNarrowPeak", "peaks.bb"),
    loops: row("bigInteract", "links.bb"),
    contacts: row("hic", "contacts.hic"),
    reads: { ...row("bam", "reads.bam"), bigDataIndex: file("reads.bai") },
    variants: { ...row("vcfTabix", "variants.vcf.gz"), bigDataIndex: file("other.tbi") },
    regions: row("bedTabix", "intervals.bed.gz"),
  });
  expect(skipped).toBe(1);
  expect(tracks.map(t => t.type)).toEqual(["bigbed", "bigwig", "biggenepred", "bigbed", "biginteract", "hic", "bam", "vcf", "bed"]);
  expect(tracks[0].metadata).toMatchObject({ Group: "HeartChromHMMStates", Sample: "CS13_12383", Assay: "15state" });
  expect(tracks[1].metadata.Sample).toBe(hub.name);
  expect(tracks[6].indexUrl).toBe(file("reads.bai"));
  expect(tracks[7].indexUrl).toBe(file("other.tbi"));
  expect(tracks.every(track => !track.showOnHubLoad)).toBe(true);
});

it("enables bigGenePred search only with both a transcript name index and a public Trix index", async () => {
  const genes = { ...row("bigGenePred", "a.bb"), searchIndex: "geneName,name", searchTrix: file("a.ix") };
  const { tracks } = await load({
    genes,
    noName: { ...genes, bigDataUrl: file("b.bb"), searchIndex: "geneName" },
    noTrix: { ...genes, bigDataUrl: file("c.bb"), searchTrix: "../unsafe.ix" },
    otherFormat: { ...genes, bigDataUrl: file("d.bb"), type: "bigBed 12 + 9" },
  });
  expect(tracks.map(track => track.options)).toEqual([{ searchTrix: file("a.ix") }, undefined, undefined, undefined]);
});

it("skips unsupported formats, containers, CRAM, and non-public URLs or indexes", async () => {
  const bad = {
    container: { type: "bigWig" }, empty: null, broken: { type: 4, bigDataUrl: file("no") },
    unsupported: row("bigMaf", "a.bb"), cram: row("bam", "a.cram"),
    badIndex: { ...row("bam", "b.bam"), bigDataIndex: "http://tracks.example.org/b.bai" },
    badFormat: { ...row("bam", "c.bam"), bigDataIndex: file("c.csi") },
    ...[
      "http://hgwdev.gi.ucsc.edu/file.bw", "ftp://tracks.example.org/file.bw", "javascript:bad",
      "../a.bw", "//tracks.example.org/b.bw", "https://localhost/c.bw", "https://127.0.0.1/d.bw",
      "https://[::1]/e.bw", "https://user:pass@tracks.example.org/f.bw", file("g.bw?token=abc"),
    ].map(bigDataUrl => ({ type: "bigWig", bigDataUrl })),
  };
  expect(await load(bad)).toEqual({ tracks: [], skipped: Object.keys(bad).length });
});

it("rejects missing or mismatched listings, HTTP errors and cancellations without retries", async () => {
  const aborted = new DOMException("Aborted", "AbortError");
  request.mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ hubUrl: hub.url, mm10: {} }))
    .mockResolvedValueOnce(Response.json({ hubUrl: file("other.txt"), hg38: {} }))
    .mockResolvedValueOnce(Response.json({}, { status: 429 }))
    .mockRejectedValueOnce(aborted);
  await expect(listUcscHubs(signal)).rejects.toThrow(/list/);
  await expect(loadUcscHub(hub, "hg38", signal)).rejects.toThrow(/listing/);
  await expect(loadUcscHub(hub, "hg38", signal)).rejects.toThrow(/listing/);
  await expect(listUcscHubs(signal)).rejects.toThrow(/429/);
  await expect(listUcscHubs(signal)).rejects.toBe(aborted);
  expect(request).toHaveBeenCalledTimes(5);
});
