import { afterEach, expect, it, vi } from "vitest";
import { BigWig } from "@gmod/bbi";
import { TabixIndexedFile } from "@gmod/tabix";
import { localFetchTypeMap } from "../getLocalData/localFetchTypeMap";
import { createSignalReader, fetchTypeMap } from "./fetchTypeMap";

vi.hoisted(() => vi.stubGlobal("self", globalThis));
vi.mock("./fetchFunctions", () => ({ chromAlias: {} }));
vi.mock("./BigSourceWorker", () => ({ default: class {} }));
vi.mock("../getLocalData/LocalBigSource", () => ({ default: class {} }));
afterEach(() => vi.restoreAllMocks());

const nav = [{ chr: "chr1", start: 0, end: 100_001 }];
const options = { ensemblStyle: true };
const url = "https://data.example.org/track";
const files = [new File([], "data.gz"), new File([], "data.gz.tbi")];

it.each(["local", "remote"])("requests original %s bigWig signal only when plotting at full resolution", async source => {
  const reader = source === "local" ? localFetchTypeMap.bigwig : fetchTypeMap.bigwig;
  const trackModel = { type: "bigwig", id: 1, url, fileObj: new File([], "test.bw"), options };
  const get = vi.spyOn(BigWig.prototype, "getFeatures").mockResolvedValue([]);
  await reader({ nav, trackModel });
  await reader({ nav, trackModel, fullResolution: true });
  expect(get.mock.calls[0][3]).toBeUndefined();
  expect(get.mock.calls[1]).toEqual(["1", 0, 100_001, { scale: 1000 }]);
});

it.each(["local", "remote"])("keeps all %s Tabix records for full reads and still samples for display", async source => {
  const reader = source === "local" ? localFetchTypeMap.bedgraph : fetchTypeMap.bedgraph;
  const trackModel = { type: "bedgraph", id: 2, files, url, options };
  vi.spyOn(TabixIndexedFile.prototype, "getLines").mockImplementation(async (chr, _s, _e, opts) => {
    const cb = typeof opts === "function" ? opts : opts.lineCallback;
    for (let i = 0; i <= 100_000; ++i) cb(`${chr}\t${i}\t${i + 1}\t42`, i);
  });
  const [display] = await reader({ nav, trackModel });
  expect(display.data).toHaveLength(100_000);
  const [plot] = await reader({ nav, trackModel, fullResolution: true });
  expect(plot.data).toHaveLength(100_001);
  expect(plot.data[1]).toMatchObject({ chr: "1", start: 1, end: 2, 3: "42" });
});

it("reuses a signal index across batches without sharing it with another calculation or display", async () => {
  const get = vi.spyOn(BigWig.prototype, "getFeatures").mockResolvedValue([]);
  const request = { nav, trackModel: { type: "bigwig", url, options }, fullResolution: true };
  const read = createSignalReader();
  await read(request);
  await read(request);
  await createSignalReader()(request);
  await fetchTypeMap.bigwig(request);
  expect(get.mock.contexts[0]).toBe(get.mock.contexts[1]);
  expect(get.mock.contexts[0]).not.toBe(get.mock.contexts[2]);
  expect(get.mock.contexts[0]).not.toBe(get.mock.contexts[3]);
});
