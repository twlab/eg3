import { BigBed, BigWig } from "@gmod/bbi";
import { afterEach, expect, it, vi } from "vitest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import { loadNativeOnt, loadNativeProfile } from "./nativeProfile";

const id = "GCA_018472595.2", label = "HG00438#1", contig = "CM089172.1";
const name = label + "#" + contig;
const base = "https://hgdownload.soe.ucsc.edu/hubs/GCA/018/472/595/" + id + "/contrib/hprc2annot/";
const ontUrl = base + "methylation.bw", catUrl = base + "catGenes.bb";
const candidate = { id, label, contig, start: 100, end: 200, position: contig + ":101-200" };
const signal = new AbortController().signal;
const call = { chromId: 5, start: 110, end: 111, score: 0 };
const transcript = { chromId: 5, start: 10, end: 400,
  rest: "T1\t0\t-\t20\t390\t0\t2\t40,60,\t0,330,\tMICB\tcmpl\tcmpl\t0,2,\tcoding\tGENE1\tMICB\tcoding" };

function setup() {
  const tracks = [{ type: "bigwig", url: ontUrl }, { type: "biggenepred", url: catUrl }];
  const load = vi.fn(async () => ({
    genome: { getName: () => id, _chromosomes: [{ getName: () => contig, getLength: () => 1000000 }] },
    defaultTracks: tracks,
  }));
  const catalog = { load, isDirectoryId: (value: string) => value === id,
    hprc: [{ name: "HG00438", assemblies: [id, "GCA_018471515.2"] }] } as unknown as SiteCatalog;

  function header(chr: string, fileType: string) {
    return { fileType, fieldCount: 20, definedFieldCount: 12, refsByName: { [chr]: 5 },
      refsByNumber: { 5: { id: 5, name: chr, length: 1000000 } } };
  }
  const ont = header(name, "bigwig"), cat = header(contig, "bigbed");
  vi.spyOn(BigWig.prototype, "getHeader");
  vi.spyOn(BigBed.prototype, "getHeader");
  vi.mocked(BigWig.prototype.getHeader, { partial: true }).mockResolvedValue(ont);
  vi.mocked(BigBed.prototype.getHeader, { partial: true }).mockResolvedValue(cat);
  const calls = vi.spyOn(BigWig.prototype, "getFeatures").mockResolvedValue([call]);
  const genes = vi.spyOn(BigBed.prototype, "getFeatures").mockResolvedValue([transcript]);
  return { catalog, load, calls, genes, ont, cat, tracks, read: () => loadNativeProfile(candidate, catalog, signal) };
}

afterEach(() => vi.restoreAllMocks());

it("reads ONT alone for population rows and keeps zero, missing, failed and invalid tracks distinct", async () => {
  const { catalog, calls, genes, tracks, load } = setup();
  const read = () => loadNativeOnt(candidate, catalog, signal);
  expect((await loadNativeOnt({ ...candidate, label: "HG00438#2" }, catalog, signal)).status).toBe("unavailable");
  expect(load).not.toHaveBeenCalled();
  expect(await read()).toEqual({ status: "ok", url: ontUrl, records: [{ c: 110, value: 0 }] });
  expect(calls).toHaveBeenCalledWith(name, 100, 200, { scale: 1000, signal });
  calls.mockResolvedValueOnce([]).mockRejectedValueOnce(new Error("Read failed"));
  expect(await read()).toEqual({ status: "ok", url: ontUrl, records: [] });
  expect((await read()).status).toBe("error");
  tracks[0].url = "https://example.org/other.bw";
  expect((await read()).status).toBe("unavailable");
  expect(calls).toHaveBeenCalledTimes(3);
  expect(BigBed.prototype.getHeader).not.toHaveBeenCalled();
  expect(genes).not.toHaveBeenCalled();
});

it("reads exact unzoomed percentages and complete CAT transcripts in their native coordinate systems", async () => {
  const { calls, genes, read } = setup();
  calls.mockResolvedValueOnce([{ ...call, start: 180, end: 181, score: 100 }, call,
    { ...call, start: 99, end: 100 }, { ...call, chromId: 9 }]);
  genes.mockResolvedValueOnce([transcript, { ...transcript, chromId: 4 }, { ...transcript, end: 100 }]);
  const data = await read();
  expect(calls).toHaveBeenCalledWith(name, 100, 200, { scale: 1000, signal });
  expect(genes).toHaveBeenCalledWith(contig, 100, 200, { signal });
  expect(data.ont).toEqual({ status: "ok", url: ontUrl, records: [{ c: 110, value: 0 }, { c: 180, value: 100 }] });
  expect(data.genes).toEqual({ status: "ok", url: catUrl, records: [{
    id: "T1", name: "MICB", start: 10, end: 400, strand: "-",
    exons: [{ start: 10, end: 50 }, { start: 340, end: 400 }],
  }] });
});

it("keeps missing tracks, empty intervals and failed reads distinct", async () => {
  const { calls, genes, tracks, read } = setup();
  tracks[0].url = "https://example.org/other.bw";
  genes.mockResolvedValueOnce([]);
  expect(await read()).toEqual({
    ont: { status: "unavailable", url: ontUrl, records: [] },
    genes: { status: "ok", url: catUrl, records: [] },
  });
  expect(calls).not.toHaveBeenCalled();
  tracks[0].url = ontUrl;
  genes.mockRejectedValueOnce(new Error("Network failed"));
  const next = await read();
  expect(next.genes.status).toBe("error");
  expect(next.ont.status).toBe("ok");
});

it("rejects duplicates, summaries, invalid scores or broad records without dropping the independent CAT track", async () => {
  const { calls, read } = setup();
  for (const invalid of [[call, call], [{ ...call, summary: true }], [{ ...call, score: NaN }],
    [{ ...call, score: -1 }], [{ ...call, score: 101 }], [{ ...call, end: 112 }]]) {
    calls.mockResolvedValueOnce(invalid);
    const data = await read();
    expect(data.ont).toMatchObject({ status: "error", records: [] });
    expect(data.genes.records).toHaveLength(1);
  }
});

it("does not load mismatched phases, lengths or headers", async () => {
  const { catalog, load, calls, genes, ont, cat, read } = setup();
  for (const change of [{ label: "HG00438#2" }, { start: -1 }, { end: 150101 }]) {
    expect((await loadNativeProfile({ ...candidate, ...change }, catalog, signal)).ont.status).toBe("unavailable");
  }
  expect(load).not.toHaveBeenCalled();
  ont.refsByNumber[5].name = "HG00438#2#" + contig;
  cat.refsByNumber[5].length--;
  const data = await read();
  expect(data.genes.status).toBe("unavailable");
  expect(data.ont.status).toBe("unavailable");
  expect(calls).not.toHaveBeenCalled();
  expect(genes).not.toHaveBeenCalled();
});

it("refuses broken and oversized gene data instead of silently truncating a track", async () => {
  const { genes, read } = setup();
  for (const invalid of [[{ ...transcript, rest: "not BED12+8" }], Array(4097).fill(transcript)]) {
    genes.mockResolvedValueOnce(invalid);
    expect((await read()).genes).toMatchObject({ status: "error", records: [] });
  }
});

it("stops before track reads if the user changes views during assembly verification", async () => {
  const { catalog, calls, genes } = setup();
  const controller = new AbortController();
  const pending = loadNativeProfile(candidate, catalog, controller.signal);
  const row = loadNativeOnt(candidate, catalog, controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  await expect(row).rejects.toMatchObject({ name: "AbortError" });
  expect(calls).not.toHaveBeenCalled();
  expect(genes).not.toHaveBeenCalled();
});
