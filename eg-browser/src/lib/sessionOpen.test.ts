import { getGenomeConfig } from "wuepgg3-track";
import { readSessionGenome } from "./hooks/useGenome";
import { sessionPosition, sessionRegionLabel } from "./sessionPosition";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadGenomeCatalog, siteCatalog } from "./genomeCatalog";
import { localCopy } from "./openOnlineSession";
import { loadLegacyView } from "./legacyView";
import { beginSessionOpen } from "./sessionOpen";
import { shareableView } from "./shareableView";
import { displayedPosition, navigationInput } from "./liveView";
import { convertSession, importOneSession } from "./redux/thunk/session";
import { upsertSession, type BrowserSession } from "./redux/slices/browserSlice";
import type { RootState } from "./redux/createStore";

const local = vi.hoisted(() => ({
  getGenomeFromCache: vi.fn(),
  getGenomeById: vi.fn(),
}));

vi.mock("wuepgg3-track", async () => ({
  generateUUID: () => crypto.randomUUID(),
  GenomeHubManager: { getInstance: () => local },
  RegionSet: (await import("wuepgg3-track/src/models/RegionSet")).default,
  GenomeSerializer: (await import("wuepgg3-track/src/genome-hub/GenomeSerializer")).default,
  getGenomeConfig: (await import("wuepgg3-track/src/models/genomes/allGenomes")).getGenomeConfig,
  DisplayedRegionModel: (await import("wuepgg3-track/src/models/DisplayedRegionModel")).default,
}));
vi.mock("./redux/slices/utilitySlice", () => ({ showNotice: vi.fn() }));

const id = "GCA_030020305.1";
const genome = { id, name: id, chromosomes: [{ name: "unit.1", length: 1000 }], defaultRegion: "unit.1:20-50" };
const view = { genomeId: id, viewRegion: "unit.1:20-50", userViewRegion: "unit.1:101-201", tracks: [] } as unknown as BrowserSession;
const dispatch = vi.fn();
const getState = () => ({ browser: { present: { currentSession: null } } } as RootState);
const load = () => importOneSession({ session: view, navigatingToSession: true })(dispatch, getState, undefined).unwrap();
const fetch = vi.fn();

beforeEach(async () => {
  vi.stubGlobal("fetch", fetch);
  fetch.mockResolvedValueOnce(Response.json({
    schemaVersion: 2, hubs: [{ id: "pilot", label: "Pilot", species: [{ name: "Example", assemblies: [id] }] }],
  }));
  await loadGenomeCatalog("https://tracks.example/hubs/index.json");
  fetch.mockClear();
});

afterEach(async () => {
  await loadGenomeCatalog(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetAllMocks();
});

it("opens site-only sessions from an ID, ignoring a competing cached assembly and URLs in a shared view", async () => {
  fetch.mockResolvedValueOnce(Response.json(genome));
  const copied = await localCopy(dispatch, { ...view, genomeUrl: "https://other.example/untrusted" } as BrowserSession);
  expect(copied).toMatchObject({ genomeId: id, customGenome: false, chromosomes: null, viewRegion: "unit.1:101-201" });
  expect(displayedPosition(copied)).toBe("unit.1:100-201");
  expect(dispatch).not.toHaveBeenCalled();
  await load();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: upsertSession.type, payload: expect.objectContaining({ genomeId: id, viewRegion: copied.viewRegion }),
  }));
  expect(fetch).toHaveBeenCalledExactlyOnceWith("https://tracks.example/hubs/" + id + ".json", expect.anything());
  expect(local.getGenomeFromCache).not.toHaveBeenCalled();
  expect(local.getGenomeById).not.toHaveBeenCalled();
});

it("keeps a locally installed custom assembly distinct even if advertised by the site", async () => {
  local.getGenomeById.mockResolvedValue(genome);
  local.getGenomeFromCache.mockReturnValue(genome);
  const copied = await localCopy(dispatch, { ...view, customGenome: true, chromosomes: genome.chromosomes });
  expect(copied.customGenome).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});

