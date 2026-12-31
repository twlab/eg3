import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { BigWig } from "@gmod/bbi";
import { loadGenomeCatalog, siteCatalog } from "@/lib/genomeCatalog";
import NativeLocus from "./NativeLocus";
import NativeMethylation from "./NativeMethylation";
import { nativeMethylation } from "./nativeMethylationData";
import { nativeCandidate, nativeTrackLink, walkCandidate } from "./nativeLocusLink";
import type { Lane } from "./projection";
import type { SequenceRow } from "./sequence";

const pair = { hap1: "GCA_018472595.2", hap2: "GCA_018471515.2" };
const current = "https://example.org/browser/?genome=hg38&hub=example#session";
const lane: Lane = {
  label: "HG00438#1", color: 1, contig: "CM089172.1", range: { start: 31453894, end: 31457092 },
  blocks: [{ start: 1, end: 3200, reverse: false }], changes: [],
};

function hub(id: string, contig: string) {
  return `hub Donor
useOneFile on

genome ${id}
chromSizes ${id}.chrom.sizes.txt
twoBitPath ${id}.2bit
taxId 9606
defaultPos ${contig}:1-500

track hprcCatGenes
type bigGenePred
bigDataUrl contrib/hprc2annot/catGenes.bb`;
}

const fetch = vi.fn();
beforeEach(async () => {
  vi.stubGlobal("fetch", fetch.mockReset().mockResolvedValueOnce(Response.json({
    schemaVersion: 2, defaultHubId: "default",
    hubs: [{
      id: "default", label: "Tree", species: [{ name: "Human", assemblies: ["hg38"] }],
      ucscGenArk: true, hprcRelease2: { HG00438: pair },
    }],
  })));
  await loadGenomeCatalog("https://example.org/index.json");
  fetch.mockClear();
});
afterEach(async () => {
  await loadGenomeCatalog(null);
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it.each([
  { phase: 1, id: pair.hap1, contig: "CM089172.1", length: 170276388, start: 31453894, end: 31457092 },
  { phase: 2, id: pair.hap2, contig: "CM089191.1", length: 172218104, start: 31430539, end: 31433741 },
])("opens the exact HG00438#$phase interval after an explicit metadata check", async ({ phase, id, contig, length, start, end }) => {
  const donor = { ...lane, label: "HG00438#" + phase, range: { start, end }, contig };
  expect(renderToStaticMarkup(createElement(NativeLocus, { lane: donor }))).toContain("Check tracks");
  const candidate = nativeCandidate(donor, siteCatalog)!;
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(new Response(hub(id, contig))).mockResolvedValueOnce(new Response(contig + "\t" + length));
  expect(await nativeTrackLink(candidate, siteCatalog!, current)).toBe(
    `https://example.org/browser/?genome=${id}&position=${contig}%3A${start + 1}-${end}`,
  );
  expect(fetch.mock.calls.map(([url]) => url.split("/").pop())).toEqual(["hub.txt", id + ".chrom.sizes.txt"]);
});

it("keeps the HG02257#2 path intact and rejects its stale accession before fetching", async () => {
  const id = "GCA_018466835.2";
  const stale = "GCA_018466845.2";
  fetch.mockResolvedValueOnce(Response.json({
    schemaVersion: 2, defaultHubId: "default",
    hubs: [{
      id: "default", label: "Tree", species: [{ name: "Human", assemblies: ["hg38"] }],
      ucscGenArk: true, hprcRelease2: { HG02257: { hap1: id, hap2: stale } },
    }],
  }));
  await loadGenomeCatalog("https://example.org/old-index.json");
  fetch.mockClear();
  const input = { label: "HG02257#2", contig: "CM089258.1", start: 9749062, end: 9749146 };
  const candidate = walkCandidate(input, siteCatalog)!;
  expect(candidate).toEqual({ ...input, id, position: "CM089258.1:9749063-9749146" });
  const outdated = { ...candidate, id: stale };
  expect(await nativeTrackLink(outdated, siteCatalog!, current)).toBeUndefined();
  expect(await nativeMethylation(outdated, input.start, siteCatalog!, signal)).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(new Response(hub(id, input.contig)))
    .mockResolvedValueOnce(new Response(input.contig + "\t190800409"));
  expect(await nativeTrackLink(candidate, siteCatalog!, current)).toBe(
    `https://example.org/browser/?genome=${id}&position=CM089258.1%3A9749063-9749146`,
  );
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("nominates a single walk interval by phase without network reads", () => {
  const input = { label: "HG00438#2", contig: "CM089191.1", start: 0, end: 178 };
  expect(walkCandidate(input, siteCatalog)).toEqual({ ...input, id: pair.hap2, position: "CM089191.1:1-178" });
  expect(walkCandidate(input)).toBeUndefined();
  for (const change of [{ label: "HG00438#3" }, { label: "GRCh38#0" }, { contig: "CM089191" },
    { start: -1 }, { end: 0 }, { end: Infinity }]) {
    expect(walkCandidate({ ...input, ...change }, siteCatalog)).toBeUndefined();
  }
  expect(fetch).not.toHaveBeenCalled();
});

it("never checks invalid, partial, mixed, reference or unpaired paths", () => {
  expect(nativeCandidate(lane, undefined)).toBeUndefined();
  expect(nativeCandidate(lane, { ...siteCatalog!, isDirectoryId: () => false })).toBeUndefined();
  for (const change of [
    { label: "HG00001#1" }, { label: "HG00438#0" }, { color: 0 }, { partial: true },
    { contig: "CM089172" }, { contig: "chr6" }, { range: { start: -1, end: 4 } },
    { range: { start: 5, end: 5 } }, { range: { start: 0, end: 1.5 } }, { range: undefined },
    { blocks: [] }, { blocks: [...lane.blocks, { start: 3200, end: 3300, reverse: true }] },
  ]) expect(nativeCandidate({ ...lane, ...change }, siteCatalog)).toBeUndefined();
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects a different chromosome, version, missing tracks, wrong assembly or truncated sequence", async () => {
  const id = pair.hap1;
  fetch.mockResolvedValueOnce(new Response(hub(id, lane.contig!)))
    .mockResolvedValueOnce(new Response("CM089172.1\t31457092"));
  const catalog = siteCatalog!;
  for (const change of [
    { contig: "CM089191.1" }, { contig: "CM089172.2" }, { range: { start: 31453894, end: 31457093 } },
  ]) expect(await nativeTrackLink(nativeCandidate({ ...lane, ...change }, catalog)!, catalog, current)).toBeUndefined();
  const candidate = nativeCandidate(lane, catalog)!;
  const config = (await catalog.load(id))!;
  for (const load of [
    async () => null, async () => { throw new Error("Offline"); },
    async () => ({ ...config, defaultTracks: [] }),
  ]) expect(await nativeTrackLink(candidate, { ...catalog, load }, current)).toBeUndefined();
  expect(await nativeTrackLink({ ...candidate, id: pair.hap2 }, { ...catalog, load: async () => config }, current)).toBeUndefined();
  // A catalog implementation must never resolve two matching chromosomes by order.
  config.genome._chromosomes.push(config.genome._chromosomes[0]);
  expect(await nativeTrackLink(candidate, catalog, current)).toBeUndefined();
});

const c = 31455337;
const length = 170276388;
const name = lane.label + "#" + lane.contig;
const url = "https://hgdownload.soe.ucsc.edu/hubs/GCA/018/472/595/" + pair.hap1 + "/contrib/hprc2annot/methylation.bw";
const signal = new AbortController().signal;
const methylation = `

track hprcMethylation
type bigWig 0 100
bigDataUrl contrib/hprc2annot/methylation.bw`;

it("offers ONT only for adjacent native CG, using the lower offset on either strand without fetching", () => {
  function render(pair: string | undefined, runs: SequenceRow["runs"]) {
    const row = { lane, runs, extra: new Map() };
    return renderToStaticMarkup(createElement(NativeMethylation, { row, pair, left: 1 }));
  }
  const run = { start: 1, end: 3, first: c, sequence: "CG", reverse: false };
  expect(render("CG", [run])).toContain("Load ONT");
  expect(render("CG", [{ ...run, first: c + 1, reverse: true }])).toContain(name + ":" + (c + 1));
  expect(render("CA", [{ ...run, sequence: "CA" }])).toBe("No CpG");
  expect(render(undefined, [])).toBe("—");
  expect(render("CG", [{ ...run, kind: "replacement" }])).toBe("—");
  const a = { ...run, end: 2, sequence: "C" };
  const b = { ...run, start: 2, first: c + 2, sequence: "G" };
  expect(render("CG", [a, b])).toBe("—");
  expect(render("CG", [a, { ...b, first: c + 1, reverse: true }])).toBe("—");
  expect(fetch).not.toHaveBeenCalled();
});

function selectOnt(track = methylation) {
  fetch.mockResolvedValueOnce(new Response(hub(pair.hap1, lane.contig!) + track))
    .mockResolvedValueOnce(new Response(lane.contig + "\t" + length));
  return () => nativeMethylation(nativeCandidate(lane, siteCatalog)!, c, siteCatalog!, signal);
}

it("accepts one original ONT percentage at the exact sample, phase, accession and site", async () => {
  const read = selectOnt();
  const ref = { name, id: 5, length };
  const header = { fileType: "bigwig", refsByName: { [name]: 5 }, refsByNumber: { 5: ref } };
  vi.spyOn(BigWig.prototype, "getHeader");
  vi.mocked(BigWig.prototype.getHeader, { partial: true }).mockResolvedValue(header);
  const call = { chromId: 5, start: c, end: c + 1, score: 100 };
  const get = vi.spyOn(BigWig.prototype, "getFeatures").mockResolvedValue([call]);
  expect(await read()).toEqual({ c, value: 100, url });
  expect(get).toHaveBeenCalledWith(name, c, c + 1, expect.objectContaining({ scale: 1000 }));
  get.mockResolvedValueOnce([{ ...call, score: 0 }]);
  expect(await read()).toEqual({ c, value: 0, url });
  for (const calls of [[], [call, call], [{ ...call, summary: true }], [{ ...call, start: c - 1 }],
    [{ ...call, score: NaN }], [{ ...call, score: 101 }]]) {
    get.mockResolvedValueOnce(calls);
    expect(await read()).toEqual({ c, value: null, url });
  }
  get.mockClear();
  ref.length--;
  expect(await read()).toBeUndefined();
  ref.length++;
  ref.name = "HG00438#2#" + lane.contig;
  expect(await read()).toBeUndefined();
  expect(get).not.toHaveBeenCalled();
});

it("does not follow a substituted ONT URL", async () => {
  expect(await selectOnt(methylation.replace("contrib/", "https://example.org/contrib/"))()).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(2);
});

it("uses anonymous byte ranges and refuses a whole-file response", async () => {
  const read = selectOnt();
  fetch.mockResolvedValueOnce(new Response("No range support"));
  await expect(read()).rejects.toThrow("Expected a native track byte range");
  expect(fetch).toHaveBeenLastCalledWith(url, expect.objectContaining({
    credentials: "omit", redirect: "error", referrerPolicy: "no-referrer",
    headers: expect.objectContaining({ range: expect.stringMatching(/^bytes=0-/) }),
  }));
});
