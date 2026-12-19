import { afterEach, expect, it, vi } from "vitest";
import { DEFAULT_CATALOG_URL, loadAssembly } from "./assembly";

const id = "GCA_030020305.1";
const assembly = {
  id, chromosomes: [{ name: "JASCQS010000001.1", length: 652380084 }],
  defaultRegion: "JASCQS010000001.1:217460028-217470028",
};
const catalog = {
  schemaVersion: 2,
  hubs: [{
    id: "test",
    label: "Test",
    species: [{ name: "Human", assemblies: ["hg38"] }, { name: "Elephant", assemblies: [id] }],
  }],
};

afterEach(() => vi.unstubAllGlobals());

it("requests just the index and the selected, case-sensitive assembly", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(catalog))
    .mockResolvedValueOnce(Response.json(assembly));
  vi.stubGlobal("fetch", fetch);
  const config = await loadAssembly(id);
  expect(config.navContext.parse(assembly.defaultRegion)).toMatchObject({
    start: 217460027, end: 217470028,
  });
  expect(fetch.mock.calls.map(call => call[0])).toEqual([
    DEFAULT_CATALOG_URL, new URL(id + ".json", DEFAULT_CATALOG_URL).href,
  ]);
  expect(fetch.mock.calls[1][1]).toMatchObject({
    credentials: "omit", referrerPolicy: "no-referrer", redirect: "error",
  });
});

it("uses inline JSON without any network requests or shared mutable models", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const a = await loadAssembly(id, { customGenome: assembly });
  const b = await loadAssembly(id, { customGenome: assembly });
  expect(a.genome).not.toBe(b.genome);
  expect(a.defaultTracks[0].type).toBe("ruler");
  await expect(loadAssembly("hg38", { customGenome: assembly })).rejects.toThrow("identity");
  expect(fetch).not.toHaveBeenCalled();
});

it("normalizes legacy catalog starts to the first base without shifting the end", async () => {
  const genome = { ...assembly, defaultRegion: "JASCQS010000001.1:0-50" };
  vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(Response.json(catalog))
    .mockResolvedValueOnce(Response.json(genome)));
  const config = await loadAssembly(id);
  expect(config.defaultRegion).toBe("JASCQS010000001.1:1-50");
  expect(config.navContext.parse(config.defaultRegion)).toMatchObject({ start: 0, end: 50 });
});

it("supports a local catalog and ignores orphaned bands in historical assemblies", async () => {
  vi.stubGlobal("document", { baseURI: "http://localhost:5173/browser/" });
  const index = structuredClone(catalog);
  index.hubs[0].species.push({ name: "Rat", assemblies: ["rn4"] });
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(index))
    .mockResolvedValueOnce(Response.json({ ...assembly, id: "rn4", cytobands: { chrY: [] } }));
  vi.stubGlobal("fetch", fetch);
  const config = await loadAssembly("rn4", { catalogUrl: "./data/index.json" });
  expect(config.cytobands).toEqual({});
  expect(fetch.mock.calls.map(call => call[0])).toEqual([
    "http://localhost:5173/browser/data/index.json", "http://localhost:5173/browser/data/rn4.json",
  ]);
});

it("rejects unsafe or unlisted requests and mismatched responses", async () => {
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(catalog))
    .mockResolvedValueOnce(Response.json(catalog)).mockResolvedValueOnce(Response.json(assembly));
  vi.stubGlobal("fetch", fetch);
  await expect(loadAssembly("../other")).rejects.toThrow();
  for (const catalogUrl of ["http://data.example/index.json", "https://user@data.example/index.json",
    "https://data.example/index.json?secret", "https://data.example/hg38.json"]) {
    await expect(loadAssembly(id, { catalogUrl })).rejects.toThrow();
  }
  expect(fetch).not.toHaveBeenCalled();
  await expect(loadAssembly("HG38")).rejects.toThrow("absent");
  expect(fetch).toHaveBeenCalledTimes(1);
  await expect(loadAssembly("hg38")).rejects.toThrow("identity");
});

it("aborts pending work before fetching another file", async () => {
  const controller = new AbortController();
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(catalog));
  vi.stubGlobal("fetch", fetch);
  const loading = loadAssembly(id, { signal: controller.signal });
  controller.abort();
  await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  await expect(loadAssembly(id, { signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
  expect(fetch).toHaveBeenCalledTimes(1);
});

it("opens a directory assembly only through an opted-in catalog", async () => {
  const other = "GCF_002007445.2";
  const fetch = vi.fn().mockResolvedValueOnce(Response.json(catalog))
    .mockResolvedValueOnce(Response.json({ ...catalog, hubs: [{ ...catalog.hubs[0], ucscGenArk: true }] }))
    .mockResolvedValueOnce(new Response(other + "\tASM200744v3\tAiluropoda melanoleuca\tgiant panda\t9646\tmammals"))
    .mockResolvedValueOnce(new Response(`hub panda\nuseOneFile on\n\ngenome ${other}\nchromSizes ${other}.chrom.sizes.txt\ntwoBitPath ${other}.2bit\ndefaultPos NC_1.1:100-500`))
    .mockResolvedValueOnce(new Response("NC_1.1\t5000"));
  vi.stubGlobal("fetch", fetch);
  await expect(loadAssembly(other)).rejects.toThrow("absent");
  expect(fetch).toHaveBeenCalledTimes(1);
  const config = await loadAssembly(other);
  expect(config.genome.getName()).toBe(other);
  expect(config.defaultTracks.map(track => track.name)).toEqual(["Ruler"]);
  expect(fetch).toHaveBeenCalledTimes(5);
});
