import { afterEach, beforeEach, expect, it, vi } from "vitest";
import Chromosome from "../models/Chromosome";
import Genome from "../models/Genome";
import { bigGenePredIsoforms } from "./bigGenePredIsoforms";
import { searchNames } from "./indexClient";
import { loadIsoforms } from "./isoforms";
import { NameIndex } from "./names";
import { refBedGene } from "./refBed";
import { parseRegionLocus, regionListLines, resolveRegionList } from "./regionLookup";
import type { SearchTab } from "./sources";

vi.mock("./indexClient", () => ({ searchNames: vi.fn() }));
vi.mock("./isoforms", () => ({ loadIsoforms: vi.fn() }));
vi.mock("./bigGenePredIsoforms", () => ({ bigGenePredIsoforms: vi.fn() }));

const genome = new Genome("demo", [new Chromosome("chr1", 2000)]);
const source = { label: "Genes", url: "https://example.org/genes.gz", namesUrl: "names", indexUrl: "index" };
const file = { label: source.label, source };
const names = new NameIndex([
  "TP53\t1\t100\t400\t-\tG1.1\tT1.2,T2,NM_1.1",
  "beta protein\t1\t500\t550\t+\tgene:ABC.1\tTX1",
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

it("uses identical one-based ranges and BED boundaries for manual and bulk coordinates", async () => {
  const assembly = new Genome("custom", [new Chromosome("scaffold-A.1", 2000)]);
  const rows = [
    "scaffold-A.1:1,001-2,000",
    "scaffold-A.1 0 1",
    "scaffold-A.1\t1\t22\tSample A-3:1",
    "scaffold-A.1 22 100 Sample2 0",
    "scaffold-A.1\t100\t200\t.\t.\t.",
    "scaffold-A.1\t200\t300\tGene-C\t0\t-\t201\t299",
  ];
  const bulk = await resolveRegionList(rows, assembly, file, new AbortController().signal);
  expect(bulk).toEqual(rows.map(row => parseRegionLocus(row, assembly)));
  expect(bulk).toMatchObject([
    { name: "scaffold-A.1 1001 2000", strand: "+", locus: { chr: "scaffold-A.1", start: 1000, end: 2000 } },
    { name: "scaffold-A.1 1 1", strand: "+", locus: { start: 0, end: 1 } },
    { name: "Sample A-3:1", strand: "+", locus: { start: 1, end: 22 } },
    { name: "Sample2", strand: "+", locus: { start: 22, end: 100 } },
    { name: "scaffold-A.1 101 200", strand: "+", locus: { start: 100, end: 200 } },
    { name: "Gene-C", strand: "-", locus: { start: 200, end: 300 } },
  ]);
  expect(searchNames).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("ignores headers without trimming empty BED fields or turning them into gene names", () => {
  const lines = regionListLines([
    " # sample", "track name=demo", "browser position chr1:1-9", "", " \t ",
    "chrom\tchromStart\tchromEnd\tname", "chromosome start end", " TP53 ", "\tTP53", "TP53\t",
    "chr1\t\t20\t30", "chr1\t0\t20\t\t0\t-",
  ].join("\r\n"));
  expect(lines).toEqual(["TP53", "\tTP53", "TP53\t", "chr1\t\t20\t30", "chr1\t0\t20\t\t0\t-"]);
  expect(parseRegionLocus(lines[4], genome)).toMatchObject({ name: "chr1 1 20", strand: "-" });
});

it("rejects malformed rows anywhere in a list before sending any reference gene requests", async () => {
  for (const row of [
    "chr1:0-150", "chr1:300-200", "chr1:1-2001", "chr1:1,00-300", "chr1:200-", "chr1:1-100junk",
    "chr2:1-100", "chr1 100", "chr1 200 200", "chr1,100,200,private", "chr1 0 100\nchr1 1 200",
    "chr1\t\t20\t30", "chr1\tbad\t100\tprivate", "\t\t\tprivate", "TP53\t", "chr1\t0\t20\tA\t0\t?",
  ]) {
    expect(() => parseRegionLocus(row, genome)).toThrow(RangeError);
    await expect(resolve(["TP53", "G2", "G3", "G4", row], { label: "Reference genes" })).rejects.toThrow(RangeError);
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(searchNames).not.toHaveBeenCalled();
});

it("keeps indexed IDs and symbols distinct from BED rows and rejects duplicate labels", async () => {
  for (const query of ["beta protein", "gene:ABC.1"]) {
    expect(await resolve([query], file)).toMatchObject([{ name: "beta protein", strand: "+" }]);
  }
  expect(() => parseRegionLocus("MIR-10-11", genome)).toThrow(/coordinates/);
  await expect(resolve(["chr1\t0\t100\tRepeated", "chr1\t100\t200\tRepeated"], file)).rejects.toThrow(/more than once/);
  await expect(resolve(["chr1:101-200", "chr1 100 200"], file)).rejects.toThrow(/more than once/);
  expect(fetch).not.toHaveBeenCalled();
});
