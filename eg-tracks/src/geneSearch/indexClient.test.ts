import { gzipSync } from "node:zlib";
import cloneDeep from "lodash/cloneDeep";
import Chromosome from "../models/Chromosome";
import Genome from "../models/Genome";
import TrackModel from "../models/TrackModel";
import { searchTrack, preloadSource } from "./query";
import { resolveRegionList } from "./regionLookup";
import { RemoteFile } from "generic-filehandle";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NameIndex } from "./names";
import { loadIsoforms, reloadGeneSearch, reloadRefBed } from "./isoforms";
import { geneSearchTabs, searchSources } from "./sources";
import { invalidateNames, onIndexReload, preloadNames, searchNames } from "./indexClient";
import type { Request, Reply } from "./names.worker";

// Local tests read actual files. No remote genomic data are requested.
vi.mock("generic-filehandle", async importOriginal => ({
  ...await importOriginal<typeof import("generic-filehandle")>(), RemoteFile: vi.fn(class {}),
}));

// Run both sides of the worker protocol on the same event loop.
const scope = vi.hoisted(() => ({
  onmessage: (_: { data: Request }) => {},
  postMessage: (_: Reply) => {},
}));
vi.mock("./names.worker?worker&inline", () => ({
  default: class {
    onmessage?: (e: { data: Reply }) => void;
    constructor() {
      scope.postMessage = data => queueMicrotask(() => this.onmessage?.({ data }));
    }
    postMessage(data: Request) {
      queueMicrotask(() => scope.onmessage({ data }));
    }
  },
}));

const fetchIndex = vi.fn<typeof fetch>();
const url = "https://example.org/hg38.names.tsv.gz";
const row = "TP53\tchr17\t100\t300\t-\t\tENST1.6\n";
const fresh = () => new AbortController().signal;

beforeAll(async () => {
  vi.stubGlobal("self", scope);
  vi.stubGlobal("fetch", fetchIndex);
  await import("./names.worker");
});
beforeEach(() => { fetchIndex.mockReset(); });
afterAll(() => vi.unstubAllGlobals());

