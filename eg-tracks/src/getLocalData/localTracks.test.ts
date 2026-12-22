import { deflateSync, gzipSync } from "node:zlib";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { fetchGenomicData } from "../getRemoteData/fetchFunctions";
import TrackModel from "../models/TrackModel";
import { releaseLocalReader, textFetchTypeMap } from "./localFetchTypeMap";

vi.hoisted(() => {
  vi.stubGlobal("self", globalThis);
});
// Use hic-straw's ES module in Vitest. Its UMD build expects a browser bundler.
vi.mock("hic-straw/dist/hic-straw.min.js", () =>
  import("hic-straw/dist/hic-straw.esm.js"),
);
vi.mock("../getRemoteData/BigSourceWorker", () => ({ default: class {} }));
vi.mock("./LocalBigSource", () => ({ default: class {} }));

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.stubGlobal("FileReader", class {
    result?: ArrayBuffer;
    async readAsText(blob: Blob) {
      this.onload?.({ target: { result: await blob.text() } });
    }
    onload?: (e?: any) => void;
    async readAsArrayBuffer(blob: Blob) {
      this.result = await blob.arrayBuffer();
      this.onload?.();
    }
  });
});

afterEach(() => vi.unstubAllGlobals());

const locus = { chr: "chr1", start: 0, end: 100 };

async function readTrack(track: any, region = locus) {
  const [data] = await fetchGenomicData([{
    primaryGenName: "hg19",
    genomicLoci: [region],
    visData: {
      visRegion: {
        _navContext: { _name: "hg19", _features: [{ name: region.chr, locus: region }] },
        _startBase: 0,
        _endBase: 100,
      },
    },
    trackModelArr: [new TrackModel({ name: "test", id: crypto.randomUUID(), ...track })],
  }]);
  return data.fetchResults[0];
}

function ints(...values: number[]) {
  const buffer = Buffer.alloc(values.length * 4);
  values.forEach((value, i) => buffer.writeUInt32LE(value, i * 4));
  return buffer;
}

// Minimal .hic v8 with one resolution and one contact between bins 1 and 3.
function hic() {
  const header = Buffer.concat([
    Buffer.from("HIC\0"), ints(8, 0, 0), Buffer.from("hg19\0"),
    ints(0, 1), Buffer.from("chr1\0"), ints(100, 1, 10, 0),
  ]);
  const block = deflateSync(Buffer.concat([
    ints(1, 1, 3), Buffer.from([0, 1, 1, 0, 0, 0, 1, 0, 0, 0, 7, 0]),
  ]));
  const matrix = Buffer.concat([
    ints(0, 0, 1), Buffer.from("BP\0"), ints(0, 0, 0, 0, 0, 10, 50, 1, 1),
    ints(0, header.length, 0, block.length),
  ]);
  const position = header.length + block.length;
  header.writeUInt32LE(position + matrix.length, 8);
  const footer = Buffer.concat([
    ints(24, 1), Buffer.from("0_0\0"), ints(position, 0, matrix.length, 0, 0, 0),
  ]);
  return new File([header, block, matrix, footer], "test.hic");
}

