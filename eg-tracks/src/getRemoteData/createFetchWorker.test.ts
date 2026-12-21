import { afterAll, beforeAll, expect, it, vi } from "vitest";
import type { FetchWorkerRequest } from "./createFetchWorker";

// Exercise the worker entry and both fetch paths with no network access.
vi.mock("../getLocalData/localFetchTypeMap", () => ({ workerLocalFetchTypeMap: {} }));
vi.mock("./fetchTypeMap", () => ({
  workerFetchTypeMap: {
    bed: async () => [{ chr: "chr1", start: 20, end: 40 }],
    genomealign: async () => [{
      chr: "chr1", start: 0, end: 100, strand: "+",
      3: "id:'a', genomealign:{chr:'chr2', start:200, stop:300, strand:'+'}",
    }],
  },
}));

const worker = {
  importScripts: vi.fn(),
  postMessage: vi.fn(),
  onmessage: null as null | ((event: { data: FetchWorkerRequest }) => Promise<void>),
};

beforeAll(async () => {
  vi.stubGlobal("self", worker);
  vi.stubGlobal("postMessage", worker.postMessage);
  await import("./createFetchWorker");
});
afterAll(() => vi.unstubAllGlobals());

async function dispatch(data: FetchWorkerRequest) {
  worker.postMessage.mockClear();
  await worker.onmessage!({ data });
  expect(worker.postMessage).toHaveBeenCalledTimes(1);
  return worker.postMessage.mock.calls[0][0];
}

it("returns the track batch with its generation and worker index", async () => {
  const response = await dispatch({
    kind: "tracks",
    payload: [{
      primaryGenName: "hg38", visData: { visRegion: {} },
      trackModelArr: [{ type: "bed", id: "signal", metadata: {}, url: "test.bed.gz" }],
      generation: 3, _workerIdx: 2,
    }],
  });
  expect(response).toMatchObject([{
    generation: 3, _workerIdx: 2,
    fetchResults: [{ id: "signal", result: [{ chr: "chr1", start: 20, end: 40 }] }],
  }]);
});

it("returns a genome alignment with its navigation state", async () => {
  const region = {
    _startBase: 0, _endBase: 100,
    _navContext: {
      _name: "hg38",
      _features: [{ name: "chr1", locus: { chr: "chr1", start: 0, end: 1000 } }],
    },
  };
  const response = await dispatch({
    kind: "alignment",
    payload: {
      primaryGenName: "hg38", generation: 5,
      windowWidth: 100, bpRegionSize: 100,
      visData: { visRegion: region, viewWindowRegion: region, visWidth: 100 },
      trackToFetch: [{
        id: "alignment", querygenome: "mm10", options: { displayMode: "rough" },
      }],
    },
  });
  expect(response).toMatchObject({
    navData: { generation: 5, primaryGenName: "hg38" },
    fetchResults: {
      alignment: { errorType: null, records: { queryGenome: "mm10", isFineMode: false } },
    },
  });
});
