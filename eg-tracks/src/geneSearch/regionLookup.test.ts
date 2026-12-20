import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Chromosome from "../models/Chromosome";
import Genome from "../models/Genome";
import { bigGenePredIsoforms } from "./bigGenePredIsoforms";
import { searchNames } from "./indexClient";
import { loadIsoforms } from "./isoforms";
import { NameIndex } from "./names";
import { refBedGene } from "./refBed";
import { resolveRegionList } from "./regionLookup";
import type { SearchTab } from "./sources";

vi.mock("./indexClient", () => ({ searchNames: vi.fn() }));
vi.mock("./isoforms", () => ({ loadIsoforms: vi.fn() }));
vi.mock("./bigGenePredIsoforms", () => ({ bigGenePredIsoforms: vi.fn() }));

const genome = new Genome("demo", [new Chromosome("chr1", 2000)]);
const source = { label: "Genes", url: "https://example.org/genes.gz", namesUrl: "names", indexUrl: "index" };
const file = { label: source.label, source };
const names = new NameIndex([
  "TP53\t1\t100\t400\t-\tG1.1\tT1.2,T2,NM_1.1",
  "MIR-10-11\t1\t600\t700\t+\tG2\tT3",
  "DUP\t1\t810\t830\t+\tG3\tT4",
  "DUP\t1\t850\t880\t+\tG4\tT5",
].join("\n"));
const transcripts = [
  refBedGene(["1", "", "", "100", "300", "-", "TP53", "T2"], "chr1", 100, 300),
  refBedGene(["1", "", "", "200", "400", "-", "TP53", "T1.2", "", "", "",
    JSON.stringify({ maneStat: "Select", "NCBI id": "NM_1.1" })], "chr1", 200, 400),
];
const resolve = (rows: string[], tab?: SearchTab) =>
  resolveRegionList(rows, genome, tab, new AbortController().signal);

beforeEach(() => {
  vi.stubGlobal("fetch", vi.fn());
  vi.mocked(searchNames).mockImplementation(async (_, query) => names.search(query));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("keeps symbol and gene ID spans in input order without fetching transcripts", async () => {
  for (const query of ["tp53", "G1"]) {
    expect(await resolve(["MIR-10-11", "chr1:1-10", query], file)).toMatchObject([
      { name: "MIR-10-11", locus: { start: 600, end: 700 } },
      { locus: { start: 0, end: 10 } },
      { name: "TP53", strand: "-", locus: { chr: "chr1", start: 100, end: 400 } },
    ]);
  }
  expect(loadIsoforms).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("restricts versionless transcript IDs and MANE aliases to the matching transcript", async () => {
  vi.mocked(loadIsoforms).mockResolvedValue(transcripts);
  expect(await resolve(["T1", "NM_1.1"], file)).toMatchObject([
    { name: "T1.2", strand: "-", locus: { start: 200, end: 400 } },
    { name: "NM_1.1", strand: "-", locus: { start: 200, end: 400 } },
  ]);
});

it("rejects an entire list for ambiguous, partial, typo, missing or duplicate names without fallback", async () => {
  await expect(resolve(["TP53", "DUP"], file)).rejects.toThrow(/multiple locations/);
  for (const query of ["TP5", "TP35", "missing"]) {
    await expect(resolve(["chr1:10-20", query], file)).rejects.toThrow(/Could not find .* in Genes/);
  }
  await expect(resolve(["TP53", "G1.1"], file)).rejects.toThrow(/more than once/);
  expect(fetch).not.toHaveBeenCalled();
});

it("checks Trix words against actual gene and transcript fields, excluding description terms", async () => {
  const trix = { label: "Trix", source: { ...source, kind: "biggenepred" as const } };
  vi.mocked(fetch).mockResolvedValueOnce(new Response("prote0000000000"))
    .mockResolvedValueOnce(new Response("protein T2,4\nt1 T1.2,1\ntp53 T1.2,1 T2,1\n", { status: 206 }));
  vi.mocked(bigGenePredIsoforms).mockResolvedValue(transcripts);
  expect(await resolve(["TP53"], trix)).toMatchObject([{ name: "TP53", locus: { start: 100, end: 400 } }]);
  expect(await resolve(["T1"], trix)).toMatchObject([{ name: "T1.2", locus: { start: 200, end: 400 } }]);
  await expect(resolve(["protein"], trix)).rejects.toThrow(/Could not find/);
  expect(bigGenePredIsoforms).toHaveBeenCalledTimes(3);
});

it("requests exact reference symbols and merges only overlapping same-strand records", async () => {
  const reference = { label: "Reference genes" };
  const rows = transcripts.map(g => ({ ...g.dbRecord, chrom: "1" }));
  vi.mocked(fetch).mockResolvedValueOnce(Response.json([...rows, { ...rows[0], name: "TP53A", txStart: 10 }]))
    .mockResolvedValueOnce(Response.json([...rows, { ...rows[0], strand: "+" }]));
  expect(await resolve(["tp53"], reference)).toMatchObject([
    { name: "TP53", strand: "-", locus: { chr: "chr1", start: 100, end: 400 } },
  ]);
  expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain("/demo/genes/queryName?q=tp53&isExact=true");
  await expect(resolve(["TP53"], reference)).rejects.toThrow(/multiple locations/);
  expect(searchNames).not.toHaveBeenCalled();
});

it("accepts 1-based positions and 0-based BED without a source and validates every row", async () => {
  expect(await resolve(["chr1:1,001-2,000", "chr1\t10\t30\tA:B"])).toMatchObject([
    { locus: { start: 1000, end: 2000 } }, { locus: { start: 10, end: 30 } },
  ]);
  await expect(resolve(["chr1:1-30", "chr1:100-2001"])).rejects.toThrow(/outside/);
  await expect(resolve(["chr1:0-30"])).rejects.toThrow(/coordinates/);
  await expect(resolve(["chr1:1,,0-30"])).rejects.toThrow(/coordinates/);
  await expect(resolve(["TP53"])).rejects.toThrow(/unavailable/);
  expect(fetch).not.toHaveBeenCalled();
  expect(searchNames).not.toHaveBeenCalled();
});

it("caps parallel requests and discards late results when canceled before the next batch", async () => {
  const ctrl = new AbortController();
  const pending = resolveRegionList(["TP53", "G2", "G3", "G4", "T1"], genome, file, ctrl.signal);
  expect(searchNames).toHaveBeenCalledTimes(4);
  ctrl.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(searchNames).toHaveBeenCalledTimes(4);
  expect(loadIsoforms).not.toHaveBeenCalled();
});
