import { readFileSync } from "node:fs";
import { afterEach, expect, it, vi } from "vitest";
import { localFetchTypeMap } from "../getLocalData/localFetchTypeMap";
import { fetchTypeMap } from "./fetchTypeMap";
import BigBedFeatureSource from "./BigBedFeatureSource";

vi.hoisted(() => {
  vi.stubGlobal("self", globalThis);
});
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));
vi.mock("./hicSource", () => ({ HicSource: class {} }));
vi.mock("./BigSourceWorker", () => ({ default: class {} }));
vi.mock("../getLocalData/LocalBigSource", () => ({ default: class {} }));

afterEach(() => vi.unstubAllGlobals());

const type = "biggenepred";
const url = "https://data.example.org/track.bb";
const nav = [{ chr: "1", start: 100, end: 200 }];
const fields = "\t0\t-\t110\t190\t0\t2\t20,20,\t0,80,\tExample\tcmpl\tcmpl\t0,2,\tcoding\tGene\tExample\tcoding";

function ints(...values: number[]) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => buffer.writeUInt32LE(value, i * 4));
  return buffer;
}

// Small uncompressed BigBed. One data block spans "1" and "chr1" with
// transcripts at identical coordinates, exercising the actual GMOD reader.
function bigBed(id = "tx1", fieldCount = 20, definedFields = 12) {
  const chromTree = Buffer.concat([
    ints(0x78ca8c91, 2, 4, 8, 2, 0, 0, 0, 0x20001),
    Buffer.from("1\0\0\0"), ints(0, 1000),
    Buffer.from("chr1"), ints(1, 1000),
  ]);
  const block = Buffer.concat([
    ints(0, 100, 200), Buffer.from(id + fields + "\0"),
    ints(1, 100, 200), Buffer.from("other" + fields + "\0"),
  ]);
  const chromOffset = 64 + 40; // main header and total summary
  const dataOffset = chromOffset + chromTree.length;
  const indexOffset = dataOffset + 8 + block.length;
  return Buffer.concat([
    ints(0x8789f2eb, 4, chromOffset, 0, dataOffset, 0, indexOffset, 0,
      (definedFields << 16) | fieldCount, 0, 0, 64, 0, 0, 0, 0),
    Buffer.alloc(40), chromTree, ints(2, 0), block,
    // R-tree header and a single leaf indexing both transcripts.
    ints(0x2468ace0, 1, 1, 0, 0, 100, 1, 200, indexOffset, 0, 2, 0),
    ints(0x10001, 0, 100, 1, 200, dataOffset + 8, 0, block.length, 0),
  ]);
}

it("keeps raw BED12+8 fields and exact contigs for a local file", async () => {
  const trackModel = { type, id: "local", fileObj: new Blob([bigBed()]) };
  const result = await localFetchTypeMap[type]({
    trackModel, nav: [...nav, { ...nav[0], chr: "chr1" }, { ...nav[0], chr: "missing" }],
  });
  expect(result).toMatchObject([
    { chr: "1", data: [{ start: 100, end: 200, rest: "tx1" + fields }] },
    { chr: "chr1", data: [{ rest: "other" + fields }] },
    { chr: "missing", data: [] },
  ]);
});

function mockRanges(url: string, bytes: () => Uint8Array<ArrayBuffer>) {
  const requests = vi.fn(async (input: string, init: RequestInit) => {
    expect(input).toBe(url);
    expect(init.credentials).toBe("omit");
    const range = new Headers(init.headers).get("range");
    const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(range!)!;
    return new Response(bytes().subarray(+start, +end + 1), { status: 206 });
  });
  vi.stubGlobal("fetch", requests);
  return requests;
}

it("uses byte ranges and bypasses the cache only for Reload track", async () => {
  let bytes = bigBed();
  const requests = mockRanges(url, () => bytes);
  for (const [id, reload, needsHeader] of [
    ["tx1", false, true], ["tx1", false, false], ["new", true, true], ["new", false, true],
  ] as const) {
    bytes = bigBed(id);
    requests.mockClear();
    const result = await fetchTypeMap[type]({ trackModel: { type, url }, nav, reload });
    expect(result).toMatchObject([{ chr: "1", data: [{ rest: id + fields }] }]);
    const ranges = requests.mock.calls.map(([, init]) => new Headers(init.headers).get("range"));
    expect(ranges.some(range => range?.startsWith("bytes=0-"))).toBe(needsHeader);
    const modes = requests.mock.calls.map(([, init]) => init.cache);
    expect(new Set(modes)).toEqual(new Set([reload ? "reload" : "default"]));
  }
});

it("bounds unzoomed reads and rejects full downloads or plain BigBed", async () => {
  const request = vi.fn(async () => new Response("whole file"));
  vi.stubGlobal("fetch", request);
  const source = new BigBedFeatureSource(url, type);
  await expect(source.getData([{ chr: "1", start: 0, end: 50_000_001 }]))
    .rejects.toThrow(/zoom in/);
  expect(request).not.toHaveBeenCalled();
  await expect(source.getData(nav)).rejects.toThrow(/expected 206/);
  const plain = new BigBedFeatureSource(new Blob([bigBed("tx", 12)]), type);
  await expect(plain.getData(nav)).rejects.toThrow(/BED12\+8/);
  const noScore = new BigBedFeatureSource(new Blob([bigBed("tx", 20, 4)]), "rgbpeak");
  await expect(noScore.getData(nav)).rejects.toThrow(/score in column 5/);
});

it("reads the same BED9 peaks from a local file and remote ranges, even at low zoom", async () => {
  const example = new URL("../../../docs/static/downloads/rgbpeak/example.bb", import.meta.url);
  const bytes = new Uint8Array(readFileSync(example));
  const type = "rgbpeak";
  const nav = [{ chr: "17", start: 7660000, end: 7690000 }];
  const peakUrl = "https://example.org/peaks.bb";
  const options = { nav, basesPerPixel: 5000 };
  const local = await localFetchTypeMap[type]({
    ...options, trackModel: { type, id: "rgb", fileObj: new Blob([bytes]) },
  });
  const peaks = local[0].data;
  expect(local[0].chr).toBe("17");
  expect(peaks.map(peak => peak.score)).toEqual([500, 780, 370, 1000, 630, 290, 850, 460]);
  expect(peaks[0]).toEqual({
    start: 7660700, end: 7663300, name: "Peak_A", strand: "+", score: 500, color: "rgb(0,127,131)",
  });
  const requests = mockRanges(peakUrl, () => bytes);
  const trackModel = { type, url: peakUrl };
  expect(await fetchTypeMap[type]({ ...options, trackModel })).toEqual(local);
  await expect(fetchTypeMap.biggenepred({ ...options, trackModel: { ...trackModel, type: "biggenepred" } }))
    .rejects.toThrow(/BED12\+8/);
  requests.mockClear();
  expect(await fetchTypeMap[type]({ ...options, trackModel, reload: true })).toEqual(local);
  expect(new Set(requests.mock.calls.map(([, init]) => init.cache))).toEqual(new Set(["reload"]));
});
