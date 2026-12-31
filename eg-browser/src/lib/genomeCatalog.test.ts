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
  expect(getGenomeConfig("rn4")!.defaultRegion).toBe("chr1:1200-1400");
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
    new Response("x".repeat(8 * 1024 * 1024 + 1)), new Response("", { status: 404 }),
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

const elephantId = "GCA_030020305.1";
const elephant = {
  id: elephantId,
  name: "African savanna elephant",
  chromosomes: [{ name: "JASCQS010000001.1", length: 652380084 }],
  defaultRegion: "JASCQS010000001.1:217423001-217433000",
};
const species = {
  name: elephant.name,
  scientificName: "Loxodonta africana",
  assemblies: [elephantId],
};
const v2 = {
  schemaVersion: 2, defaultHubId: "default",
  hubs: [
    { id: "default", label: "Tree of Life", species: [species] },
    { id: "vgp", label: "Vertebrate Genomes", species: [species] },
  ],
};

it("shares one lazy definition across hubs and restores its accession for session readers", async () => {
  const fetch = mockCatalog(v2).mockResolvedValueOnce(Response.json(elephant));
  await loadGenomeCatalog(catalog);
  expect(siteCatalog!.labels).toEqual({ default: "Tree of Life", vgp: "Vertebrate Genomes" });
  expect(siteCatalog!.collections.vgp[0]).toMatchObject(species);
  expect(siteCatalog!.has(elephantId)).toBe(true);
  expect(getGenomeConfig(elephantId)).toBeNull();
  expect((await siteCatalog!.load("rn4"))!.genome).toBe(bundled.genome);
  for (const id of ["constructor", "__proto__", "../test", "not-listed"]) {
    expect(getGenomeConfig(id)).toBeNull();
    expect(await siteCatalog!.load(id)).toBeNull();
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  const [a, b] = await Promise.all([siteCatalog!.load(elephantId), siteCatalog!.load(elephantId)]);
  expect(a).toBe(b);
  expect(GenomeSerializer.serialize(a!).id).toBe(elephantId);
  expect(getGenomeConfig(elephantId)?.navContext.parse(elephant.defaultRegion))
    .toMatchObject({ start: 217423000, end: 217433000 });
  expect(fetch).toHaveBeenCalledTimes(2);
  expect(fetch.mock.calls[1][0]).toBe("https://data.example.org/pilot/GCA_030020305.1.json");
  await loadGenomeCatalog(null);
  expect(getGenomeConfig(elephantId)).toBeNull();
});

it("can retry a missing or mismatched assembly without replacing another genome", async () => {
  const fetch = mockCatalog(v2)
    .mockResolvedValueOnce(new Response("", { status: 404 }))
    .mockResolvedValueOnce(Response.json({ ...elephant, id: "rn4" }))
    .mockResolvedValueOnce(Response.json(elephant));
  await loadGenomeCatalog(catalog);
  expect(await siteCatalog!.load(elephantId)).toBeNull();
  expect(await siteCatalog!.load(elephantId)).toBeNull();
  expect(getGenomeConfig(elephantId)).toBeNull();
  expect(getGenomeConfig("rn4")!.genome).toBe(bundled.genome);
  expect((await siteCatalog!.load(elephantId))?.genome.getName()).toBe(elephantId);
  expect(fetch).toHaveBeenCalledTimes(4);
});

it("cannot register a delayed definition after changing catalogs", async () => {
  let finish!: (response: Response) => void;
  const delayed = new Promise<Response>(resolve => { finish = resolve; });
  mockCatalog(v2).mockReturnValueOnce(delayed);
  await loadGenomeCatalog(catalog);
  const request = siteCatalog!.load(elephantId);
  await loadGenomeCatalog(null);
  finish(Response.json(elephant));
  await request;
  expect(getGenomeConfig(elephantId)).toBeNull();
});

it("rejects ambiguous or unsafe hub metadata before resolving any filenames", async () => {
  const hub = v2.hubs[0];
  for (const invalid of [
    { ...v2, defaultHubId: "absent" },
    { ...v2, hubs: [{ ...hub, ucscGenArk: "https://other.example" }] },
    { ...v2, hubs: [hub, hub] },
    { ...v2, hubs: [{ ...hub, species: [species, species] }] },
    ...["../unsafe", "__proto__", "local:default", "CUSTOM_GENOMES"].map(id => ({
      ...v2, hubs: [{ ...hub, id }], defaultHubId: id,
    })),
    ...[{ logoUrl: "http://bad.example/logo" }, { scientificName: [] },
      { assemblies: ["index"] }, { assemblies: ["../private"] },
      { assemblies: ["https://other.example/assembly"] }].map(change => ({
        ...v2, hubs: [{ ...hub, species: [{ ...species, ...change }] }],
      })),
  ]) {
    const fetch = mockCatalog(invalid);
    await loadGenomeCatalog(catalog);
    expect(siteCatalog).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  }
});

const panda = "GCF_002007445.2";
const host = "https://hgdownload.soe.ucsc.edu/hubs/";
const base = host + "GCF/002/007/445/" + panda + "/";
const listing = panda + "\tASM200744v3\tAiluropoda melanoleuca\tgiant panda\t9646\tmammals";
const hubText = `hub Panda
useOneFile on

genome ${panda}
chromSizes ${panda}.chrom.sizes.txt
twoBitPath ${panda}.2bit
defaultPos NC_1.1:1-500

track ncbiRefSeq
type bigGenePred
bigDataUrl bbi/${panda}_ASM200744v3.ncbiRefSeq.bb

track ensGene
type bigGenePred
bigDataUrl bbi/${panda}_ASM200744v3.ensGene.bb`;
const enabled = { ...v2, hubs: [{ ...v2.hubs[0], ucscGenArk: true }] };

it("requires explicit directory opt-in and never replaces a site definition with a UCSC one", async () => {
  const disabled = mockCatalog(v2);
  await loadGenomeCatalog(catalog);
  expect(siteCatalog!.genArk).toBeUndefined();
  expect(await siteCatalog!.load(panda)).toBeNull();
  expect(disabled).toHaveBeenCalledTimes(1);

  const fetch = mockCatalog(enabled)
    .mockResolvedValueOnce(new Response("", { status: 404 }))
    .mockResolvedValueOnce(Response.json(elephant));
  await loadGenomeCatalog(catalog);
  expect(await siteCatalog!.load(elephantId)).toBeNull();
  expect((await siteCatalog!.load(elephantId))?.genome.getName()).toBe(elephantId);
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([catalog,
    new URL(elephantId + ".json", catalog).href, new URL(elephantId + ".json", catalog).href]);
});

it("restores a cold GenArk link through one shared directory and only its selected metadata", async () => {
  const fetch = mockCatalog(enabled)
    .mockResolvedValueOnce(new Response(listing))
    .mockResolvedValueOnce(new Response(hubText))
    .mockResolvedValueOnce(new Response("NC_1.1\t5000\n"));
  await loadGenomeCatalog(catalog);
  expect(siteCatalog!.has(panda)).toBe(true);
  expect(fetch).toHaveBeenCalledTimes(1);
  const [first, second, directory] = await Promise.all([
    siteCatalog!.load(panda), siteCatalog!.load(panda), siteCatalog!.genArk!.directory(),
  ]);
  expect(directory.get(panda)?.name).toBe("giant panda");
  expect(first).toBe(second);
  expect(first?.defaultTracks.map(track => track.name)).toEqual(["Ruler", "ncbiRefSeq"]);
  expect(first?.annotationTracks.Genes).toHaveLength(2);
  expect(getGenomeConfig(panda)?.navContext.parse("NC_1.1:1-500")).toMatchObject({ start: 0, end: 500 });
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    catalog, host + "UCSC_GI.assemblyHubList.txt", base + "hub.txt", base + panda + ".chrom.sizes.txt",
  ]);
  for (const [, options] of fetch.mock.calls) {
    expect(options).toMatchObject({ credentials: "omit", redirect: "error", referrerPolicy: "no-referrer" });
  }
  await loadGenomeCatalog(null);
  expect(getGenomeConfig(panda)).toBeNull();
});

