import { expect, it, vi } from "vitest";
import { loadGenomeCatalog } from "./genomeCatalog";
import { legacyView, loadLegacyView } from "./legacyView";

// Use the real coordinate and region set implementations without mounting
// the renderer or loading the remote track libraries in Node.
vi.mock("wuepgg3-track", async () => ({
  generateUUID: () => crypto.randomUUID(),
  DisplayedRegionModel: (await import("wuepgg3-track/src/models/DisplayedRegionModel")).default,
  RegionSet: (await import("wuepgg3-track/src/models/RegionSet")).default,
  getGenomeConfig: (await import("wuepgg3-track/src/models/genomes/allGenomes")).getGenomeConfig,
}));

const tracks = [
  { type: "ruler", name: "Ruler" },
  { type: "bigwig", name: "Signal", genome: "mm10", url: "https://data.example/s.bw" },
];
const state = { genomeName: "hg38", viewInterval: { start: 120, end: 720 }, tracks };
const regionSets = [1000, 5000].map(start => ({
  genomeName: "hg38", name: "Set " + start,
  flankingStrategy: { type: 0, upstream: 0, downstream: 0 },
  features: [{ name: "feature", strand: "+", locus: { chr: "chr1", start, end: start + 1000 } }],
}));

it("restores the original 2022 interval and keeps inactive region sets inactive", () => {
  const view = legacyView({ label: "Saved view", state: { ...state, regionSets, regionSetViewIndex: -1 } });
  expect(view).toMatchObject({
    title: "Saved view", genomeId: "hg38", viewRegion: "chr1:121-720",
    regionSets, selectedRegionSet: null, tracks,
  });
  expect(legacyView({ state: { ...state, regionSets } }).selectedRegionSet).toBeNull();
  expect(legacyView({ state: { ...state, viewInterval: { start: 0, end: 5 } } }).viewRegion).toBe("chr1:1-5");
});

it("preserves cross-chromosome boundaries without a single-chromosome adjustment", () => {
  const endOfChr1 = 248956422;
  const viewInterval = { start: endOfChr1 - 11, end: endOfChr1 + 52 };
  const view = legacyView({ state: { ...state, viewInterval } });
  expect(view.viewRegion).toBe("chr1:248956411-chr2:52");
});

it("interprets intervals in the selected region set, including index zero", () => {
  for (const [index, selected] of regionSets.entries()) {
    const view = legacyView({ state: { ...state, regionSets, regionSetViewIndex: index } });
    expect(view.selectedRegionSet).toMatchObject(selected);
    expect(view.selectedRegionSet?.id).toBeTruthy();
    expect(view.selectedRegionSet?.id).toBe(view.regionSets[index].id);
    expect(view.viewRegion).toBe(index ? "feature:5121-5720" : "feature:1121-1720");
  }
});

it("understands EG3 coordinates and region set objects without storing an embedded genome", () => {
  const selected = { ...regionSets[0], genomeName: "", genome: { _name: "hg38" }, id: "selected" };
  const view = legacyView({ state: {
    genomeId: "hg38", tracks, regionSets: [selected], regionSetView: selected, viewRegion: "feature:1051-1111",
  } });
  expect(view.selectedRegionSet).toMatchObject({ ...regionSets[0], id: "selected" });
  expect(view.selectedRegionSet).not.toHaveProperty("genome");
  expect(view.viewRegion).toBe("feature:1051-1111");
  expect(legacyView({ state: { ...state, viewRegion: { _startBase: 40, _endBase: 60 } } }).viewRegion)
    .toBe("chr1:41-60");
  expect(legacyView({ state: { genomeName: "hg38", displayRegion: "chr1:7-42" } }).viewRegion)
    .toBe("chr1:7-42");
});

it("leaves custom assembly verification to the local genome check", () => {
  const data = {
    genomeId: "test-assembly", customGenome: true, chromosomes: [{ name: "unit-7", length: 500 }],
    viewRegion: "unit-7:11-100", tracks,
  };
  expect(legacyView({ state: data })).toMatchObject(data);
});

it("keeps only portable data and drops private fields at every depth without changing the source", () => {
  const entry = {
    label: "Example", state: {
      ...state, id: "private", bundleId: "private", owner: "private", customTracksPool: ["private"],
      tracks: [{
        type: "matplot", id: "private", details: { editToken: "private" },
        tracks: [{
          ...tracks[1], id: "private",
          metadata: JSON.parse('{"study":"lab","__proto__":{"owner":"private"},"constructor":"private"}'),
          options: { color: "blue", headers: { authorization: "private" }, password: "private",
            signed: "https://data.example/a?access_token=private", basic: "https://name:private@data.example",
            link: "#shared=" + "1".repeat(32) + "." + "A".repeat(43), bundleId: "private" },
        }],
      }],
    },
  };
  const view = legacyView(entry);
  expect(view.tracks).toMatchObject([{ tracks: [{ ...tracks[1], options: { color: "blue" }, metadata: { study: "lab" } }] }]);
  expect(JSON.stringify(view)).not.toMatch(/private|__proto__|constructor|#shared=/);
  expect(view).not.toHaveProperty("id");
  expect(view.bundleId).toBeNull();
  expect(entry.state.bundleId).toBe("private");
});

it("rejects invalid entries instead of inventing tracks or intervals", () => {
  for (const value of [
    null, {}, { state: {} }, { state: { id: "private" } }, { state: { ...state, tracks: {} } },
    { state: { ...state, tracks: [{ name: "test", fileObj: {} }] } },
    { state: { ...state, tracks: [{ name: "test", tracks: [{ url: 42 }] }] } },
    { state: { ...state, viewInterval: { start: 1000, end: 0 } } },
    { state: { ...state, viewRegion: "missing:5-100" } },
    { state: { ...state, regionSets, regionSetViewIndex: 2 } },
  ]) expect(() => legacyView(value)).toThrow();
});

it("loads only the selected site assembly before restoring a legacy interval", async () => {
  const id = "GCA_030020305.1";
  const base = "https://tracks.example/catalog/";
  const fetch = vi.fn().mockResolvedValueOnce(Response.json({
    schemaVersion: 2, hubs: [{ id: "pilot", label: "GenArk", species: [
      { name: "Example", assemblies: [id, "hg38"] },
    ] }],
  })).mockResolvedValueOnce(Response.json({
    id, chromosomes: [{ name: "unit.1", length: 1000 }], defaultRegion: "unit.1:1-100",
  }));
  vi.stubGlobal("fetch", fetch);
  try {
    await loadGenomeCatalog(base + "index.json");
    const entry = { state: { ...state, genomeName: id, genomeUrl: "https://wrong.example/file" } };
    expect((await loadLegacyView(entry)).viewRegion).toBe("unit.1:121-720");
    expect(fetch.mock.calls.map(([url]) => url)).toEqual([base + "index.json", base + id + ".json"]);
  } finally {
    await loadGenomeCatalog(null);
    vi.unstubAllGlobals();
  }
});
