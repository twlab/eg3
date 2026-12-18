import { gzipSync } from "node:zlib";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { NameIndex } from "./names";
import { invalidateNames, preloadNames, searchNames } from "./indexClient";
import type { Request, Reply } from "./names.worker";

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
beforeEach(() => { fetchIndex.mockClear(); });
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
