import { gzipSync } from "node:zlib";
import { afterEach, expect, it, vi } from "vitest";
import { fetchTypeMap } from "./fetchTypeMap";
import { loadIsoforms, reloadRefBed } from "../geneSearch/isoforms";
import { searchSources } from "../geneSearch/sources";
import { invalidateNames } from "../geneSearch/indexClient";

// Exercise the installed GMOD readers and generic-filehandle down to fetch.
// generic-filehandle 2 captures the worker global at module initialization.
vi.hoisted(() => {
  vi.stubGlobal("self", globalThis);
});
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));
vi.mock("./hicSource", () => ({ HicSource: class {} }));
vi.mock("./BigSourceWorker", () => ({ default: class {} }));
vi.mock("../geneSearch/indexClient", () => ({ invalidateNames: vi.fn() }));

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

// A single gzip block for one contig. The index points past a variable-length
// header, so a stale TBI combined with fresh data cannot read the new record.
function tabixPair(record: string, header = "", vcf = false) {
  const text = header + record + "\n";
  const name = Buffer.from(record.split("\t", 1)[0] + "\0");
  const index = Buffer.concat([
    Buffer.from("TBI\x01"),
    ints(1, vcf ? 2 : 0x10000, 1, 2, vcf ? 0 : 3, 35, 0, name.length), name,
    // One bin and chunk, followed by the first linear index entry.
    ints(1, 4681, 1, header.length, 0, text.length, 0, 1, header.length, 0),
  ]);
  return { data: gzipSync(text), index: gzipSync(index) };
}

it.each(["bed", "refbed"])("reads a replaced %s .gz and .gz.tbi at the same URLs and restores caching", async type => {
  let pair = tabixPair("chr1\t10\t20\told");
  const requests: [string, RequestCache | undefined, boolean][] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    const ranged = new Headers(init.headers).has("range");
    requests.push([input, init.cache, ranged]);
    return new Response(input === url ? pair.data : pair.index);
  });
  const read = (reload: boolean) =>
    fetchTypeMap[type]({ nav, trackModel: { type, url }, reload });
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

it.each([
  ["1", "chr1"], ["chr1", "1"], ["chrM", "MT"], ["MT", "M"], ["M", "M"],
])("renders a hosted searchable refBed on %s from indexed contig %s", async (chr, contig) => {
  const pair = tabixPair(contig + "\t10\t20\t10\t20\t+\tGene\tTX1\tcoding\t10\t20");
  const fetch = vi.fn(async (input: string) => new Response(input === url ? pair.data : pair.index));
  vi.stubGlobal("fetch", fetch);
  const trackModel = {
    type: "refbed", url, options: { searchIndex: url + ".names.tsv.gz", ensemblStyle: false },
  };
  const rows = await fetchTypeMap.refbed({
    nav: [{ ...nav[0], chr }, { ...nav[0], chr: "absent" }], trackModel,
  });
  expect(rows).toMatchObject([
    { chr, data: [{ chr, start: 10, end: 20, 6: "Gene", 7: "TX1" }] },
    { chr: "absent", data: [] },
  ]);
  expect(fetch.mock.calls.map(([file]) => file)).toEqual([url + ".tbi", url]);
});

it("preserves explicit Ensembl naming and display-only track settings", async () => {
  const pair = tabixPair("chr1\t10\t20\t10\t20\t+\tGene\tTX1\tcoding\t10\t20");
  vi.stubGlobal("fetch", async (input: string) => new Response(input === url ? pair.data : pair.index));
  const forced = { type: "refbed", url, options: { searchIndex: url + ".names.tsv.gz", ensemblStyle: true } };
  expect(await fetchTypeMap.refbed({ nav, trackModel: forced })).toEqual([{ chr: "chr1", data: [] }]);
  for (const type of ["refbed", "bed"]) {
    const trackModel = { type, url, options: { ensemblStyle: false } };
    expect(await fetchTypeMap[type]({ nav: [{ ...nav[0], chr: "1" }], trackModel })).toEqual([{ chr: "1", data: [] }]);
  }
});

it("renders, resolves isoforms and reloads a remote refBed beyond the TBI coordinate limit", async () => {
  const locus = { chr: "chr1", start: 2 ** 29 + 1024, end: 2 ** 29 + 1124 };
  const { chr, start, end } = locus;
  const trackModel = {
    type: "refbed", name: "Genes", id: 1, isSelected: false, metadata: {},
    url: "https://data.example.org/long.refbed.gz?rev=1",
    indexUrl: "https://indexes.example.org/long.csi?token=test#fragment",
    options: { searchIndex: "https://data.example.org/names.tsv.gz" },
  };
  const source = searchSources([trackModel], "test")[0];
  const hit = { symbol: "Gene", chrom: chr, start, end, strand: "-", geneId: "", matched: "Gene", rank: 0 };
  function pair(id: string, header: string) {
    const record = [chr, start, end, start, end, "-", "Gene", id, "coding", start, end].join("\t");
    const text = header + record + "\n";
    // CSI with Tabix BED metadata and one chunk in a depth-6 leaf bin.
    const aux = Buffer.concat([ints(0x10000, 1, 2, 3, 35, 0, 5), Buffer.from("chr1\0")]);
    const bin = (8 ** 6 - 1) / 7 + Math.floor(start / 2 ** 14);
    const index = Buffer.concat([
      Buffer.from("CSI\x01"), ints(14, 6, aux.length), aux,
      ints(1, 1, bin, header.length, 0, 1, header.length, 0, text.length, 0),
    ]);
    return { data: gzipSync(text), index: gzipSync(index) };
  }
  let files = pair("tx1", "");
  const requests: [string, RequestCache | undefined][] = [];
  vi.stubGlobal("fetch", async (input: string, init: RequestInit) => {
    requests.push([input, init.cache]);
    return new Response(input === trackModel.url ? files.data : files.index);
  });
  for (const [id, reload] of [["tx1", false], ["tx2", true]] as const) {
    if (reload) {
      files = pair(id, "# changed header\n");
      reloadRefBed(trackModel);
    }
    const rows = await fetchTypeMap.refbed({ nav: [locus], trackModel, reload });
    expect(rows).toMatchObject([{ data: [{ ...locus, 7: id }] }]);
    const genes = await loadIsoforms({ source, chr, hit }, new AbortController().signal);
    expect(genes).toMatchObject([{ id, locus, strand: "-" }]);
  }
  expect(invalidateNames).toHaveBeenCalledWith(trackModel.options.searchIndex);
  expect(requests).toEqual(
    ["default", "default", "reload", "reload"].flatMap(mode => [
      [trackModel.indexUrl, mode], [trackModel.url, mode],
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

it.each(["bed", "refbed", "vcf", "bam"])(
  "reloads %s using only its original data URL and custom index URL",
  async (type) => {
    const dataUrl =
      "https://data.example.org/track." + (type === "bam" ? "bam" : type + ".gz");
    const indexUrl =
      "https://indexes.example.org/other." + (type === "bam" ? "bai" : "tbi") +
      (type === "refbed" ? "?next=other.csi" : "?v=2");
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