it("retries directory failures and rejects unknown IDs and inconsistent metadata", async () => {
  const fetch = mockCatalog(enabled)
    .mockResolvedValueOnce(new Response("unavailable", { status: 503 }))
    .mockResolvedValueOnce(new Response(listing))
    .mockResolvedValueOnce(new Response(hubText.replace(panda, elephantId)))
    .mockResolvedValueOnce(new Response(hubText))
    .mockResolvedValueOnce(new Response("NC_1.1\t499"))
    .mockResolvedValueOnce(new Response(hubText))
    .mockResolvedValueOnce(new Response("NC_1.1\t5000"));
  await loadGenomeCatalog(catalog);
  for (const invalid of ["GCF_002007445", "../" + panda, panda + "/hub.txt"]) {
    expect(await siteCatalog!.load(invalid)).toBeNull();
  }
  expect(fetch).toHaveBeenCalledTimes(1);
  expect(await siteCatalog!.load(panda)).toBeNull();
  expect(await siteCatalog!.load("GCF_002007445.3")).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(3);
  expect(await siteCatalog!.load(panda)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(4);
  expect(await siteCatalog!.load(panda)).toBeNull();
  expect(getGenomeConfig(panda)).toBeNull();
  expect((await siteCatalog!.load(panda))?.genome.getName()).toBe(panda);
  expect(fetch).toHaveBeenCalledTimes(8);
});

const pair = { hap1: "GCA_018472595.2", hap2: "GCA_018471515.2", population: "CHS" };
const paired = (hprcRelease2: unknown, ucscGenArk = true) => ({
  ...v2, hubs: [{ ...v2.hubs[0], ucscGenArk, hprcRelease2 }],
});

it("keeps a pinned HPRC pair in order and reads only that haplotype's UCSC resources", async () => {
  const fetch = mockCatalog(paired({ HG00438: pair }))
    .mockResolvedValueOnce(new Response(hubText.split(panda).join(pair.hap2)))
    .mockResolvedValueOnce(new Response("NC_1.1\t5000"));
  await loadGenomeCatalog(catalog);
  expect(siteCatalog!.collections["remote:hprc"]).toMatchObject([
    { name: "HG00438", population: "CHS", assemblies: [pair.hap1, pair.hap2] },
  ]);
  expect(fetch).toHaveBeenCalledTimes(1);
  expect((await siteCatalog!.load(pair.hap2))?.genome.getName()).toBe(pair.hap2);
  const path = host + "GCA/018/471/515/" + pair.hap2 + "/";
  expect(fetch.mock.calls.map(([url]) => url)).toEqual([
    catalog, path + "hub.txt", path + pair.hap2 + ".chrom.sizes.txt",
  ]);
});

it.each([
  ["HG01978", "GCA_018472865.2", "GCA_018472845.2"],
  ["HG02257", "GCA_018466845.2", "GCA_018466835.2"],
  ["HG03516", "GCA_018469425.2", "GCA_018469415.2"],
])("uses the verified R2 order for %s with either index revision", async (sample, first, second) => {
  for (const [hap1, hap2] of [[second, first], [first, second]]) {
    const fetch = mockCatalog(paired({ [sample]: { hap1, hap2 } }));
    await loadGenomeCatalog(catalog);
    expect(siteCatalog!.hprc).toMatchObject([{ name: sample, assemblies: [first, second] }]);
    expect(siteCatalog!.collections["remote:hprc"]).toBe(siteCatalog!.hprc);
    expect(fetch).toHaveBeenCalledTimes(1);
  }
});

it("requires the sample and both exact accession versions before correcting an older index", async () => {
  for (const [sample, hap1, hap2] of [
    ["HG01978", "GCA_018472845.3", "GCA_018472865.2"],
    ["HG01978", "GCA_018472845.2", "GCA_018472865.3"],
    ["HG01979", "GCA_018472845.2", "GCA_018472865.2"],
  ]) {
    mockCatalog(paired({ [sample]: { hap1, hap2 } }));
    await loadGenomeCatalog(catalog);
    expect(siteCatalog!.hprc).toMatchObject([{ name: sample, assemblies: [hap1, hap2] }]);
  }
});

it("rejects duplicate, missing and unversioned haplotypes and respects disabled discovery", async () => {
  for (const input of [
    { HG00438: { hap1: pair.hap1 } }, { HG00438: { ...pair, hap2: pair.hap1 } },
    { HG00438: { ...pair, hap2: "GCA_018471515" } }, { HG00438: pair, HG00439: pair },
    { ["../HG00438"]: pair }, { HG00438: { ...pair, population: 7 } },
  ]) {
    const fetch = mockCatalog(paired(input));
    await loadGenomeCatalog(catalog);
    expect(siteCatalog).toBeUndefined();
    expect(fetch).toHaveBeenCalledTimes(1);
  }
  const fetch = mockCatalog(paired({ HG00438: pair }, false));
  await loadGenomeCatalog(catalog);
  expect(siteCatalog!.hprc).toBeUndefined();
  expect(await siteCatalog!.load(pair.hap1)).toBeNull();
  expect(fetch).toHaveBeenCalledTimes(1);
});
