import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { fetchTypeMap } from "./fetchTypeMap";

// Exercise the installed GMOD readers and generic-filehandle down to fetch.
// generic-filehandle 2 captures the worker global at module initialization.
vi.hoisted(() => {
  vi.stubGlobal("self", globalThis);
});
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));
vi.mock("./hicSource", () => ({ HicSource: class {} }));
vi.mock("./BigSourceWorker", () => ({ default: class {} }));

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const nav = [{ chr: "chr1", start: 0, end: 100 }];
const url = "https://data.example.org/test.bed.gz";

function ints(...values: number[]) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => buffer.writeUInt32LE(value, i * 4));
  return buffer;
}

// A single gzip block on chr1. The index points past a variable-length
// header, so a stale TBI combined with fresh data cannot read the new record.
function tabixPair(record: string, header = "", vcf = false) {
  const text = header + record + "\n";
  const index = Buffer.concat([
    Buffer.from("TBI\x01"),
    ints(1, vcf ? 2 : 0x10000, 1, 2, vcf ? 0 : 3, 35, 0, 5),
    Buffer.from("chr1\0"),
    // One bin and chunk, followed by the first linear index entry.
    ints(1, 4681, 1, header.length, 0, text.length, 0, 1, header.length, 0),
  ]);
  return { data: gzipSync(text), index: gzipSync(index) };
}

it("reads a replaced .gz and .gz.tbi from the same URLs and restores ordinary caching", async () => {
  let pair = tabixPair("chr1\t10\t20\told");
  const requests: [string, RequestCache | undefined, boolean][] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const ranged = new Headers(init.headers).has("range");
    requests.push([input, init.cache, ranged]);
    return new Response(input === url ? pair.data : pair.index);
  });
  const read = (reload: boolean) =>
    fetchTypeMap.bed({ nav, trackModel: { type: "bed", url }, reload });
  expect(await read(false)).toMatchObject([{ data: [{ 3: "old" }] }]);
  pair = tabixPair("chr1\t30\t40\tnew", "# changed header\n");
  expect(await read(true)).toMatchObject([{ data: [{ 3: "new" }] }]);
  expect(await read(false)).toMatchObject([{ data: [{ 3: "new" }] }]);
  expect(requests).toEqual(
    ["default", "reload", "default"].flatMap((mode) => [
      [url + ".tbi", mode, false],
      [url, mode, true],
    ]),
  );
});

function indexedPair(type: string) {
  if (type === "bam") {
    // Empty BAM + BAI with zero reference sequences.
    return {
      data: gzipSync(Buffer.from("BAM\x01" + "\0".repeat(8))),
      index: Buffer.from("BAI\x01" + "\0".repeat(4)),
    };
  }
  if (type === "vcf") {
    return tabixPair(
      "chr1\t11\t.\tA\tG\t.\tPASS\t.",
      "##fileformat=VCFv4.2\n#CHROM\tPOS\tID\tREF\tALT\tQUAL\tFILTER\tINFO\n",
      true,
    );
  }
  return tabixPair("chr1\t10\t20\tname");
}

it.each(["bed", "vcf", "bam"])(
  "reloads %s using only its original data URL and custom index URL",
  async (type) => {
    const dataUrl =
      "https://data.example.org/track." + (type === "bam" ? "bam" : type + ".gz");
    const indexUrl =
      "https://indexes.example.org/other." + (type === "bam" ? "bai" : "tbi") + "?v=2";
    const pair = indexedPair(type);
    const requests: [string, RequestCache | undefined][] = [];
    vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
      requests.push([input, init.cache]);
      return new Response(input === dataUrl ? pair.data : pair.index);
    });

    const trackModel = { type, url: dataUrl, indexUrl };
    const result = await fetchTypeMap[type]({ nav, trackModel, reload: true });
    expect(result[0].data.length).toBe(type === "bam" ? 0 : 1);
    expect(requests).toContainEqual([indexUrl, "reload"]);
    expect(requests).toContainEqual([dataUrl, "reload"]);
    expect(new Set(requests.map(([url]) => url))).toEqual(new Set([dataUrl, indexUrl]));
    expect(requests.every(([, cache]) => cache === "reload")).toBe(true);
  },
);

it.each(["bed", "vcf", "bam"])(
  "only retries the original %s URLs on an index or data failure",
  async (type) => {
    const dataUrl = "https://example.org/data?key=fixture";
    const indexUrl = "https://other.example.org/index?key=fixture";
    const trackModel = { type, url: dataUrl, indexUrl, options: { ensemblStyle: false } };
    const pair = indexedPair(type);
    const requests: [string, RequestCache | undefined][] = [];
    vi.spyOn(console, "error").mockImplementation(() => {});
    for (const blocked of [indexUrl, dataUrl]) {
      vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
        requests.push([input, init.cache]);
        if (input !== indexUrl || blocked === indexUrl) {
          throw new TypeError("Blocked by CORS");
        }
        return new Response(pair.index);
      });
      for (const reload of [false, true]) {
        requests.length = 0;
        await expect(fetchTypeMap[type]({ nav, trackModel, reload })).rejects.toBeDefined();
        const targets = blocked === indexUrl ? [indexUrl] : [indexUrl, dataUrl];
        const modes = reload ? ["reload"] : ["default", "reload"];
        expect(requests).toEqual(modes.flatMap((mode) => targets.map((url) => [url, mode])));
      }
    }
  },
);

it("does not share pending readers between different indexes for one data URL", async () => {
  const pair = tabixPair("chr1\t10\t20\tname");
  const requests: string[] = [];
  vi.stubGlobal("fetch", async (input: string) => {
    requests.push(input);
    return new Response(input === url ? pair.data : pair.index);
  });
  const indexes = [url + ".tbi", url + ".alternate.tbi"];
  await Promise.all(
    indexes.map((indexUrl) =>
      fetchTypeMap.bed({ nav, trackModel: { type: "bed", url, indexUrl } }),
    ),
  );
  expect(requests).toEqual(expect.arrayContaining(indexes));
});
