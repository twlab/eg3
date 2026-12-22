import { ActionCreators } from "redux-undo";
import { expect, it, vi } from "vitest";
import type { IRegionSet } from "wuepgg3-track/src/models/RegionSet";
import { type AppDispatch, createAppStore } from "./createStore";
import { changeRegionSet, importRegionSets } from "./regionSets";
import {
  type BrowserSession, selectCurrentSession, setCurrentSession, updateCurrentSession, upsertSession,
} from "./slices/browserSlice";

vi.mock("wuepgg3-track", () => ({
  generateUUID: () => crypto.randomUUID(), TOGGLE_TOOLS: new Set(), ACTION_TOOLS: new Set(),
}));

const saved = (id: string): IRegionSet => ({
  id, name: id, genomeName: "hg38",
  flankingStrategy: { type: 0, upstream: 0, downstream: 0 },
  features: [{ name: "chr1", locus: { chr: "chr1", start: 10, end: 50 }, strand: "-" }],
});
const marks = (tag: string) => [{ start: 1, end: 3, display: true, color: "red", tag }];
const home = "chr7:1001-2000";
const fallback = "chr2:1-5000";
const full = "chr1:11-50";

function setup(extra: Partial<BrowserSession> = {}) {
  const { store } = createAppStore({ enablePersistence: false });
  const dispatch = store.dispatch as AppDispatch;
  dispatch(upsertSession({
    id: "here", createdAt: 1, updatedAt: 1, genomeId: "hg38", bundleId: null, title: "",
    viewRegion: fallback, userViewRegion: home, overrideViewRegion: "chr8:1-99",
    highlights: marks("normal"), metadataTerms: [], tracks: [],
    regionSets: [saved("a"), saved("b")], selectedRegionSet: null, ...extra,
  }));
  dispatch(setCurrentSession("here"));
  dispatch(ActionCreators.clearHistory());
  const current = () => selectCurrentSession(store.getState())!;
  const change = (edit: Parameters<typeof changeRegionSet>[1]) => dispatch(changeRegionSet("here", edit));
  const enter = (index: number) => change({ type: "view", set: current().regionSets[index], coordinate: full });
  const exit = () => change({ type: "view", set: null, coordinate: fallback });
  return { current, change, enter, exit, dispatch };
}

it("adds a custom set without opening it and restores an older saved search position on exit", () => {
  const { current, change, enter, exit } = setup({
    userViewRegion: null, overrideViewRegion: null,
    viewRegion: { coordinate: home } as unknown as BrowserSession["viewRegion"],
    regionSets: [],
  });
  const set = { ...saved("A"), customChromosomes: [{ name: "chr1", length: 1000 }] };
  change({ type: "save", original: null, set, coordinate: full });
  expect(current().selectedRegionSet).toBeNull();
  expect(current().regionSets[0].id).not.toBe(set.id);
  enter(0);
  expect(current().selectedRegionSet?.customChromosomes).toEqual(set.customChromosomes);
  exit();
  expect(current().viewRegion).toBe(home);
});

it("isolates highlights even between identical windows, restores the original locus and supports undo/redo", () => {
  const { current, change, enter, exit, dispatch } = setup();
  enter(0);
  expect(current()).toMatchObject({ viewRegion: full, userViewRegion: full, overrideViewRegion: null, highlights: [] });
  dispatch(updateCurrentSession({ highlights: marks("a") }));
  enter(1);
  expect(current()).toMatchObject({ selectedRegionSet: { id: "b" }, viewRegion: full, highlights: [] });
  dispatch(updateCurrentSession({ highlights: marks("b") }));
  enter(0);
  expect(current().highlights).toEqual(marks("a"));
  exit();
  expect(current()).toMatchObject({
    selectedRegionSet: null, viewRegion: home, userViewRegion: home, overrideViewRegion: null, highlights: marks("normal"),
  });
  dispatch(ActionCreators.undo());
  expect(current()).toMatchObject({ selectedRegionSet: { id: "a" }, highlights: marks("a") });
  dispatch(ActionCreators.redo());
  expect(current()).toMatchObject({ selectedRegionSet: null, viewRegion: home, highlights: marks("normal") });
  change({ type: "view", set: { ...saved("3D"), id: undefined }, coordinate: full });
  expect(current().highlights).toEqual([]);
  enter(1);
  expect(current().highlights).toEqual(marks("b"));
  exit();
  expect(current().userViewRegion).toBe(home);
});

