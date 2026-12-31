import { readFileSync } from "node:fs";
import { BigBed } from "@gmod/bbi";
import { afterEach, expect, it, vi } from "vitest";
import { readCustomIntervals } from "./customIntervals";

const contig = "CM089172.1", label = "HG00438#1", size = 170276388;
const donor = { id: "GCA_018472595.2", label, contig, start: 31454100, end: 31455400,
  position: contig + ":31454101-31455400" };
const full = label + "#" + contig;
const signal = new AbortController().signal;
const url = "https://files.example.org/private/data?key=secret";
const example = (ext: string) => new Uint8Array(readFileSync(
  new URL("../../../../../docs/static/downloads/pangenome/micb-hap1." + ext, import.meta.url)));
const bed = new File([example("bed")], "demo.bed");
const bb = example("bb");
const bigBed = new File([bb], "demo.bb");
const readText = (text: string) => readCustomIntervals("bed", new File([text], "x.bed"), donor, size, signal);
const expected = [
  { start: 31454095, end: 31454415, name: "Enhancer", score: 850, strand: "+" },
  { start: 31454670, end: 31454940, name: "CTCF", score: 700, strand: "-" },
  { start: 31455140, end: 31455450, name: "Promoter", score: 960, strand: "+" },
  { start: 31455330, end: 31455590, name: "Antisense", score: 460, strand: "-" },
];

afterEach(() => vi.restoreAllMocks());

it("reads overlapping features from both examples with original endpoints, including flanks", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const whole = vi.spyOn(bigBed, "arrayBuffer");
  for (const [format, input] of [["bed", bed], ["bigbed", bigBed]] as const) {
    expect(await readCustomIntervals(format, input, donor, size, signal)).toEqual(expected);
    const gap = { ...donor, start: 31454415, end: 31454670 };
    expect(await readCustomIntervals(format, input, gap, size, signal)).toEqual([]);
    await expect(readCustomIntervals(format, input, { ...donor, label: "HG00438#2" }, size, signal))
      .rejects.toThrow(/Expected HG00438#2/);
  }
  expect(whole).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("allows bare accessions, BED3 and optional metadata, retaining duplicates in order", async () => {
  const data = [
    "# header", "track name=peaks", "browser position chr1:5-9", "", "chr6\t0\t10",
    contig + "\t31454200\t31454300\tPeak A\t0\t.\tignored",
    contig + "\t31454100\t31454200",
    contig + "\t31454100\t31454200\t.\t.\t.",
  ];
  const unnamed = { start: 31454100, end: 31454200, name: "" };
  expect(await readText(data.join("\r\n"))).toEqual([unnamed, unnamed,
    { start: 31454200, end: 31454300, name: "Peak A", score: 0 }]);
});

it("rejects ambiguous contigs, reference coordinates, invalid metadata and out-of-bounds BED", async () => {
  const row = contig + "\t31454100\t31454101";
  await expect(readText(row + "\n" + label + "#" + row)).rejects.toThrow(/Ambiguous/);
  await expect(readText("chr6\t0\t10")).rejects.toThrow(/Expected HG00438/);
  for (const text of ["<html>", "chr6 0 10", contig + "\t-1\t31454101", contig + "\t5\t5",
    contig + "\t30\t170276389", row + "\tn\tNaN", row + "\t.\t0\t?"]) {
    await expect(readText(text)).rejects.toThrow();
  }
  await expect(readText((row + "\n").repeat(10001))).rejects.toThrow(/10,000/);
});

it("bounds BED bytes for local files, chunked responses and Content-Length", async () => {
  const large = new Uint8Array(5 * 1024 * 1024);
  await expect(readCustomIntervals("bed", new File([large, "x"], "x.bed"), donor, size, signal)).rejects.toThrow(/5 MiB/);
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(new ReadableStream({
    start(controller) { controller.enqueue(large); controller.enqueue(new Uint8Array(1)); },
  })));
  await expect(readCustomIntervals("bed", url, donor, size, signal)).rejects.toThrow(/5 MiB/);
  fetch.mockResolvedValueOnce(new Response("x", { headers: { "Content-Length": "6000000" } }));
  await expect(readCustomIntervals("bed", url, donor, size, signal)).rejects.toThrow(/5 MiB/);
});

it("uses anonymous HTTPS, full GET for plain text and byte ranges for BigBed", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response(bed));
  expect(await readCustomIntervals("bed", url, donor, size, signal)).toEqual(expected);
  expect(new Headers(fetch.mock.calls[0][1]?.headers).has("range")).toBe(false);
  fetch.mockImplementation(async (_, init) => {
    const range = new Headers(init?.headers).get("range")!;
    const [lo, hi] = range.slice(6).split("-").map(Number);
    return new Response(bb.slice(lo, hi + 1), { status: 206 });
  });
  expect(await readCustomIntervals("bigbed", url, donor, size, signal)).toEqual(expected);
  expect(fetch.mock.calls.length).toBeGreaterThan(2);
  for (const [input, init] of fetch.mock.calls) {
    expect(input).toBe(url);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal });
  }
});

it("prevents wrong-file reads and redacts private URLs on failure", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  for (const format of ["bed", "bigbed"] as const) {
    await expect(readCustomIntervals(format, "http://example.org/", donor, size, signal)).rejects.toThrow(/HTTPS/);
    await expect(readCustomIntervals(format, url, donor, size, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
  }
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockRejectedValueOnce(new Error("Cannot fetch " + url)).mockResolvedValueOnce(new Response(bb));
  await expect(readCustomIntervals("bed", url, donor, size, signal)).rejects.toThrow(/^Cannot read BED\. Check the HTTPS URL, CORS and UTF-8 format\.$/);
  await expect(readCustomIntervals("bigbed", url, donor, size, signal)).rejects.toThrow(/byte-range/);
  await expect(readCustomIntervals("bigbed", new File([example("bw")], "private.bb"), donor, size, signal)).rejects.toThrow(/Choose a BigBed/);
  await expect(readCustomIntervals("bigbed", bigBed, donor, size - 1, signal)).rejects.toThrow(/bp long/);
});

it("ignores adjacent BigBed contigs and leaves BED3+ custom fields uninterpreted", async () => {
  const ref = { name: full, id: 1, length: size };
  vi.spyOn(BigBed.prototype, "getHeader");
  vi.mocked(BigBed.prototype.getHeader, { partial: true }).mockResolvedValue({
    fileType: "bigbed", fieldCount: 7, definedFieldCount: 3, refsByName: { [full]: 1 }, refsByNumber: { 1: ref },
  });
  const record = { start: donor.start, end: donor.end, rest: "tissue\tcell type\t.\t1" };
  vi.spyOn(BigBed.prototype, "getFeatures").mockResolvedValue([{ ...record, chromId: 0 }, { ...record, chromId: 1 }]);
  expect(await readCustomIntervals("bigbed", bigBed, donor, size, signal))
    .toEqual([{ start: donor.start, end: donor.end, name: "" }]);
});