describe("refBed search client", () => {
  it("preloads once without running a search, then reuses the index", async () => {
    const source = url + "?preload";
    const lookup = vi.spyOn(NameIndex.prototype, "search");
    try {
      fetchIndex.mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(row))));
      await expect(preloadNames(source, fresh())).resolves.toBeUndefined();
      await preloadNames(source, fresh());
      expect(lookup).not.toHaveBeenCalled();
      expect((await searchNames(source, "tp53", fresh()))[0].symbol).toBe("TP53");
      expect(lookup).toHaveBeenCalledTimes(1);
      expect(fetchIndex).toHaveBeenCalledTimes(1);
    } finally {
      lookup.mockRestore();
    }
  });

  it("keeps a shared download alive when the preloader leaves", async () => {
    const source = url + "?shared";
    const controller = new AbortController();
    fetchIndex.mockResolvedValueOnce(new Response(row));
    const warming = preloadNames(source, controller.signal);
    const searching = searchNames(source, "tp53", fresh());
    controller.abort();
    await expect(warming).rejects.toMatchObject({ name: "AbortError" });
    expect((await searching)[0].symbol).toBe("TP53");
    expect(fetchIndex).toHaveBeenCalledTimes(1);
    expect(fetchIndex.mock.lastCall?.[1]?.signal?.aborted).toBe(false);
  });

  it("cancels unused preloads and allows a retry after a failed warm-up", async () => {
    const source = url + "?retry";
    const controller = new AbortController();
    fetchIndex.mockImplementationOnce((_, options) => new Promise((_, reject) => {
      options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason));
    }));
    const warming = preloadNames(source, controller.signal);
    controller.abort();
    await expect(warming).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchIndex.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    fetchIndex.mockResolvedValueOnce(new Response("Unavailable", { status: 503 }));
    await expect(preloadNames(source, fresh())).rejects.toThrow(/refBed/);
    fetchIndex.mockResolvedValueOnce(new Response(row));
    expect((await searchNames(source, "tp53", fresh()))[0].symbol).toBe("TP53");
  });

  it("shares an in-flight index, cancels just the stale request, and reuses the cached index", async () => {
    fetchIndex.mockResolvedValueOnce(new Response(new Uint8Array(gzipSync(row))));
    const controller = new AbortController();
    const stale = searchNames(url, "tp5", controller.signal);
    const next = searchNames(url, "tp53", fresh());
    controller.abort();
    await expect(stale).rejects.toMatchObject({ name: "AbortError" });
    expect((await next)[0].symbol).toBe("TP53");
    expect((await searchNames(url, "ENST1", fresh()))[0].rank).toBe(1);
    expect(fetchIndex).toHaveBeenCalledTimes(1);
    expect(fetchIndex.mock.calls[0][1]?.signal?.aborted).toBe(false);

    invalidateNames(url);
    fetchIndex.mockResolvedValueOnce(new Response(row.replace("TP53", "NEW")));
    expect((await searchNames(url, "new", fresh()))[0].symbol).toBe("NEW");
    expect(fetchIndex).toHaveBeenLastCalledWith(url, expect.objectContaining({ cache: "reload" }));
  });

  it("does not let a stale response repopulate the index after reload", async () => {
    const source = url + "?changed";
    let finish!: (response: Response) => void;
    fetchIndex.mockReturnValueOnce(new Promise(resolve => { finish = resolve; }));
    const stale = searchNames(source, "TP53", fresh());
    invalidateNames(source);
    fetchIndex.mockResolvedValueOnce(new Response(row.replace("TP53", "NEW")));
    expect((await searchNames(source, "NEW", fresh()))[0].symbol).toBe("NEW");
    finish(new Response(row));
    await expect(stale).rejects.toThrow();
    expect(await searchNames(source, "TP53", fresh())).toEqual([]);
    expect(fetchIndex).toHaveBeenCalledTimes(2);
  });

  it("refreshes only the selected index for both track and search reloads", async () => {
    const track = {
      type: "refbed", name: "Genes", metadata: {}, id: 1, isSelected: false,
      url: "https://EXAMPLE.org/genes.gz", indexUrl: "https://EXAMPLE.org/custom.tbi",
      options: { searchIndex: "https://EXAMPLE.org/names.gz?release=same" },
    };
    const source = searchSources([track], "hg38")[0];
    const { namesUrl } = source;
    const other = url + "?unrelated";
    fetchIndex.mockResolvedValueOnce(new Response(row)).mockResolvedValueOnce(new Response(row));
    await preloadNames(namesUrl, fresh());
    await preloadNames(other, fresh());

    // A pinned panel starts warming the replacement as soon as the track reloads.
    const notify = vi.fn(() => preloadNames(namesUrl, fresh()));
    const stop = onIndexReload(namesUrl, notify);
    const unrelated = vi.fn();
    const stopOther = onIndexReload(other, unrelated);
    try {
      fetchIndex.mockResolvedValueOnce(new Response(row.replace("TP53", "NEW")));
      reloadRefBed(track);
      const freshFile = { overrides: { cache: "reload" } };
      expect(RemoteFile).toHaveBeenCalledWith("https://example.org/genes.gz", freshFile);
      expect(RemoteFile).toHaveBeenCalledWith("https://example.org/custom.tbi", freshFile);
      expect(notify).toHaveBeenCalledOnce();
      await notify.mock.results[0].value;
      expect(await searchNames(namesUrl, "TP53", fresh())).toEqual([]);
      expect((await searchNames(namesUrl, "NEW", fresh()))[0].symbol).toBe("NEW");
      expect(fetchIndex).toHaveBeenLastCalledWith(namesUrl, expect.objectContaining({ cache: "reload" }));

      stop();
      reloadGeneSearch(source);
      expect(notify).toHaveBeenCalledOnce();
      expect(unrelated).not.toHaveBeenCalled();
      expect((await searchNames(other, "TP53", fresh()))[0].symbol).toBe("TP53");
      expect(fetchIndex).toHaveBeenCalledTimes(3);
      fetchIndex.mockResolvedValueOnce(new Response(row));
      await preloadNames(namesUrl, fresh());
      expect(fetchIndex).toHaveBeenLastCalledWith(namesUrl, expect.objectContaining({ cache: "reload" }));
    } finally {
      stop();
      stopOther();
    }
  });

  it("retains ten indexes between searches on the same genome", async () => {
    const sources = Array.from({ length: 10 }, (_, i) => url + "?track=" + i);
    for (const _ of sources) fetchIndex.mockResolvedValueOnce(new Response(row));
    for (const query of ["tp5", "tp53", "ENST1"]) {
      const hits = await Promise.all(sources.map(source => searchNames(source, query, fresh())));
      expect(hits.every(h => h[0].symbol === "TP53")).toBe(true);
    }
    expect(fetchIndex).toHaveBeenCalledTimes(10);
  });

  it("aborts a discarded download, rejects stale reads and retries failures", async () => {
    const other = url + "?second";
    const cancel = new AbortController();
    fetchIndex.mockImplementationOnce((_, options) => new Promise((_, reject) => {
      options!.signal!.addEventListener("abort", () => reject(options!.signal!.reason));
    }));
    const pending = searchNames(other, "tp5", cancel.signal);
    cancel.abort();
    await expect(pending).rejects.toMatchObject({ name: "AbortError" });
    expect(fetchIndex.mock.lastCall?.[1]?.signal?.aborted).toBe(true);
    for (const response of [new Response("Not found", { status: 404 }), new Response("<html>")]) {
      fetchIndex.mockResolvedValueOnce(response);
      await expect(searchNames(other, "tp5", fresh())).rejects.toThrow(/refBed/);
    }
    fetchIndex.mockResolvedValueOnce(new Response(row));
    expect((await searchNames(other, "tp5", fresh()))[0].symbol).toBe("TP53");
  });
});

