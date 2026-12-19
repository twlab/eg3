import { afterEach, describe, expect, it, vi } from "vitest";
import type { ITrackModel } from "../types/track-container";
import { openBigGenePred } from "../getRemoteData/BigGenePredSource";
import { bigGenePredGene } from "./bigGenePred";
import { bigGenePredIsoforms } from "./bigGenePredIsoforms";
import { reloadGeneSearch } from "./isoforms";
import { geneSearchTabs, geneSearchUrls, preferredGeneSource, resolveRefBedUrls } from "./sources";
import { parseTrixDirectory, preloadTrix, searchTrix } from "./trix";

vi.mock("../getRemoteData/BigGenePredSource", () => ({ openBigGenePred: vi.fn() }));

const base = "https://example.org/";
const source = {
  kind: "biggenepred" as const, label: "RefSeq", url: base + "genes.bb",
  namesUrl: base + "names.ix", indexUrl: base + "names.ixx",
};
const signal = new AbortController().signal;

function record(id: string, chromId = 0) {
  return {
    chromId, start: 100, end: 200,
    rest: [id, 0, "-", 110, 190, 0, 2, "20,25,", "0,75,", "Tp53",
      "cmpl", "cmpl", "2,0,", "coding", "G1", "Tp53", "protein_coding", "tumor protein"]
      .join("\t"),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

describe("bigGenePred annotations", () => {
  it("keeps genomic offsets on the reverse strand, clips CDS and reads optional descriptions", () => {
    const feature = record("X1");
    const gene = bigGenePredGene(feature, "chr1", "RefSeq")!;
    expect(gene).toMatchObject({ id: "X1", name: "Tp53", strand: "-", collection: "RefSeq",
      transcriptionClass: "coding", description: "tumor protein · Gene ID: G1 · coding" });
    expect(gene.translated).toMatchObject([{ start: 110, end: 120 }, { start: 175, end: 190 }]);
    expect(gene.utrs).toMatchObject([{ start: 100, end: 110 }, { start: 190, end: 200 }]);
    const rest = feature.rest.replace("110\t190", "0\t0").split("\t").slice(0, 17).join("\t");
    expect(bigGenePredGene({ ...feature, rest }, "1")?.translated).toEqual([]);
    for (const invalid of ["", "X1\t0", rest.replace("0,75,", "0,5,"), rest.replace("20,25,", "20,26,")]) {
      expect(bigGenePredGene({ ...feature, rest: invalid }, "1")).toBeUndefined();
    }
  });

  it("resolves hub URLs, selects the first searchable model and keeps existing search tabs", () => {
    const track: ITrackModel = {
      id: 1, name: "RefSeq", metadata: {}, isSelected: false, type: "bigGenePred",
      url: "../genes.bb", options: { searchTrix: "../names.ix" },
    };
    const resolved = resolveRefBedUrls(track, base + "data/hub.json");
    const catalog = { Genes: [{ ...resolved, options: {} }, resolved, { type: "geneAnnotation" }] };
    expect(preferredGeneSource(catalog, "test")).toEqual(source);
    expect(geneSearchTabs(catalog, [resolved], "test").map(tab => tab.label))
      .toEqual(["RefSeq", "Reference genes"]);
    const searchTrix = source.namesUrl + "?v=1";
    for (const options of [{}, { searchTrix }, { searchTrix: "https://user@host/genes.ix" },
      { searchTrix, searchTrixIndex: "file:///local" }]) {
      expect(geneSearchUrls({ ...resolved, options })).toBeUndefined();
    }
    expect(geneSearchUrls({ ...resolved, options: { searchTrix, searchTrixIndex: source.indexUrl } }))
      .toMatchObject({ namesUrl: searchTrix, indexUrl: source.indexUrl });
  });

  it("uses one name lookup for overlapping isoforms and rejects unrelated records", async () => {
    const reader = {
      getHeader: async () => ({ fileType: "bigbed", fieldCount: 20, refsByNumber: [{ name: "1" }] }),
      readIndices: vi.fn().mockResolvedValue([{ field: 3 }]),
      searchExtraIndex: vi.fn().mockResolvedValue([record("X1")]),
      getFeatures: vi.fn().mockResolvedValue([record("X1"), record("X2", 1), record("other"), record("X2")]),
    };
    vi.mocked(openBigGenePred).mockReturnValue(reader as unknown as ReturnType<typeof openBigGenePred>);
    const match = { source, ids: ["X1", "X2", "X2"] };
    const genes = await bigGenePredIsoforms(match, { chr1: {} }, signal);
    expect(genes.map(g => [g.locus.chr, g.id])).toEqual([["chr1", "X1"], ["chr1", "X2"]]);
    expect(reader.searchExtraIndex).toHaveBeenCalledTimes(1);
    expect(reader.getFeatures).toHaveBeenCalledWith("1", 100, 200, { signal });
    reader.readIndices.mockResolvedValue([]);
    await expect(bigGenePredIsoforms(match, { chr1: {} }, signal)).rejects.toThrow(/indexed by name/);
  });
});

describe("UCSC Trix", () => {
  const lines = ["a1bg X1,2\nabc.1 X1,2 X2,2\n", "tp53 X1,2 X1,3 X2,2\ntp53a X3,1\n", "xm_14 XM_14.1,1\n"];
  const offset = (i: number) => lines.slice(0, i).join("").length;
  const directory = lines.map((line, i) => line.slice(0, 5) + offset(i).toString(16).padStart(10, "0")).join("\n");
  it("warms only the sparse directory, caches byte ranges, handles typos and refreshes both files", async () => {
    const fetch = vi.fn(async (url: string, opts: RequestInit) => {
      if (url === source.indexUrl) return new Response(directory);
      const range = new Headers(opts.headers).get("Range");
      const i = lines.findIndex((_, n) => range === "bytes=" + offset(n) + "-" +
        (n + 1 === lines.length ? "" : offset(n + 1) - 1));
      return new Response(lines[i], { status: i === -1 ? 416 : 206 });
    });
    vi.stubGlobal("fetch", fetch);
    await preloadTrix(source, signal);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect((await searchTrix(source, "TP53", signal)).map(x => [x.symbol, x.trix?.ids]))
      .toEqual([["TP53", ["X1", "X2"]], ["TP53A", ["X3"]]]);
    expect((await searchTrix(source, "tp5", signal))).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(3); // prefix starts in the preceding block
    expect(await searchTrix(source, "ABC.1", signal)).toMatchObject([{ symbol: "ABC.1", rank: 0 }]);
    expect(await searchTrix(source, "TP35", signal)).toMatchObject([{ symbol: "TP53", rank: 4 }]);
    expect(await searchTrix(source, "XM_14.1", signal)).toMatchObject([{ symbol: "XM_14.1" }]);
    expect(await searchTrix(source, "XM_14.2", signal)).toEqual([]);
    reloadGeneSearch(source);
    await searchTrix(source, "TP53", signal);
    expect(openBigGenePred).toHaveBeenCalledWith(source.url, "reload");
    expect(fetch.mock.calls.slice(-2).map(([url, opts]) => [url, opts.cache]))
      .toEqual([[source.indexUrl, "reload"], [source.namesUrl, "reload"]]);
  });

  it("finds a gene deep inside a shared five-character prefix with bounded, reusable reads", async () => {
    const data = Array.from({ length: 60_000 }, (_, i) =>
      "ensxl" + String(i).padStart(5, "0") + " T" + i + ",1\n").join("");
    const large = { ...source, indexUrl: base + "large.ixx" };
    const sizes: number[] = [];
    vi.stubGlobal("fetch", async (url: string, opts: RequestInit) => {
      if (url === large.indexUrl) return new Response("ensxl0000000000\nzzzzz" +
        data.length.toString(16).padStart(10, "0"));
      const parts = /^bytes=(\d+)-(\d+)$/.exec(new Headers(opts.headers).get("Range")!)!;
      sizes.push(+parts[2] - +parts[1] + 1);
      return new Response(data.slice(+parts[1], +parts[2] + 1), { status: 206 });
    });
    for (const n of [24012, 59999, 10000]) {
      const hits = await searchTrix(large, "ENSXL" + n, signal);
      expect(hits[0]?.trix?.ids).toEqual(["T" + n]);
    }
    expect(Math.max(...sizes)).toBeLessThanOrEqual(512 * 1024);
    const requests = sizes.length;
    await searchTrix(large, "ENSXL10001", signal);
    expect(sizes.length).toEqual(requests);
  });

  it("rejects corrupt directories, ignored ranges, wrong sizes and aborted reads", async () => {
    for (const text of ["", "abc  0000000001", "z    0000000000\na    0000000001", "a    0000000000\nb    0000000000"]) {
      expect(() => parseTrixDirectory(text)).toThrow(/ixx/);
    }
    const broken = { ...source, indexUrl: base + "bad.ixx" };
    const fetch = vi.fn().mockResolvedValueOnce(new Response(directory))
      .mockResolvedValueOnce(new Response("full file"))
      .mockResolvedValueOnce(new Response("short", { status: 206 }))
      .mockResolvedValueOnce(new Response("<html>", { status: 206 }));
    vi.stubGlobal("fetch", fetch);
    await expect(searchTrix(broken, "tp53", signal)).rejects.toThrow(/byte ranges/);
    await expect(searchTrix(broken, "tp53", signal)).rejects.toThrow(/Truncated/);
    await expect(searchTrix(broken, "xm_14", signal)).rejects.toThrow(/ix file/);
    await expect(searchTrix(broken, "tp53", AbortSignal.abort())).rejects.toThrow();
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});