it("reads a local .hic in the browser fetch path with no URL", async () => {
  const track = await readTrack({ type: "hic", fileObj: hic(), url: "" });
  expect(track.errorType).toBeNull();
  expect(track.fileInfos).toMatchObject({ resolutions: [10], normOptions: ["NONE"] });
  expect(track.result).toMatchObject([
    { locus1: { start: 10 }, locus2: { start: 30 }, score: 7 },
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it("applies a dynamic Hi-C setting to both frames without changing the input files", async () => {
  const tracks = [1, 2].map(id => ({
    name: "map " + id, id, type: "hic", url: "", fileObj: hic(), options: { normalization: "KR" },
  }));
  const result = await readTrack({ type: "dynamichic", tracks, options: { normalization: "NONE" } });
  expect(result.errorType).toBeNull();
  expect(result.result).toMatchObject([[{ score: 7 }], [{ score: 7 }]]);
  expect(result.trackModel.tracks.map(frame => frame.options.normalization)).toEqual(["KR", "KR"]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ["hic", false, "Local Tracks"],
  ["bed", true, "Local Text Tracks"],
] as const)("prompts to re-add a %s file detached by session restore", async (type, isText, menu) => {
  const restored = JSON.parse(JSON.stringify({ type, isText, url: "", fileObj: hic() }));
  const track = await readTrack(restored);
  expect(track.errorType).toContain("Tracks → " + menu);
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps the missing URL error for a track with no local file", async () => {
  const track = await readTrack({ type: "hic", url: "" });
  expect(track.errorType).toContain("No URL provided");
  expect(fetch).not.toHaveBeenCalled();
});

function tabixPair(record: string, chromosomes = ["chr1"]) {
  const text = chromosomes.map((chr, i) =>
    chr + "\t" + (10 + i) + "\t20\t" + record + "\n").join("");
  const names = Buffer.from(chromosomes.join("\0") + "\0");
  const index = Buffer.concat([
    Buffer.from("TBI\x01"), ints(chromosomes.length, 0x10000, 1, 2, 3, 35, 0, names.length),
    names, ...chromosomes.map(() => ints(1, 4681, 1, 0, 0, text.length, 0, 1, 0, 0)),
  ]);
  return [
    new File([gzipSync(text)], "test.gz"),
    new File([gzipSync(index)], "test.gz.tbi"),
  ];
}

it.each([
  ["chrM", ["MT"], 10],
  ["chrM", ["M"], 10],
  ["M", ["MT", "M"], 11],
  ["MT", ["chrM"], 10],
  ["chrUn", ["chr1", "Un"], 11],
  ["1", ["chr1"], 10],
  ["chr1", ["1", "chr1"], 11],
] as const)("renders a searchable refBed for %s using names from %j", async (chr, chromosomes, start) => {
  const [data, index] = tabixPair("11\t20\t+\tGeneA\tTX1\tcoding\t11\t20", [...chromosomes]);
  const names = new File([], data.name + ".names.tsv.gz");
  const track = await readTrack({
    type: "refBed", fileObj: data, files: [data, index, names], options: { ensemblStyle: false },
  }, { ...locus, chr });
  expect(track.errorType).toBeNull();
  expect(track.result).toMatchObject([{ chr, data: [{ chr, start, 6: "GeneA", 7: "TX1" }] }]);
  expect(fetch).not.toHaveBeenCalled();
});

it("releases a local reader when its embedded row is replaced", async () => {
  const id = crypto.randomUUID();
  const read = (gene: string) => {
    const [data, index] = tabixPair("11\t20\t+\t" + gene + "\tTX1\tcoding\t11\t20");
    return readTrack({ id, type: "refbed", fileObj: data, files: [data, index] });
  };
  expect((await read("First")).result[0].data[0][6]).toBe("First");
  releaseLocalReader(id);
  expect((await read("Second")).result[0].data[0][6]).toBe("Second");
  releaseLocalReader(id);
});

it("keeps explicit naming settings on display-only refBed tracks", async () => {
  const [data, index] = tabixPair("11\t20\t+\tGeneA\tTX1\tcoding\t11\t20", ["1"]);
  const track = await readTrack({
    type: "refbed", fileObj: data, files: [data, index], options: { ensemblStyle: false },
  });
  expect(track.errorType).toBeNull();
  expect(track.result).toEqual([{ chr: "chr1", data: [] }]);
  expect(fetch).not.toHaveBeenCalled();
});

it("honors an explicit chromosome alias in a full-resolution local text query", async () => {
  const trackModel = {
    id: "alias", type: "bedgraph", textConfig: {}, options: { ensemblStyle: true },
    fileObj: new File(["chr2\t1\t2\t1\n1\t10\t20\t0\n"], "mixed.bedgraph"),
  };
  const groups = await textFetchTypeMap.bedgraph({ nav: [locus], trackModel, fullResolution: true });
  expect(groups).toMatchObject([{ chr: "chr1", data: [{ chr: "1", start: 10, end: 20, 3: "0" }] }]);
  expect(fetch).not.toHaveBeenCalled();
});

it("reads local mitochondrial bedGraph from MT while preferring an explicit M", async () => {
  for (const alt of [false, true]) {
    const trackModel = {
      id: "mito-" + alt, type: "bedgraph", textConfig: {}, options: { ensemblStyle: true },
      fileObj: new File(["MT\t10\t20\t4\n" + (alt ? "M\t10\t20\t7\n" : "")], "m.bedgraph"),
    };
    const nav = [{ ...locus, chr: "chrM" }];
    const groups = await textFetchTypeMap.bedgraph({ nav, trackModel, fullResolution: true });
    expect(groups).toMatchObject([{ chr: "chrM", data: [{ 3: alt ? "7" : "4" }] }]);
  }
});

it("keeps quoted labels and coordinates together in a local text track", async () => {
  const text = 'chr1\t10\t20\t"Sample A, ""replicate 1"""\r\nchr1\t40\t50\t"Sample B"\r\n';
  const track = await readTrack({
    type: "bed", fileObj: new File([text], "peaks.bed"), isText: true, textConfig: {},
  });
  expect(track.errorType).toBeNull();
  expect(track.result).toMatchObject([{ chr: "chr1", data: [
    { start: 10, end: 20, 3: 'Sample A, "replicate 1"' },
    { start: 40, end: 50, 3: "Sample B" },
  ] }]);
  expect(fetch).not.toHaveBeenCalled();
});

it("reads tab and space separated longrangecolor text with commas inside the color", async () => {
  const text = "chr1\t10\t20\tchr1:40-50,-7.25\tFeature A\trgb(10, 20, 30)\n" +
    "chr1     40   50    chr1:10-20,2  FeatureB   #A7226E\n";
  const track = await readTrack({
    type: "longrangecolor", fileObj: new File([text], "loops.txt"), isText: true, textConfig: {},
  });
  expect(track.errorType).toBeNull();
  expect(track.result).toMatchObject([{ chr: "chr1", data: [
    { 3: "chr1:40-50,-7.25", 4: "Feature A", 5: "rgb(10, 20, 30)" },
    { 3: "chr1:10-20,2", 4: "FeatureB", 5: "#A7226E" },
  ] }]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each(["local", "remote"])("reads %s indexed longrangecolor tracks", async (source) => {
  const [data, index] = tabixPair("chr1:40-50,-7.25\tFeature A\t#A7226E");
  const url = "https://example.org/loops.gz";
  const files = source === "local" ? { fileObj: index, files: [index, data] } : { url };
  if (source === "remote") {
    vi.stubGlobal("fetch", async (input: string) => new Response(input === url ? data : index));
  }
  const track = await readTrack({ type: "longrangecolor", ...files });
  expect(track.errorType).toBeNull();
  expect(track.result).toMatchObject([
    { chr: "chr1", data: [{ start: 10, 3: "chr1:40-50,-7.25", 4: "Feature A", 5: "#A7226E" }] },
  ]);
});

it("reads local longrange data with the index selected first", async () => {
  const [data, index] = tabixPair("chr1:40-50,7\t1\t+");
  const track = await readTrack({ type: "longrange", fileObj: index, files: [index, data] });
  expect(track.errorType).toBeNull();
  expect(track.result).toMatchObject([
    { chr: "chr1", data: [{ start: 10, 3: "chr1:40-50,7" }] },
  ]);
  expect(fetch).not.toHaveBeenCalled();
});

it.each([
  ["/browser/hg19/test.gz", undefined],
  ["/browser/hg19/test.gz", "/indexes/test.tbi"],
  ["//data.example.org/test.gz", "//cdn.example.org/test.tbi"],
])("resolves %s and %s in an inline worker", async (url, indexUrl) => {
  const origin = "https://mirror.example.org";
  vi.stubGlobal("location", new URL("blob:" + origin + "/worker-id"));
  const [data, index] = tabixPair("7");
  const requests: string[] = [];
  const dataUrl = new URL(url!, origin).href;
  const expectedIndex = indexUrl ? new URL(indexUrl, origin).href : dataUrl + ".tbi";
  vi.stubGlobal("fetch", async (input: string) => {
    // Native fetch cannot resolve an absolute path against a blob URL.
    const request = new URL(input, location.href).href;
    requests.push(request);
    return new Response(request === dataUrl ? data : index);
  });
  const track = await readTrack({ type: "bedGraph", url, indexUrl });
  expect(track.errorType).toBeNull();
  expect(track.trackModel.url).toBe(url);
  expect(track.trackModel.indexUrl).toBe(indexUrl);
  expect(track.result).toMatchObject([
    { chr: "chr1", data: [{ start: 10, 3: "7" }] },
  ]);
  expect(requests).toEqual([expectedIndex, dataUrl]);
});

it("keeps local index errors readable", async () => {
  const [data] = tabixPair("chr1:40-50,7\t1\t+");
  const index = new File(["broken"], "test.gz.tbi");
  const track = await readTrack({ type: "longrange", fileObj: data, files: [data, index] });
  expect(track.errorType).toMatch(/\.tbi/);
  expect(fetch).not.toHaveBeenCalled();
});

it("explains how to supply the missing index of a local hub track", async () => {
  const [data] = tabixPair("chr1:40-50,7\t1\t+");
  const track = await readTrack({ type: "longrange", fileObj: data, files: [data, undefined] });
  expect(track.errorType).toMatch(/matching \.tbi/);
  expect(fetch).not.toHaveBeenCalled();
});