// Single-chunk Tabix fixture with two overlapping transcripts.
function localGenes(symbol = "GeneA") {
  const text = [10, 20].map((start, i) =>
    ["chr1", start, 60, start, 60, "-", symbol, "TX" + i + ".3", "coding", start, 60, "Gene ID:G1.2"].join("\t") + "\n"
  ).join("");
  const ints = (...n: number[]) => Buffer.from(new Int32Array(n).buffer);
  const index = Buffer.concat([
    Buffer.from("TBI\x01"), ints(1, 0x10000, 1, 2, 3, 35, 0, 5),
    Buffer.from("chr1\0"), ints(1, 4681, 1, 0, 0, text.length, 0, 1, 0, 0),
  ]);
  const names = symbol + "\tchr1\t10\t60\t-\tG1.2\tTX0.3,TX1.3\n";
  const data = new File([new Uint8Array(gzipSync(text))], "genes.gz");
  const files = [data,
    new File([new Uint8Array(gzipSync(index))], "genes.gz.tbi"),
    new File([new Uint8Array(gzipSync(names))], "genes.gz.names.tsv.gz")];
  return { name: "My genes", type: "refBed", fileObj: data, files, url: "", metadata: {}, isSelected: false, id: symbol };
}

describe("local searchable annotations", () => {
  it("recognizes only the matching triple of live files and survives track edits", () => {
    const track = localGenes();
    const [data, index] = track.files;
    const edited = cloneDeep(new TrackModel(track));
    expect(edited.fileObj).toBe(edited.files[0]);
    expect(edited.fileObj).toBe(data);
    const tabs = geneSearchTabs({}, [track, { ...track, files: edited.files, fileObj: edited.fileObj },
      { ...track, files: [data, index] }, { ...track, files: [data, index, new File([], "other.names.tsv.gz")] },
      { ...track, files: [data, new File([], "other.tbi"), track.files[2]] },
      JSON.parse(JSON.stringify(track))], "demo", "demo", true);
    expect(tabs.map(t => t.label)).toEqual(["My genes"]);
    expect(tabs[0].source?.local?.data).toBe(data);
  });

  it("rejects unavailable or damaged local indexes without a remote fallback", async () => {
    const badIndex = new File(["not an index"], "genes.gz.names.tsv.gz");
    await expect(preloadNames(JSON.parse(JSON.stringify(badIndex)), fresh())).rejects.toThrow("Invalid local");
    await expect(preloadNames(badIndex, fresh())).rejects.toThrow(/refBed/);
    expect(fetchIndex).not.toHaveBeenCalled();
  });

  it("searches IDs, loads the matching isoform first and resolves regions entirely offline", async () => {
    vi.stubGlobal("FileReader", class {
      result?: ArrayBuffer;
      onload?: () => void;
      async readAsArrayBuffer(blob: Blob) {
        this.result = await blob.arrayBuffer();
        this.onload?.();
      }
    });
    const genome = new Genome("demo", [new Chromosome("chr1", 1000)]);
    const tabs = geneSearchTabs({}, [localGenes(), localGenes("GeneB")], "demo", "demo", true);
    expect(tabs.map(t => t.label)).toEqual(["My genes", "My genes (2)"]);
    const [first, second] = tabs.map(t => t.source!);
    await preloadSource(first, fresh());
    await expect(searchNames(first.namesUrl, "GeneA", fresh())).rejects.toThrow("Invalid refBed search URL");
    const [choice] = await searchTrack(first, { chr1: [] }, "TX1", fresh());
    expect(choice.symbol).toBe("GeneA");
    const [alias] = await searchTrack(first, { 1: [] }, "G1", fresh());
    expect((await loadIsoforms(alias.match!, fresh()))[0].locus.chr).toBe("1");
    expect((await loadIsoforms(choice.match!, fresh())).map(g => g.id)).toEqual(["TX1.3", "TX0.3"]);
    const rows = await resolveRegionList(["G1", "TX1"], genome, tabs[1], fresh());
    expect(rows).toMatchObject([
      { name: "GeneB", locus: { start: 10, end: 60 } },
      { name: "TX1.3", locus: { start: 20, end: 60 } },
    ]);
    reloadGeneSearch(first);
    expect((await searchTrack(first, { chr1: [] }, "GeneA", fresh()))[0].symbol).toBe("GeneA");
    expect(await searchTrack(second, { chr1: [] }, "GeneA", fresh())).toEqual([]);
    expect(fetchIndex).not.toHaveBeenCalled();
  });
});
