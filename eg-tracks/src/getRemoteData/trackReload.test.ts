import { expect, it, vi } from "vitest";
import { fetchGenomicData } from "./fetchFunctions";

// Keep the worker entry point and source cache real, but control the order in
// which indexed readers resolve. No requests leave the test process.
const readers = vi.hoisted(() => [] as Array<{
  cache: RequestCache;
  resolve: (data: number[]) => void;
  reject: (error: Error) => void;
}>);

vi.mock("./tabixSource", () => ({
  default: class {
    constructor(_url: string, _index: string, _limit: number, private cache: RequestCache) {}
    getData() {
      return new Promise<number[]>((resolve, reject) => {
        readers.push({ cache: this.cache, resolve, reject });
      });
    }
  },
}));
vi.mock("./hicSource", () => ({ HicSource: class {} }));
vi.mock("./BigSourceWorker", () => ({ default: class {} }));
vi.mock("../getLocalData/localFetchTypeMap", () => ({ localFetchTypeMap: {} }));

it("starts a fresh reader while the original one is stalled and tags both results", async () => {
  const request = {
    primaryGenName: "hg38",
    visData: { visRegion: {} },
    trackModelArr: [
      { id: "signal", type: "bed", metadata: {}, url: "https://example.org/test.bed.gz" },
    ],
    generation: 1,
    _workerIdx: 2,
  };
  const stale = fetchGenomicData([request]);
  const retry = fetchGenomicData([{ ...request, generation: 2, reload: true }]);
  expect(readers.map((reader) => reader.cache)).toEqual(["default", "reload"]);
  readers[1].resolve([100]);
  expect(await retry).toMatchObject([{
    generation: 2, reload: true, _workerIdx: 2,
    fetchResults: [{ id: "signal", result: [100], errorType: null }],
  }]);
  readers[0].reject(new Error("Late failure"));
  expect(await stale).toMatchObject([{
    generation: 1, _workerIdx: 2,
    fetchResults: [{ id: "signal", errorType: "Late failure" }],
  }]);
  expect(request.trackModelArr[0]).not.toHaveProperty("generation");
});
