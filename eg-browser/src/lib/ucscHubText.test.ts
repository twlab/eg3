import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { looksLikeUcscHub, readHubText, readUcscHub } from "./ucscHubText";

const root = "https://lab.example.org/project/hub.txt";
const signal = new AbortController().signal;
const request = vi.fn<typeof fetch>();
const read = (text: string) => readUcscHub(root, "hg38", signal, text);

beforeEach(() => {
  vi.stubGlobal("fetch", request.mockReset());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

it("recognizes text hubs by content without confusing JSON5, HTML and comments for tracks", () => {
  for (const directive of ["hub Test", "genome hg38", "track s", "include sub.ra"]) {
    expect(looksLikeUcscHub("\uFEFF # comment\r\n\r\n\t" + directive)).toBe(true);
  }
  for (const text of ["", "# hub Example", "[]", "// hub X\n[{}]", "[\n{track:'X'}]", "<html>"]) {
    expect(looksLikeUcscHub(text)).toBe(false);
  }
});

it("uses final locations, the exact assembly, and the file declaring each relative path", async () => {
  const redirected = new Response("hub Project\nshortLabel Assays\nlongLabel All assays\ngenomesFile meta/genomes.txt\ndescriptionUrl info.html");
  Object.defineProperty(redirected, "url", { value: "https://cdn.example.org/files/hub.txt" });
  request.mockResolvedValueOnce(redirected)
    .mockResolvedValueOnce(new Response("genome hg380\ntrackDb wrong.ra\n\ngenome hg38\ntrackDb ../hg38/main.ra"))
    .mockResolvedValueOnce(new Response("track collection\ncompositeTrack on\nsubGroup1 cell Cell a=Astrocyte\n\ninclude groups/atac.ra\ninclude more.ra"))
    .mockResolvedValueOnce(new Response("track atac\nparent collection on\nsubGroups cell=a\nbigDataUrl ./signal.bw\ninclude ../genes/set.ra"))
    .mockResolvedValueOnce(new Response("track genes\nbigDataUrl g.bb\nsearchTrix ../index/g.ix\nsearchTrixIndex ../index/g.ixx"))
    .mockResolvedValueOnce(new Response("track reads\nbigDataUrl /data/s.bam\nbigDataIndex data/s.bai"));
  const hub = await readUcscHub(root, "hg38", signal);
  expect(hub).toMatchObject({
    name: "Assays", description: "All assays", descriptionUrl: "https://cdn.example.org/files/info.html",
  });
  expect(request.mock.calls.map(call => call[0])).toEqual([
    root, "https://cdn.example.org/files/meta/genomes.txt", "https://cdn.example.org/files/hg38/main.ra",
    "https://cdn.example.org/files/hg38/groups/atac.ra", "https://cdn.example.org/files/hg38/genes/set.ra",
    "https://cdn.example.org/files/hg38/more.ra",
  ]);
  for (const [, options] of request.mock.calls) {
    expect(options).toMatchObject({ credentials: "omit", referrerPolicy: "no-referrer" });
  }
  expect(Object.keys(hub.rows)).toEqual(["collection", "atac", "genes", "reads"]);
  expect(hub.rows.collection.subGroup1).toBe("cell Cell a=Astrocyte");
  expect(hub.rows.atac).toMatchObject({
    parent: "collection on", subGroups: "cell=a", bigDataUrl: "https://cdn.example.org/files/hg38/groups/signal.bw",
  });
  expect(hub.rows.genes).toMatchObject({
    bigDataUrl: "https://cdn.example.org/files/hg38/genes/g.bb",
    searchTrix: "https://cdn.example.org/files/hg38/index/g.ix",
    searchTrixIndex: "https://cdn.example.org/files/hg38/index/g.ixx",
  });
  expect(hub.rows.reads).toMatchObject({
    bigDataUrl: "https://cdn.example.org/data/s.bam", bigDataIndex: "https://cdn.example.org/files/hg38/data/s.bai",
  });
});

it("reads a one-file hub with comments, line continuation and included tracks", async () => {
  request.mockResolvedValueOnce(new Response("track leaf\nparent view\nbigDataUrl signal.bw"));
  const hub = await read([
    "# Demo", "hub demo", "shortLabel <b>Test</b>", "useOneFile on", "", "genome hg38", "",
    "  track view", "  superTrack on", "  # skip me", "  longLabel Long\\", "    title", "",
    "include parts/signals.ra", "include parts/signals.ra",
  ].join("\r\n"));
  expect(hub.name).toBe("Test");
  expect(hub.rows.view.longLabel).toBe("Long title");
  expect(hub.rows.leaf.bigDataUrl).toBe("https://lab.example.org/project/parts/signal.bw");
  expect(request).toHaveBeenCalledTimes(1);
});

it("reads a pasted trackDb, preserving the valid stanza before a malformed one", async () => {
  const hub = await read("track one\nbigDataUrl one.bw\n\nitrack two\nbigDataUrl two.bw\n\ntrack three\nbigDataUrl https://files.example.org/3.bb");
  expect(Object.keys(hub.rows)).toEqual(["one", "three"]);
  expect(hub.rows.one.bigDataUrl).toBe("https://lab.example.org/project/one.bw");
  expect(hub.rows.three.bigDataUrl).toBe("https://files.example.org/3.bb");
  expect(request).not.toHaveBeenCalled();
});

it("never substitutes another assembly or traverses an unrelated include", async () => {
  await expect(read("hub test\nuseOneFile on\n\ngenome hg19\ninclude human.ra")).rejects.toThrow(/hg38.*hg19/);
  await expect(read("genome hg380\ntrackDb hg380.txt")).rejects.toThrow(/hg38.*hg380/);
  await expect(read("hub test\nshortLabel Empty")).rejects.toThrow(/genome/);
  await expect(read("genome hg38\n\ngenome mm10\ninclude mouse.ra")).rejects.toThrow(/No track/);
  expect(request).not.toHaveBeenCalled();
});

it("rejects unsafe remote metadata and treats tracks as data only", async () => {
  for (const path of [
    "javascript:bad", "file:///local", "http://example.org/foo", "https://user:pass@example.org/private",
    "https://localhost/file", "https://127.0.0.1/foo", "https://[::1]/test",
  ]) {
    await expect(read("include " + path)).rejects.toThrow(/HTTPS/);
  }
  const { rows } = await read("track __proto__\nbigDataUrl data:unsafe\n\ntrack ok\nbigDataUrl f.bw");
  expect(Object.getPrototypeOf(rows)).toBeNull();
  expect(rows["__proto__"].bigDataUrl).toBe("");
  expect(rows.ok.bigDataUrl).toBe("https://lab.example.org/project/f.bw");
  expect(request).not.toHaveBeenCalled();
});

it("allows same-origin loopback development URLs without opening local services to remote includes", async () => {
  vi.stubGlobal("location", new URL("http://localhost:3000/browser/"));
  const local = "http://localhost:3000/hubs/demo.txt";
  const { rows } = await readUcscHub(local, "hg38", signal, "track s\nbigDataUrl x.bw");
  expect(rows.s.bigDataUrl).toBe("http://localhost:3000/hubs/x.bw");
  await expect(read("include " + local)).rejects.toThrow(/HTTPS/);
  expect(request).not.toHaveBeenCalled();
});

it("keeps existing WashU mirror links working without trusting them as UCSC descriptors", async () => {
  const mirror = "http://intranet/tracks";
  request.mockResolvedValueOnce(new Response("[{type:'ruler'}]"));
  const json = await readHubText(mirror, signal, "auto");
  expect(json.url).toBe(mirror);
  expect(looksLikeUcscHub(json.text)).toBe(false);
  await expect(readUcscHub(mirror, "hg38", signal, "include extra.txt")).rejects.toThrow(/HTTPS/);
  await expect(readHubText("file:///a", signal, "auto")).rejects.toThrow(/HTTPS/);
  expect(request).toHaveBeenCalledOnce();
});

it("halts recursive includes and bounds the number of nested requests", async () => {
  request.mockResolvedValueOnce(new Response("include ../hub.txt#cycle"));
  await expect(read("include nested/a.ra")).rejects.toThrow(/Circular/);
  expect(request).toHaveBeenCalledTimes(1);
  request.mockReset().mockImplementation(async () => new Response("include nested/a.ra"));
  await expect(read("include nested/a.ra")).rejects.toThrow(/nested/);
  expect(request).toHaveBeenCalledTimes(12);
});

it("rejects duplicate track IDs instead of hiding the first row", async () => {
  await expect(read("track duplicate\nbigDataUrl 1.bw\n\ntrack duplicate\nbigDataUrl 2.bw")).rejects.toThrow(/Duplicate/);
});

it("preserves UTF-8 labels across streamed JSON5 chunks and cancels an interrupted read", async () => {
  const text = "[{name:'β cells'}]";
  const bytes = new TextEncoder().encode(text);
  request.mockResolvedValueOnce(new Response(new ReadableStream({
    start(stream) {
      stream.enqueue(bytes.slice(0, 9));
      stream.enqueue(bytes.slice(9));
      stream.close();
    },
  })));
  expect(await readHubText(root, signal)).toEqual({ text, url: root });
  const controller = new AbortController();
  const cancel = vi.fn();
  request.mockResolvedValueOnce(new Response(new ReadableStream({
    pull(stream) {
      stream.enqueue(bytes);
      controller.abort();
    },
    cancel,
  })));
  await expect(readHubText(root, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(cancel).toHaveBeenCalledOnce();
});

it("provides actionable errors for failed or non-text downloads and honors cancellation", async () => {
  request.mockResolvedValueOnce(new Response("Missing", { status: 404 }))
    .mockRejectedValueOnce(new TypeError("Failed to fetch"))
    .mockResolvedValueOnce(new Response("<!DOCTYPE html>"))
    .mockResolvedValueOnce(new Response("\0binary"));
  await expect(readHubText(root, signal)).rejects.toThrow(/404/);
  await expect(readHubText(root, signal)).rejects.toThrow(/CORS/);
  await expect(readHubText(root, signal)).rejects.toThrow(/web page/);
  await expect(readHubText(root, signal)).rejects.toThrow(/binary/);
  const controller = new AbortController();
  controller.abort();
  await expect(readUcscHub(root, "hg38", controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(4);
});