it("retains zoom and marks for a rename but resets changed windows in a single reversible edit", () => {
  const { current, change, enter, dispatch } = setup();
  enter(0);
  const zoom = "chr1:22-40";
  dispatch(updateCurrentSession({ userViewRegion: zoom, highlights: marks("a") }));
  const original = current().regionSets[0];
  change({ type: "save", original, set: { ...original, name: "Renamed" }, coordinate: full });
  const renamed = current().regionSets[0];
  expect(current().selectedRegionSet).toBe(renamed);
  expect(current()).toMatchObject({ userViewRegion: zoom, highlights: marks("a") });
  change({ type: "save", original: renamed, set: { ...renamed, noFlip: true }, coordinate: full });
  expect(current()).toMatchObject({ selectedRegionSet: { noFlip: true }, userViewRegion: full, highlights: [] });
  dispatch(ActionCreators.undo());
  expect(current()).toMatchObject({ selectedRegionSet: renamed, userViewRegion: zoom, highlights: marks("a") });
  expect(current().regionSets[0]).toBe(renamed);
  dispatch(ActionCreators.redo());
  expect(current().selectedRegionSet).toBe(current().regionSets[0]);
  expect(current().highlights).toEqual([]);
  change({ type: "delete", original: current().regionSets[0], coordinate: fallback });
  expect(current()).toMatchObject({
    selectedRegionSet: null, regionSets: [saved("b")], userViewRegion: home, highlights: marks("normal"),
  });
  dispatch(ActionCreators.undo());
  expect(current().selectedRegionSet).toBe(current().regionSets[0]);
  expect(current().viewRegion).toBe(full);
  dispatch(ActionCreators.redo());
  expect(current().viewRegion).toBe(home);
});

it("drops outdated inactive offsets and ignores stale edits after another deletion", () => {
  const { current, change, enter, exit, dispatch } = setup();
  enter(0);
  dispatch(updateCurrentSession({ highlights: marks("a") }));
  enter(1);
  dispatch(updateCurrentSession({ highlights: marks("b") }));
  const [a, b] = current().regionSets;
  change({ type: "save", original: a, set: { ...a, flankingStrategy: { ...a.flankingStrategy, upstream: 5 } }, coordinate: full });
  expect(current().highlights).toEqual(marks("b"));
  enter(0);
  expect(current().highlights).toEqual([]);
  exit();
  change({ type: "delete", original: current().regionSets[0], coordinate: fallback });
  change({ type: "save", original: a, set: saved("stale"), coordinate: full });
  expect(current().regionSets).toEqual([b]);
  change({ type: "delete", original: b, coordinate: fallback });
  expect(current().regionSets).toEqual([]);
  expect(JSON.stringify(current().regionSetMemory)).not.toContain('"tag":"b"');
});

it("repairs missing and duplicate IDs without confusing a detached 3D view with a list entry", () => {
  const duplicate = { ...saved("second"), id: "a", customChromosomes: [{ name: "chr1", length: 1000 }] };
  const list = [saved("a"), duplicate, saved(""), saved("region-2")];
  const restored = importRegionSets(list, structuredClone(duplicate));
  expect(restored.selectedRegionSet).toBe(restored.regionSets[1]);
  expect(restored.selectedRegionSet?.customChromosomes).toEqual(duplicate.customChromosomes);
  expect(new Set(restored.regionSets.map(set => set.id)).size).toBe(list.length);
  expect(restored.regionSets[3].id).toBe("region-2");
  expect(importRegionSets(list, saved("")).selectedRegionSet?.id).toBe(restored.regionSets[2].id);
  const detached = importRegionSets(list, { ...saved("a"), noFlip: true });
  expect(detached.selectedRegionSet?.id).toBeUndefined();
  const { current, exit } = setup(detached);
  exit();
  expect(current()).toMatchObject({ selectedRegionSet: null, viewRegion: fallback, highlights: [] });
});

it("repairs IDs in pre-existing device history so undo cannot reopen a disconnected active set", async () => {
  const set = { ...saved("A"), id: undefined };
  const session = setup({ regionSets: [set], selectedRegionSet: set }).current();
  const snapshot = { currentSession: "here", sessions: { ids: ["here"], entities: { here: session } } };
  const data = JSON.stringify({
    _persist: JSON.stringify({ version: 2, rehydrated: true }),
    browser: JSON.stringify({ present: snapshot, past: [snapshot], future: [snapshot] }),
  });
  vi.stubGlobal("self", { localStorage: {
    getItem: (key: string) => key === "persist:old" ? data : null, setItem: vi.fn(), removeItem: vi.fn(),
  } });
  vi.stubGlobal("sessionStorage", { getItem: () => "here", setItem: vi.fn() });
  const { store, persistor } = createAppStore({ storeId: "old" });
  try {
    await vi.waitFor(() => expect(persistor?.getState().bootstrapped).toBe(true));
    const { present, past, future } = store.getState().browser;
    const id = present.sessions.entities.here?.selectedRegionSet?.id;
    expect(id).toBeTruthy();
    for (const item of [present, past[0], future[0]]) {
      const restored = item.sessions.entities.here!;
      expect(restored.selectedRegionSet).toBe(restored.regionSets[0]);
      expect(restored.selectedRegionSet?.id).toBe(id);
    }
  } finally {
    persistor?.pause();
    await persistor?.flush();
    vi.unstubAllGlobals();
  }
});
