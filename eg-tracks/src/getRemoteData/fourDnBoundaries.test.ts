import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { fetchTypeMap } from "./fetchTypeMap";

vi.hoisted(() => {
  vi.stubGlobal("self", globalThis);
});
vi.mock("./tabixSource", () => ({
  default: class {
    getData() { return "tabix"; }
  },
}));
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));
vi.mock("./hicSource", () => ({ HicSource: class {} }));
vi.mock("./BigSourceWorker", () => ({ default: class {} }));

afterEach(() => vi.unstubAllGlobals());

const url = "https://4dn-open-data-public.s3.amazonaws.com/fourfront-webprod/wfoutput/1d071487-fc3d-46fd-b652-b5d322b726ae/4DNFI4DXOG39.bed.gz";
const trackModel = { type: "bed", url, options: { unindexedBed: true } };
const nav = [
  { chr: "chr1", start: 10, end: 20 },
  { chr: "chrX", start: 0, end: 5 },
  { chr: "chr2", start: 0, end: 5 },
  { chr: "chr1", start: 0, end: 1 },
  { chr: "chr1", start: 4, end: 4 },
];
const read = (reload = false, model = trackModel) =>
  fetchTypeMap.bed({ nav, trackModel: model, reload });

it("reads gzip directly once, keeping BED columns, half-open overlaps and locus order", async () => {
  const body = gzipSync([
    "# boundaries", "chr1\t0\t10\tWeak", "chr1\t9\t11\tStrong\t1.23",
    "chr1\t19\t25\tWeak", "chr1\t20\t30\tStrong", "chrX\t4\t5",
  ].join("\r\n"));
  const fetch = vi.fn(async () => new Response(body));
  vi.stubGlobal("fetch", fetch);
  expect(await read()).toEqual([
    { chr: "chr1", data: [
      { chr: "chr1", start: 9, end: 11, n: 5, 3: "Strong", 4: "1.23" },
      { chr: "chr1", start: 19, end: 25, n: 4, 3: "Weak" },
    ] },
    { chr: "chrX", data: [{ chr: "chrX", start: 4, end: 5, n: 3 }] },
    { chr: "chr2", data: [] },
    { chr: "chr1", data: [{ chr: "chr1", start: 0, end: 10, n: 4, 3: "Weak" }] },
    { chr: "chr1", data: [] },
  ]);
  const pan = [{ chr: "chr1", start: 29, end: 30 }];
  expect(await fetchTypeMap.bed({ nav: pan, trackModel })).toMatchObject([{ data: [{ start: 20 }] }]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(fetch).toHaveBeenCalledWith(url, expect.objectContaining({
    mode: "cors", credentials: "omit", cache: "default", redirect: "error",
  }));
});

it("replaces a pending read on reload, preserving the new data after a late failure", async () => {
  const model = { ...trackModel, url: url.replace("4DNFI4DXOG39", "4DNFIW2NNZTI") };
  let reject!: (error: Error) => void;
  const stalled = new Promise<Response>((_, fail) => { reject = fail; });
  const fetch = vi.fn().mockReturnValueOnce(stalled)
    .mockResolvedValueOnce(new Response(gzipSync("chr1\t10\t20\tnew")));
  vi.stubGlobal("fetch", fetch);
  const late = read(false, model);
  expect((await read(true, model))[0].data).toMatchObject([{ 3: "new" }]);
  reject(new TypeError("Failed to fetch"));
  await expect(late).rejects.toThrow("Failed to fetch");
  expect((await read(false, model))[0].data[0][3]).toBe("new");
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch).toHaveBeenLastCalledWith(model.url, expect.objectContaining({ cache: "reload" }));
});

it("preserves HTTP errors and bounds unknown-length, compressed and expanded responses", async () => {
  const fetch = vi.fn()
    .mockResolvedValueOnce(new Response(null, { status: 404 }))
    .mockResolvedValueOnce(new Response(new Uint8Array(2 * 1024 ** 2 + 1)))
    .mockResolvedValueOnce(new Response(gzipSync("a".repeat(4 * 1024 ** 2 + 1))))
    .mockResolvedValueOnce(new Response(gzipSync("chr1\t0\t1\n".repeat(50_001))))
    .mockResolvedValueOnce(new Response(gzipSync("chr1\t0\t-1")));
  vi.stubGlobal("fetch", fetch);
  await expect(read(true)).rejects.toThrow("HTTP 404");
  for (let i = 0; i < 3; i++) await expect(read()).rejects.toThrow("size limit");
  await expect(read()).rejects.toThrow("Invalid 4DN");
  expect(fetch).toHaveBeenCalledTimes(5);
});

it("keeps Tabix for every other track, URL or explicitly indexed source", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  for (const changes of [
    { type: "refbed" }, { options: {} }, { options: { unindexedBed: "true" } },
    { indexUrl: url + ".tbi" }, { url: url + "?private=1" },
    { url: url.replace("https:", "http:") },
    { url: url.replace(".com/", ".com.example.org/") },
    { url: url.replace("wfoutput", "other") },
  ]) {
    const model = { ...trackModel, ...changes };
    expect(await fetchTypeMap[model.type]({ nav, trackModel: model })).toBe("tabix");
  }
  expect(fetch).not.toHaveBeenCalled();
});
