import { readFileSync } from "node:fs";
import { BigWig } from "@gmod/bbi";
import { afterEach, expect, it, vi } from "vitest";
import { readCustomBigWig } from "./customBigWig";

// Exercise the same small synthetic BigWig available in the guide.
const path = new URL("../../../../../docs/static/downloads/pangenome/micb-hap1.bw", import.meta.url);
const bytes = new Uint8Array(readFileSync(path));
const file = new File([bytes], "sample.bw");
const url = "https://files.example.org/private/sample.bw?key=secret";
const contig = "CM089172.1", label = "HG00438#1", size = 170276388;
const donor = { id: "GCA_018472595.2", label, contig, start: 31454100, end: 31454900,
  position: contig + ":31454101-31454900" };
const clipped = [
  { start: donor.start, end: 31454300, value: 8.5 },
  { start: 31454300, end: 31454500, value: 0 },
  { start: 31454700, end: donor.end, value: -3.25 },
];
const signal = new AbortController().signal;

afterEach(() => vi.restoreAllMocks());

it("reads slices locally and preserves signed scores, zeros and gaps", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  const whole = vi.spyOn(file, "arrayBuffer");
  expect(await readCustomBigWig(file, donor, size, signal)).toEqual(clipped);
  const gap = { ...donor, start: 31454500, end: 31454700 };
  expect(await readCustomBigWig(file, gap, size, signal)).toEqual([]);
  expect(whole).not.toHaveBeenCalled();
  expect(fetch).not.toHaveBeenCalled();
});

it("uses anonymous HTTPS ranges even for the header and index", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockImplementation(async (_, init) => {
    const range = new Headers(init?.headers).get("range")!;
    const [lo, hi] = range.slice(6).split("-").map(Number);
    return new Response(bytes.slice(lo, hi + 1), { status: 206 });
  });
  expect(await readCustomBigWig(url, donor, size, signal)).toEqual(clipped);
  expect(fetch.mock.calls.length).toBeGreaterThan(1);
  for (const [input, init] of fetch.mock.calls) {
    expect(input).toBe(url);
    expect(init).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer", signal });
    expect(new Headers(init?.headers).get("range")).toMatch(/^bytes=\d+-\d+$/);
  }
});

it("rejects unsupported URLs and stale or invalid windows before reading", async () => {
  const fetch = vi.spyOn(globalThis, "fetch");
  for (const input of ["http://example.org/sample.bw", "https://a:b@example.org/file.bw", url + "#private"]) {
    await expect(readCustomBigWig(input, donor, size, signal)).rejects.toThrow(/HTTPS/);
  }
  for (const change of [{ contig: "chr6" }, { start: -1 }, { end: size + 1 }, { end: donor.start + 150001 }]) {
    await expect(readCustomBigWig(url, { ...donor, ...change }, size, signal)).rejects.toThrow();
  }
  await expect(readCustomBigWig(url, donor, size, AbortSignal.abort())).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).not.toHaveBeenCalled();
});

it("declines other haplotypes, length mismatches and invalid files", async () => {
  const calls = vi.spyOn(BigWig.prototype, "getFeatures");
  await expect(readCustomBigWig(file, { ...donor, label: "HG00438#2" }, size, signal)).rejects.toThrow(/Expected HG00438#2/);
  await expect(readCustomBigWig(file, donor, size - 1, signal)).rejects.toThrow(/bp long/);
  await expect(readCustomBigWig(new File(["plain text"], "file.bw"), donor, size, signal)).rejects.toThrow(/valid BigWig/);
  expect(calls).not.toHaveBeenCalled();
});

it("accepts a unique bare accession but rejects ambiguous contigs and overlapping data", async () => {
  const name = label + "#" + contig;
  const ref = { name: contig, id: 0, length: size };
  const bare = { fileType: "bigwig", refsByName: { [contig]: 0 }, refsByNumber: [ref] };
  vi.spyOn(BigWig.prototype, "getHeader");
  const header = vi.mocked(BigWig.prototype.getHeader, { partial: true }).mockResolvedValue(bare);
  const record = { chromId: 0, start: donor.start, end: donor.end, score: -130 };
  const calls = vi.spyOn(BigWig.prototype, "getFeatures").mockResolvedValue([record]);
  expect(await readCustomBigWig(file, donor, size, signal)).toEqual([{ start: donor.start, end: donor.end, value: -130 }]);
  expect(calls).toHaveBeenCalledWith(contig, donor.start, donor.end, { scale: 1000, signal });
  header.mockResolvedValueOnce({ ...bare, refsByName: { [contig]: 0, [name]: 1 },
    refsByNumber: [ref, { ...ref, id: 1, name }] });
  await expect(readCustomBigWig(file, donor, size, signal)).rejects.toThrow(/Ambiguous/);
  calls.mockResolvedValueOnce([record, record]);
  await expect(readCustomBigWig(file, donor, size, signal)).rejects.toThrow(/overlap/);
});

it("rejects whole-file responses and keeps URL credentials out of errors", async () => {
  const response = new Response(bytes);
  const cancel = vi.spyOn(response.body!, "cancel");
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(response);
  await expect(readCustomBigWig(url, donor, size, signal)).rejects.toThrow(/byte-range/);
  expect(cancel).toHaveBeenCalledOnce();
  fetch.mockRejectedValueOnce(new Error("Failed to open " + url));
  await expect(readCustomBigWig(url, donor, size, signal)).rejects.toThrow(/^Cannot read BigWig\. Check the URL, CORS and byte-range support\.$/);
});
