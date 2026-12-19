import { beforeEach, expect, it, vi } from "vitest";
import { fetchGenomicData } from "../getRemoteData/fetchFunctions";
import Genome from "../models/Genome";
import Chromosome from "../models/Chromosome";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import { viewerModel, viewerRegion, watchViewerTrack, type ViewerRequest } from "./viewerData";

vi.mock("../getRemoteData/fetchFunctions", () => ({ fetchGenomicData: vi.fn() }));

const genome = new Genome("custom", [new Chromosome("scaf-2.1", 5000)]);
const config = { genome, navContext: genome.makeNavContext() } as GenomeConfig;
const input = {
  type: "refBed", name: "Genes", url: "/genes.gz", indexUrl: "/index.tabix",
  options: { flip: true, color: "red" }, metadata: { genome: "custom" },
};
const model = viewerModel(input, 0, "track", { color: "blue" });
const request: ViewerRequest = {
  model, width: 500, genomeName: "custom", reload: false,
  region: viewerRegion(config, "scaf-2.1:101-250")!,
};
const fetchData = vi.mocked(fetchGenomicData);
beforeEach(() => { fetchData.mockReset(); });

it("uses the parsed contig and explicit index, preserving the caller's options", async () => {
  fetchData.mockResolvedValueOnce([{ fetchResults: [{ result: [123] }] }]);
  const publish = vi.fn();
  watchViewerTrack(request, publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledWith(expect.objectContaining({ records: [123] })));
  expect(fetchData).toHaveBeenCalledWith([expect.objectContaining({
    genomicLoci: [expect.objectContaining({ chr: "scaf-2.1", start: 100, end: 250 })],
    trackModelArr: [expect.objectContaining({
      type: "refbed", indexUrl: "/index.tabix", flip: true,
      metadata: expect.objectContaining({ genome: "custom" }),
      options: expect.objectContaining({ color: "red", packageVersion: true }),
    })],
  })]);
  expect(input.options.flip).toBe(true);
  expect(input.metadata).toEqual({ genome: "custom" });
  expect(viewerRegion(config, "chr17:1-10")).toBeNull();
  expect(viewerRegion(config, "scaf-2.1:250-101")).toBeNull();
});

it("discards out-of-order results and ignores reads after cleanup", async () => {
  let resolveOld!: (result: unknown) => void;
  fetchData.mockReturnValueOnce(new Promise(resolve => { resolveOld = resolve; }));
  fetchData.mockResolvedValueOnce([{ fetchResults: [{ result: [2] }] }]);
  const publish = vi.fn();
  watchViewerTrack(request, publish)(); // StrictMode setup and immediate cleanup
  const cancel = watchViewerTrack(request, publish);
  await Promise.resolve();
  expect(fetchData).toHaveBeenCalledTimes(1);
  cancel();
  const current = { ...request, region: viewerRegion(config, "scaf-2.1:901-999")! };
  watchViewerTrack(current, publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledWith(expect.objectContaining({
    request: current, records: [2],
  })));
  resolveOld([{ fetchResults: [{ result: [1] }] }]);
  await new Promise(resolve => setTimeout(resolve, 0));
  expect(publish).toHaveBeenCalledTimes(1);
});

it("exposes individual track failures, supports fresh reads and hides signed URLs", async () => {
  const publish = vi.fn();
  fetchData.mockResolvedValueOnce([{ fetchResults: [{ result: [], errorType: "File not found (HTTP 404)" }] }]);
  watchViewerTrack(request, publish);
  await vi.waitFor(() => expect(publish).toHaveBeenCalledWith(expect.objectContaining({
    error: "File not found (HTTP 404)",
  })));
  fetchData.mockRejectedValueOnce(new Error("Failed reading https://example.org/data.gz?signature=private"));
  watchViewerTrack({ ...request, reload: true }, publish);
  await vi.waitFor(() => expect(publish).toHaveBeenLastCalledWith(expect.objectContaining({
    error: "Could not load track data",
  })));
  expect(fetchData.mock.calls[1][0][0].reload).toBe(true);
});
