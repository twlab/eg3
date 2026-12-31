import { BigWig } from "@gmod/bbi";
import { afterEach, expect, it, vi } from "vitest";
import type { SiteCatalog } from "@/lib/genomeCatalog";
import * as portal from "@/lib/hprcTracks";
import { loadPortalSignal, type SignalKind } from "./portalSignals";

const sample = "HG00438", id = "GCA_018472595.2", label = sample + "#1", contig = "CM089172.1";
const candidate = { id, label, contig, start: 100, end: 200, position: contig + ":101-200" };
const name = label + "#" + contig;
const signal = new AbortController().signal;
const header = "sample_id\tdata_type\tsize_bytes\tdata_attributes\tbrowser_attributes";
const base = "https://hprc-epigenome.s3.us-east-2.amazonaws.com/samples/" + sample + "/";
const fiber = "fiberseq.ONT.all.percent.accessible.bw";
const minus = "expression.minus.hap1.specific.bw";
const record = { chromId: 5, start: 110, end: 120, score: 0 };

function row(file: string, phase = 1) {
  const coordinate = sample + "_" + phase;
  const assay = file.startsWith("fiberseq.") ? "chromatin_accessibility" : "expression";
  return [sample, assay, 200, "{}", JSON.stringify({
    coordinate, type: "bigwig", url: base + file, metadata: { genome: coordinate },
  })].join("\t");
}

function setup() {
  const list = vi.spyOn(portal, "loadHprcManifest").mockResolvedValue([header,
    row(fiber), row(fiber, 2), row(fiber.replace("ONT", "PacBio")),
    row(minus), row(minus.replace("minus", "plus")),
  ].join("\n"));
  const load = vi.fn(async () => ({
    genome: { getName: () => id, _chromosomes: [{ getName: () => contig, getLength: () => 1000 }] },
  }));
  const catalog = { load, isDirectoryId: () => true,
    hprc: [{ name: sample, assemblies: [id, "GCA_018471515.2"] }] } as unknown as SiteCatalog;
  const read = (kind: SignalKind) => loadPortalSignal(candidate, catalog, kind, signal);
  const ref = { name, id: 5, length: 1000 };
  const meta = { fileType: "bigwig", refsByName: { [name]: 5 }, refsByNumber: { 5: ref } };
  vi.spyOn(BigWig.prototype, "getHeader");
  vi.mocked(BigWig.prototype.getHeader, { partial: true }).mockResolvedValue(meta);
  const calls = vi.spyOn(BigWig.prototype, "getFeatures").mockResolvedValue([]);
  return { catalog, list, load, read, ref, calls, meta };
}

afterEach(() => vi.restoreAllMocks());

it("shares the portal manifest on demand and retries a failed request", async () => {
  const fetch = vi.spyOn(globalThis, "fetch").mockResolvedValueOnce(new Response("invalid"))
    .mockResolvedValueOnce(new Response(header));
  await expect(portal.loadHprcManifest()).rejects.toThrow(/format/);
  const next = portal.loadHprcManifest();
  expect(portal.loadHprcManifest()).toBe(next);
  expect(await next).toBe(header);
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("matches only a unique portal assay, sample, phase, file, type and coordinate without needing an alignment", () => {
  const one = row(minus);
  const lookup = (...rows: string[]) => portal.hprcSignalUrl([header, ...rows].join("\r\n"), label, "minus");
  expect(lookup(one)).toBe(base + minus);
  for (const other of [one.replace("specific", "combined"), one.replace("hap1.specific", "hg38"),
    one.replace("hap1", "hap2"), row(minus, 2), one.replace(sample + "_1", sample + "_2"),
    one.replace("genome", "missing"), one.replace("bigwig", "bigbed"), one.replace("expression", "methylation"),
    one.replace("amazonaws.com", "amazonaws.com.example.org"), one.replace(".bw", ".bw?key=abc"),
    one.replace(base, base.replace(sample, "HG00097")), one.replace(sample, "HG00097")]) {
    expect(lookup(other)).toBeUndefined();
  }
  expect(lookup(one, one)).toBeUndefined();
});

it("clips original Fiber-seq intervals, keeps measured zeros, and skips neighboring blocks", async () => {
  const { read, calls } = setup();
  calls.mockResolvedValueOnce([{ chromId: 5, start: 140, end: 250, score: 100 },
    { chromId: 5, start: 90, end: 100, score: 10 }, { chromId: 5, start: 70, end: 110, score: 0 },
    { ...record, chromId: 3 }, { chromId: 5, start: 200, end: 210, score: 2 }]);
  expect(await read("ont")).toEqual({ status: "ok", url: base + fiber, records: [
    { start: 100, end: 110, value: 0 }, { start: 140, end: 200, value: 100 },
  ] });
  expect(calls).toHaveBeenCalledWith(name, 100, 200, { scale: 1000, signal });
  expect(await read("pacbio")).toEqual({ status: "ok", url: base + fiber.replace("ONT", "PacBio"), records: [] });
});

it("retains both signed Kinnex strands without percent scaling", async () => {
  const { read, calls } = setup();
  for (const [kind, value] of [["plus", 109.5], ["minus", -2.39]] as const) {
    calls.mockResolvedValueOnce([{ ...record, score: value }]);
    expect(await read(kind)).toEqual({ status: "ok", url: base + minus.replace("minus", kind),
      records: [{ start: 110, end: 120, value }] });
  }
});

it("declines unavailable or incompatible data before reading any intervals", async () => {
  const { catalog, list, load, calls, ref, read, meta } = setup();
  for (const change of [{ label: sample + "#2" }, { start: -1 }, { end: 150101 }]) {
    expect((await loadPortalSignal({ ...candidate, ...change }, catalog, "ont", signal)).status).toBe("unavailable");
  }
  expect(list).not.toHaveBeenCalled();
  list.mockResolvedValueOnce(header);
  expect((await read("ont")).status).toBe("unavailable");
  expect(load).not.toHaveBeenCalled();
  ref.length++;
  expect((await read("ont")).status).toBe("unavailable");
  ref.length--;
  ref.name = sample + "#2#" + contig;
  expect((await read("ont")).status).toBe("unavailable");
  ref.name = name;
  meta.fileType = "bigbed";
  expect((await read("ont")).status).toBe("unavailable");
  expect(calls).not.toHaveBeenCalled();
});

it("fails a malformed, overlapping or unreadable profile instead of returning a partial signal", async () => {
  const { read, calls, list } = setup();
  for (const invalid of [[record, record], [record, { ...record, start: 118, end: 135 }],
    [{ ...record, score: -1 }], [{ ...record, score: 101 }], [{ ...record, score: NaN }],
    [{ ...record, summary: true }], [{ ...record, start: -1 }], [{ ...record, end: 110 }],
    [{ ...record, end: 111.4 }], [{ ...record, end: 1001 }]]) {
    calls.mockResolvedValueOnce(invalid);
    expect(await read("ont")).toEqual({ status: "error", url: base + fiber, records: [] });
  }
  calls.mockRejectedValueOnce(new Error("Offline"));
  expect((await read("minus")).status).toBe("error");
  list.mockRejectedValueOnce(new Error("Offline"));
  expect((await read("plus")).status).toBe("error");
});

it("does not start stale reads after a pan or change of assay", async () => {
  const { catalog, calls, load } = setup();
  const controller = new AbortController();
  const pending = loadPortalSignal(candidate, catalog, "ont", controller.signal);
  controller.abort();
  await expect(pending).rejects.toMatchObject({ name: "AbortError" });
  expect(load).not.toHaveBeenCalled();
  expect(calls).not.toHaveBeenCalled();
});
