import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Chromosome from "../models/Chromosome";
import Genome from "../models/Genome";
import { searchNames } from "./indexClient";
import { NameIndex } from "./names";
import { resolveLabelFile } from "./regionLookup";
import type { SearchTab } from "./sources";

vi.mock("./indexClient", () => ({ searchNames: vi.fn() }));
vi.mock("./isoforms", () => ({ loadIsoforms: vi.fn() }));
vi.mock("./bigGenePredIsoforms", () => ({ bigGenePredIsoforms: vi.fn() }));

const genome = new Genome("demo", [new Chromosome("chr1", 1000)]);
const indexed = { label: "Local", source: {
  label: "Local", url: "https://example.org/genes.gz", indexUrl: "index", namesUrl: "names",
} };
const names = new NameIndex([
  "GENE\t1\t120\t400\t-\tG1.1\tT1",
  "DUP\t1\t500\t600\t+\tG2\tT2",
  "DUP\t1\t700\t800\t+\tG3\tT3",
].join("\n"));
const read = (text: string, tab?: SearchTab) => resolveLabelFile(text, genome, tab, new AbortController().signal);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.mocked(searchNames).mockImplementation(async (_, query) => names.search(query));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("keeps valid labels in order, including repeats, and skips unresolved or ambiguous rows", async () => {
  const text = [
    "gene", "missing", "chr1:1-80", "DUP", "chr1\t80\t120\tlabel:A\t0\t-", "GEN", "G1", "chr1:80-1001",
  ].join("\r\n");
  expect(await read(text, indexed)).toMatchObject({
    skipped: 4,
    loci: [
      { label: "GENE", locus: { chr: "chr1", start: 120, end: 400 } },
      { label: "chr1:1-80", locus: { start: 0, end: 80 } },
      { label: "label:A", locus: { start: 80, end: 120 } },
      { label: "GENE", locus: { start: 120, end: 400 } },
    ],
  });
  expect(fetch).not.toHaveBeenCalled();
});

it("accepts files without a gene source and ignores comments, BED headers and blank lines", async () => {
  const text = "\n # comment\ntrack name=Test\nbrowser position chr1:1-10\nchrom\tchromStart\tchromEnd\n";
  expect(await read(text)).toEqual({ loci: [], skipped: 0 });
  expect(await read(text + "GENE\nchr1 0 20\n")).toMatchObject({
    skipped: 1, loci: [{ label: "chr1 0 20", locus: { start: 0, end: 20 } }],
  });
  expect(fetch).not.toHaveBeenCalled();
});

it("keeps malformed BED rows and coordinates out of reference gene requests", async () => {
  const text = "chr1\tbad\t123\tprivate\nchr1\t\t123\t250\nchr1:23-\nchr1 400\nchr1:0-1\nchr2:1-3\n\t\t\tprivate-label\n\tchr1\t10\t20";
  expect(await read(text, { label: "Reference genes" })).toEqual({ loci: [], skipped: 8 });
  expect(fetch).not.toHaveBeenCalled();
});

it("fails the whole file on network or index errors and never tries a second source", async () => {
  vi.mocked(searchNames).mockRejectedValueOnce(new RangeError("Index truncated"));
  await expect(read("chr1:1-100\nGENE", indexed)).rejects.toThrow("Index truncated");
  expect(fetch).not.toHaveBeenCalled();
  vi.mocked(fetch).mockResolvedValueOnce(new Response(null, { status: 503 }));
  await expect(read("chr1:1-100\nGENE", { label: "Reference genes" })).rejects.toThrow("Gene lookup failed");
});

it("cancels during the first batch without processing later rows", async () => {
  const controller = new AbortController();
  const result = resolveLabelFile("GENE\nG1\nGENE\nGENE\nG1", genome, indexed, controller.signal);
  controller.abort();
  await expect(result).rejects.toMatchObject({ name: "AbortError" });
  expect(searchNames).toHaveBeenCalledTimes(4);
});