it("cannot install a custom session over a reserved assembly ID via an import", async () => {
  local.getGenomeById.mockRejectedValue(new Error("missing"));
  for (const genomeId of [id, "hg38"]) {
    const session = { ...view, genomeId, customGenome: true, chromosomes: genome.chromosomes };
    const pending = importOneSession({ session })(dispatch, getState, undefined).unwrap();
    await expect(pending).rejects.toMatchObject({ message: "missing" });
  }
  expect(fetch).not.toHaveBeenCalled();
  expect(local.getGenomeFromCache).not.toHaveBeenCalled();
});

it("keeps explicit and legacy chromosome uploads local when GenArk is enabled", async () => {
  fetch.mockResolvedValueOnce(Response.json({
    schemaVersion: 2, hubs: [{ id: "pilot", label: "Pilot", ucscGenArk: true,
      species: [{ name: "Example", assemblies: [id] }] }],
  }));
  await loadGenomeCatalog("https://tracks.example/hubs/index.json");
  fetch.mockClear();
  const genomeId = "GCA_123456789.1";
  for (const customGenome of [true, undefined]) {
    const session = { ...view, genomeId, customGenome, chromosomes: genome.chromosomes };
    await importOneSession({ session })(dispatch, getState, undefined).unwrap();
    expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
      type: upsertSession.type, payload: expect.objectContaining({ genomeId, customGenome: true }),
    }));
    dispatch.mockClear();
  }
  const upload = { ...view, genomeId, chromosomes: genome.chromosomes };
  local.getGenomeById.mockResolvedValue({ ...genome, id: genomeId, name: genomeId });
  local.getGenomeFromCache.mockReturnValue({ ...genome, id: genomeId, name: genomeId });
  expect((await localCopy(dispatch, upload)).customGenome).toBe(true);
  expect((await loadLegacyView({ state: upload })).customGenome).toBe(true);
  expect(fetch).not.toHaveBeenCalled();
});

it("rejects missing site definitions instead of installing shared chromosomes or switching to a custom genome", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  fetch.mockImplementation(async () => new Response("", { status: 404 }));
  await expect(localCopy(dispatch, { ...view, chromosomes: genome.chromosomes })).rejects.toThrow(/genome/);
  await expect(load()).rejects.toMatchObject({ message: expect.stringContaining("unavailable") });
  expect(local.getGenomeById).not.toHaveBeenCalled();
  expect(local.getGenomeFromCache).not.toHaveBeenCalled();
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: upsertSession.type }));
});

it("ignores a late genome response if someone opens another session", async () => {
  fetch.mockResolvedValueOnce(Response.json(genome));
  const pending = load();
  beginSessionOpen(getState);
  await pending;
  expect(dispatch).not.toHaveBeenCalledWith(expect.objectContaining({ type: upsertSession.type }));
});

it("keeps saved coordinates when site defaults change and agrees with Go Live", async () => {
  const restored = { ...view, userViewRegion: null, overrideViewRegion: null };
  const updated = { ...genome, defaultRegion: "unit.1:500-800" };
  fetch.mockResolvedValueOnce(Response.json(updated));
  const assembly = await readSessionGenome(id, false, siteCatalog);
  expect(assembly?.defaultRegion).toBe(updated.defaultRegion);
  expect(sessionPosition(restored)).toBe(view.viewRegion);
  expect(displayedPosition(restored)).toBe("unit.1:19-50");
  expect(navigationInput(displayedPosition(restored)!)).toBe(restored.viewRegion);
  const overridden = { ...restored, overrideViewRegion: view.userViewRegion };
  expect(sessionPosition(overridden)).toBe(overridden.overrideViewRegion);
  expect(sessionPosition({ ...overridden, userViewRegion: view.viewRegion })).toBe(view.viewRegion);
  expect((await localCopy(dispatch, overridden)).viewRegion).toBe(overridden.overrideViewRegion);
});

it("never substitutes an uploaded assembly on reload, Share or import when the index is missing", async () => {
  await loadGenomeCatalog(null);
  local.getGenomeById.mockResolvedValue(genome);
  local.getGenomeFromCache.mockReturnValue(genome);
  await expect(readSessionGenome(id, false, siteCatalog)).rejects.toThrow(/assembly/);
  await expect(load()).rejects.toMatchObject({ message: expect.stringContaining("unavailable") });
  expect(local.getGenomeFromCache).not.toHaveBeenCalled();
  expect(local.getGenomeById).not.toHaveBeenCalled();
  expect((await readSessionGenome("hg38", false, siteCatalog))?.id).toBe("hg38");
  expect(await readSessionGenome(id, true, siteCatalog)).toEqual(genome);
  const session = { ...view, chromosomes: genome.chromosomes };
  await importOneSession({ session })(dispatch, getState, undefined).unwrap();
  expect(dispatch).toHaveBeenCalledWith(expect.objectContaining({
    type: upsertSession.type, payload: expect.objectContaining({ genomeId: id, customGenome: true }),
  }));
});

