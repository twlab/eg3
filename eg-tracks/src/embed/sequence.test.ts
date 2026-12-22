import { afterEach, expect, it, vi } from "vitest";
import { parseSiteGenome } from "../genome-hub/SiteGenome";
import DisplayedRegionModel from "../models/DisplayedRegionModel";
import { createSequenceSource } from "./sequence";

const post = vi.hoisted(() => vi.fn());
const terminate = vi.hoisted(() => vi.fn());

vi.mock("../../../eg-browser/src/lib/fasta.worker?worker&inline", () => ({
  default: class {
    terminate = terminate;
    onerror?: () => void;
    onmessage?: (event: { data: unknown }) => void;
    postMessage({ id, job }) {
      const reply = post(job);
      if (reply === "crash") queueMicrotask(() => this.onerror?.());
      else if (reply !== "pending") queueMicrotask(() => this.onmessage?.({ data: { id, ...reply } }));
    }
  },
}));

const chromosomes = [{ name: "chrA", length: 2_000_000 }];
const publicFasta = { url: "https://example.org/sequence.fa" };
const config = parseSiteGenome({
  id: "test", chromosomes, publicFasta, defaultRegion: "chrA:3-6",
}, "test");
const region = new DisplayedRegionModel(config.navContext, 2, 6);

afterEach(() => vi.resetAllMocks());

it("does not open a reference until a bounded read and shares that index with the ruler", async () => {
  expect(createSequenceSource({ ...config, publicFasta: undefined })).toBeUndefined();
  const source = createSequenceSource(config)!;
  await expect(source.read("chrA", 0, 1_000_001)).rejects.toThrow("1,000,000");
  expect(post).not.toHaveBeenCalled();
  post.mockImplementation(job => job.type === "read" ? { result: ["ACGT"] } : {});
  const [sequence, bases] = await Promise.all([source.read("chrA", 2, 6), source.getData(region)]);
  expect(sequence).toBe("ACGT");
  expect(bases[0].sequence).toBe("ACGT");
  expect(bases[0].getLocus()).toMatchObject({ chr: "chrA", start: 2, end: 6 });
  const read = { type: "read", loci: [{ chr: "chrA", start: 2, end: 6 }] };
  expect(post.mock.calls.flat()).toEqual([{ type: "open", input: publicFasta, chromosomes }, read, read]);
  source.dispose();
  expect(terminate).toHaveBeenCalledOnce();
});

it("keeps a local reference local and cancels concurrent opens without reporting a track error", async () => {
  const files = { fasta: new File([], "a.fa.gz"), index: new File([], "a.fai"), gzi: new File([], "a.gzi") };
  const report = vi.fn();
  const source = createSequenceSource(config, files, report)!;
  post.mockReturnValue("pending");
  const first = source.getData(region);
  const second = source.read("chrA", 2, 6);
  expect(post).toHaveBeenCalledWith({ type: "open", input: files, chromosomes });
  source.dispose();
  await expect(first).rejects.toThrow("Cancelled");
  await expect(second).rejects.toThrow("Cancelled");
  await expect(source.read("chrA", 2, 6)).rejects.toThrow("detached");
  expect(report).not.toHaveBeenCalled();
  expect(terminate).toHaveBeenCalledOnce();
});

it("reports ruler errors, rejects direct reads and retries a failed open", async () => {
  const report = vi.fn();
  const source = createSequenceSource(config, undefined, report)!;
  post.mockReturnValueOnce({ error: "Index unavailable" })
    .mockReturnValueOnce({})
    .mockReturnValueOnce({ error: "Read failed" })
    .mockReturnValueOnce({ result: ["ACGT"] });
  await expect(source.getData(region)).rejects.toThrow("Index unavailable");
  expect(report).toHaveBeenCalledWith(new Error("Index unavailable"));
  await expect(source.read("chrA", 2, 6)).rejects.toThrow("Read failed");
  expect(report).toHaveBeenCalledOnce();
  await expect(source.read("chrA", 2, 6)).resolves.toBe("ACGT");
  source.dispose();
});

it("keeps stale errors off the current view and reopens after an unexpected worker exit", async () => {
  const report = vi.fn();
  const source = createSequenceSource(config, undefined, report)!;
  post.mockReturnValueOnce({})
    .mockReturnValueOnce({ error: "Old interval" })
    .mockReturnValueOnce({ result: ["TTTT"] })
    .mockReturnValueOnce("crash")
    .mockReturnValueOnce({})
    .mockReturnValueOnce({ result: ["ACGT"] });
  const old = source.getData(region);
  const current = source.getData(new DisplayedRegionModel(config.navContext, 6, 10));
  await expect(old).rejects.toThrow("Old interval");
  expect((await current)[0].sequence).toBe("TTTT");
  expect(report).not.toHaveBeenCalled();
  await expect(source.read("chrA", 2, 6)).rejects.toThrow("FASTA reader");
  expect(terminate).toHaveBeenCalledOnce();
  await expect(source.read("chrA", 2, 6)).resolves.toBe("ACGT");
  source.dispose();
});
