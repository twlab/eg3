import { afterEach, expect, it, vi } from "vitest";
import {
  allDefaultGenomeCollections,
  getGenomeConfig,
  getSpeciesInfo,
} from "wuepgg3-track/src/models/genomes/allGenomes";
import GenomeSerializer from "wuepgg3-track/src/genome-hub/GenomeSerializer";
import { preferredGeneIndex } from "wuepgg3-track/src/geneSearch/sources";
import { loadGenomeCatalog, siteCatalog } from "./genomeCatalog";

const catalog = "https://data.example.org/pilot/index.json";
const names = "https://data.example.org/pilot/rn4.names.tsv.gz";
const bundled = getGenomeConfig("rn4")!;
const index = { schemaVersion: 1, collections: allDefaultGenomeCollections };
function definition() {
  const original = GenomeSerializer.serialize(bundled);
  return {
    ...original,
    // Export normalizes older string lengths to JSON numbers.
    chromosomes: original.chromosomes.map(c => ({ ...c, length: Number(c.length) })),
    defaultTracks: [{ name: "Site ruler", type: "ruler" }],
    defaultRegion: "chr1:1200-1400",
    publicHubList: [],
    publicHubData: {},
    annotationTracks: {
      Genes: [{ ...bundled.annotationTracks.Genes[0], options: { searchIndex: names } }],
    },
  };
}

function mockCatalog(data: unknown = index) {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(data));
  vi.stubGlobal("fetch", fetch);
  vi.spyOn(console, "warn").mockImplementation(() => {});
  return fetch;
}

afterEach(async () => {
  await loadGenomeCatalog(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("does no catalog I/O by default", async () => {
  const fetch = mockCatalog();
  await loadGenomeCatalog(null);
  expect(fetch).not.toHaveBeenCalled();
  expect(siteCatalog).toBeUndefined();
});

it("loads only the selected built-in, sharing the request across views and revalidating on reload", async () => {
  const picker = structuredClone(index);
  picker.collections.Tree_of_Life[0].name = "Site human";
  const fetch = mockCatalog(picker).mockResolvedValueOnce(Response.json(definition()));
  await loadGenomeCatalog(catalog);
  expect(getSpeciesInfo("hg38", siteCatalog!.collections).name).toBe("Site human");
  expect(getSpeciesInfo("hg38").name).toBe("Human");
  for (const id of ["../custom", "unknown", "constructor", "__proto__"]) {
    expect(await siteCatalog!.load(id)).toBeNull();
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  const [a, b] = await Promise.all([siteCatalog!.load("rn4"), siteCatalog!.load("rn4")]);
  expect(a).toBe(b);
  expect(a!.defaultRegion).toBe("chr1:1200-1400");
  expect(a!.defaultTracks[0].name).toBe("Site ruler");
  expect(preferredGeneIndex(a!.annotationTracks, "rn4")).toBe(names);
  expect(preferredGeneIndex(bundled.annotationTracks, "rn4")).toBeUndefined();
  expect(await siteCatalog!.load("rn4")).toBe(a);
  expect(fetch).toHaveBeenCalledTimes(2);
  for (const [i, url] of [catalog, "https://data.example.org/pilot/rn4.json"].entries()) {
    expect(fetch).toHaveBeenNthCalledWith(i + 1, url, expect.objectContaining({
      cache: "no-cache", credentials: "omit", redirect: "error",
      referrerPolicy: "no-referrer", signal: expect.any(AbortSignal),
    }));
  }
  fetch.mockResolvedValueOnce(Response.json(index)).mockResolvedValueOnce(
    Response.json({ ...definition(), annotationTracks: bundled.annotationTracks }),
  );
  await loadGenomeCatalog(catalog);
  const changed = await siteCatalog!.load("rn4");
  expect(preferredGeneIndex(changed!.annotationTracks, "rn4")).toBeUndefined();
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("keeps the complete bundled picker on invalid, missing or oversized catalogs", async () => {
  const duplicated = structuredClone(index);
  duplicated.collections.Tree_of_Life[0].assemblies.push("hg38");
  for (const result of [
    Response.json({ ...index, schemaVersion: 2 }), Response.json(duplicated),
    Response.json({ ...index, collections: {} }), new Response("<html>"),
    new Response("x".repeat(256 * 1024 + 1)), new Response("", { status: 404 }),
  ]) {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(result));
    vi.spyOn(console, "warn").mockImplementation(() => {});
    await loadGenomeCatalog(catalog);
    expect(siteCatalog).toBeUndefined();
  }
});

it("falls back per assembly on an error or incompatible file, without retrying for every component", async () => {
  const data = definition();
  for (const bad of [
    { id: "hg38" }, { name: "hg38" }, { chromosomes: data.chromosomes.slice().reverse() },
    { chromosomes: data.chromosomes.map(c => ({ ...c, length: c.length + 1 })) },
    { defaultRegion: "chr1:10-9999999999" }, { defaultTracks: [null] },
    { publicHubList: [{}] }, { cytobands: [] }, { twoBitURL: "file:///private" },
    { annotationTracks: { Genes: [{ ...data.annotationTracks.Genes[0], options: { searchIndex: "bad" } }] } },
    { annotationTracks: { Genes: [{ ...data.annotationTracks.Genes[0], constructor: "bad" }] } },
    null,
  ]) {
    const fetch = mockCatalog();
    if (bad) fetch.mockResolvedValueOnce(Response.json({ ...data, ...bad }));
    else fetch.mockRejectedValueOnce(new DOMException("timeout", "TimeoutError"));
    await loadGenomeCatalog(catalog);
    const result = await siteCatalog!.load("rn4");
    expect(result!.genome).toBe(bundled.genome);
    expect(await siteCatalog!.load("rn4")).toBe(result);
    expect(fetch).toHaveBeenCalledTimes(2);
  }
});