it("keeps an inactive catalog session lazy and lets a missing assembly be retried", async () => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
  expect(await readSessionGenome(id, false)).toBeNull();
  expect(fetch).not.toHaveBeenCalled();
  fetch.mockResolvedValueOnce(new Response("", { status: 404 })).mockResolvedValueOnce(Response.json(genome));
  await expect(readSessionGenome(id, false, siteCatalog)).rejects.toThrow(/assembly/);
  expect((await readSessionGenome(id, false, siteCatalog))?.id).toBe(id);
  expect(local.getGenomeById).not.toHaveBeenCalled();
});

it("restores zero-based offsets once and preserves navigation strings and live coordinates", () => {
  const config = getGenomeConfig("hg38")!;
  const restore = (fields: object) =>
    convertSession({ genomeId: "hg38", tracks: [], ...fields }, dispatch, config);
  for (const fields of [
    { viewRegion: { _startBase: 99, _endBase: 200 } },
    { viewInterval: { start: 99, end: 200 } },
    { viewRegion: "chr1:100-200", viewInterval: { start: 99, end: 200 } },
    { viewRegion: "chr1:1-50", userViewRegion: "chr1:100-200" },
  ]) {
    const session = restore(fields);
    expect(session.viewRegion).toBe("chr1:100-200");
    expect(restore(session).userViewRegion).toBe("chr1:100-200");
    expect(displayedPosition(session)).toBe("chr1:99-200");
    expect(navigationInput(displayedPosition(session)!)).toBe(session.viewRegion);
  }
});

it("reopens a pinned comparison from a genomeName download and an online snapshot", async () => {
  const pangenome = {
    graph: "hprc-2.1", assembly: "hg38", position: "chr7:157558001-157558200",
    lanes: ["HG00438#2", "HG00438#1"], mode: "epigenome", layers: ["ont"],
    cpg: { row: 0, key: 157558158 },
  };
  const download = { genomeName: "hg38", viewRegion: pangenome.position, tracks: [{ type: "ruler" }], pangenome };
  const config = getGenomeConfig("hg38")!;
  const imported = convertSession(download, dispatch, config);
  const snapshot = JSON.parse(JSON.stringify(shareableView(imported)));
  for (const session of [imported, await localCopy(dispatch, snapshot)]) {
    expect(session).toMatchObject({
      genomeId: "hg38", pangenome, viewRegion: pangenome.position, tracks: [{ type: "ruler" }],
    });
  }
  const invalid = { ...download, pangenome: { ...pangenome, graph: "https://lab.example/private.db" } };
  const restored = convertSession(invalid, dispatch, config);
  expect(restored).not.toHaveProperty("pangenome");
  expect(restored.tracks).toMatchObject([{ type: "ruler" }]);
});

it("interprets saved offsets in the selected set, including a single named feature", () => {
  const set = {
    genomeName: "hg38", name: "set", flankingStrategy: { type: 0, upstream: 0, downstream: 0 },
    features: [{ name: "promoter", strand: "+", locus: { chr: "chr7", start: 1000, end: 2000 } }],
  };
  for (const field of ["regionSetView", "selectedRegionSet"]) {
    const session = convertSession({
      genomeId: "hg38", tracks: [], [field]: set, viewInterval: { start: 10, end: 100 },
    }, dispatch, getGenomeConfig("hg38")!);
    expect(session.viewRegion).toBe("promoter:1011-1100");
    expect(session.selectedRegionSet).toEqual(set);
  }
});

it("shows coordinates from current and legacy local session rows", () => {
  expect(sessionRegionLabel("chr7:100-200")).toBe("chr7:100-200");
  expect(sessionRegionLabel({ coordinate: "unit.1:20-50" })).toBe("unit.1:20-50");
  expect(sessionRegionLabel(null)).toBe("—");
  expect(sessionRegionLabel({})).toBe("—");
});
