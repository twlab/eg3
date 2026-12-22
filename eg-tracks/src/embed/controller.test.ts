import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { parseSiteGenome } from "../genome-hub/SiteGenome";
import { createController } from "./controller";

const config = parseSiteGenome({
  id: "mini",
  chromosomes: [{ name: "chr1", length: 5000 }],
  defaultRegion: "chr1:1-20",
  defaultTracks: [{ type: "ruler", name: "Default" }],
}, "mini");
const inline = [{ type: "ruler", name: "My ruler" }];
const request = vi.fn<typeof fetch>();
const hub = (name: string) => Response.json([
  { name, type: "bigwig", url: "signal.bw", showOnHubLoad: true },
  { name: "Hidden", type: "refbed", url: "genes.gz" },
]);

// Deliberately ignore abort so late responses exercise the controller's guard.
function deferHub() {
  let resolve!: (response: Response) => void;
  request.mockReturnValueOnce(new Promise<Response>(done => { resolve = done; }));
  return resolve;
}

beforeEach(() => {
  vi.stubGlobal("document", { baseURI: "https://example.org/" });
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  request.mockReset();
});

it("publishes a canonical region once per change and keeps adjacent viewers independent", () => {
  const a = createController(config);
  const b = createController(config, "chr1:10-10");
  const changed = vi.fn();
  const render = vi.fn();
  const unlisten = a.on("regionChange", changed);
  const unsubscribe = a.subscribe(render);
  a.setRegion("chr1:1,001-1,010");
  const state = a.snapshot();
  a.setRegion("chr1:1001-1010");
  expect(() => a.setRegion("chr1:0-10")).toThrow(RangeError);
  expect(a.snapshot()).toBe(state);
  expect(changed).toHaveBeenCalledExactlyOnceWith({ genomeName: "mini", viewRegion: "chr1:1001-1010" });
  expect(b.getView().viewRegion).toBe("chr1:10-10");
  a.setTracks(inline);
  expect(changed).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenCalledTimes(2);
  unlisten();
  unsubscribe();
  a.setRegion("chr1:42-42");
  expect(a.getView().viewRegion).toBe("chr1:42-42");
  expect(changed).toHaveBeenCalledTimes(1);
  expect(render).toHaveBeenCalledTimes(2);
});

it("replaces defaults with a ruler and visible hub rows and preserves explicit tracks", async () => {
  const browser = createController(config);
  request.mockResolvedValueOnce(hub("Signal"));
  await browser.loadHub("genes/hub.json");
  expect(browser.snapshot().tracks).toMatchObject([
    { name: "Ruler" }, { name: "Signal", url: "https://example.org/genes/signal.bw" },
  ]);
  browser.setInline(inline);
  expect(browser.snapshot().tracks.map(t => t.name)).toEqual(["My ruler", "Signal"]);
  browser.clearHub();
  expect(browser.snapshot().tracks).toEqual(inline);
  browser.setInline();
  expect(browser.snapshot().tracks).toEqual(config.defaultTracks);
});

it("keeps the latest hub and navigation even when the previous response arrives last", async () => {
  const browser = createController(config, undefined, inline);
  const finish = deferHub();
  const first = browser.loadHub("slow.json");
  request.mockResolvedValueOnce(hub("Latest"));
  const second = browser.loadHub("fast.json");
  browser.setRegion("chr1:42-42");
  await second;
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  finish(hub("Stale"));
  await expect(first).rejects.toMatchObject({ name: "AbortError" });
  expect(browser.snapshot().tracks.map(t => t.name)).toEqual(["My ruler", "Latest"]);
  expect(browser.getView().viewRegion).toBe("chr1:42-42");
});

it("cancels pending hub reads on explicit replacement or removal", async () => {
  const browser = createController(config);
  for (const replace of [() => browser.setTracks(inline), () => browser.clearHub()]) {
    const finish = deferHub();
    const loading = browser.loadHub("slow.json");
    replace();
    finish(hub("Stale"));
    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
    expect(browser.snapshot().tracks).toEqual(inline);
  }
});

it("leaves working tracks intact after bad input or a hub with no visible rows", async () => {
  const browser = createController(config, undefined, inline);
  const before = browser.snapshot();
  expect(() => browser.setTracks([{ type: "  " }])).toThrow(TypeError);
  for (const data of [{}, [null], [{ type: "ruler", showOnHubLoad: false }]]) {
    request.mockResolvedValueOnce(Response.json(data));
    await expect(browser.loadHub("bad.json")).rejects.toThrow();
  }
  expect(browser.snapshot()).toBe(before);
});

it("tears down an in-flight request and rejects subsequent operations", async () => {
  const browser = createController(config);
  const render = vi.fn();
  browser.subscribe(render);
  const finish = deferHub();
  const loading = browser.loadHub("pending.json");
  browser.destroy();
  browser.destroy();
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  finish(hub("Stale"));
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(render).not.toHaveBeenCalled();
  expect(browser.getView).toThrow(/destroyed/);
  expect(() => browser.setRegion("chr1:20-40")).toThrow(/destroyed/);
  expect(() => browser.setTracks([])).toThrow(/destroyed/);
  expect(() => browser.on("regionChange", vi.fn())).toThrow(/destroyed/);
  await expect(browser.loadHub("other.json")).rejects.toThrow(/destroyed/);
  expect(request).toHaveBeenCalledTimes(1);
});

it("drops local files on destroy and never falls back to remote DNA", async () => {
  const fileObj = new File([], "genes.gz");
  const browser = createController(config, undefined, [{ type: "refbed", fileObj, files: [fileObj] }]);
  expect(browser.snapshot().tracks[0].fileObj).toBe(fileObj);
  await expect(browser.getSequence()).rejects.toThrow(/indexed FASTA/);
  browser.destroy();
  expect(browser.snapshot().tracks).toEqual([]);
  await expect(browser.getSequence()).rejects.toThrow(/destroyed/);
  expect(request).not.toHaveBeenCalled();
});

it("resolves relative name indexes for inline tracks and rejects malformed nested rows", () => {
  const browser = createController(config);
  browser.setTracks([{ type: "refbed", url: "/genes.gz", options: { searchIndex: "names.gz" } }]);
  expect(browser.snapshot().tracks[0]).toMatchObject({
    url: "https://example.org/genes.gz", options: { searchIndex: "https://example.org/names.gz" },
  });
  expect(() => browser.setTracks([{ type: "matplot", tracks: [{ type: "bigwig", options: { label: {} } }] }])).toThrow(TypeError);
});
