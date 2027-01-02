import { ActionCreators } from "redux-undo";
import { expect, it, vi } from "vitest";
import { type AppDispatch, createAppStore } from "./createStore";
import { rememberPangenome, selectCurrentSession, setCurrentSession, updateCurrentSession,
  upsertSession, type BrowserSession } from "./slices/browserSlice";
import { sessionKey } from "../rememberedFiles/tracks";
import { comparisonAtPosition } from "../pangenomeSession";
import { hprcStart } from "@/components/pangenome/hprc";

vi.mock("wuepgg3-track", () => ({
  generateUUID: () => crypto.randomUUID(), TOGGLE_TOOLS: new Set(), ACTION_TOOLS: new Set(),
}));

const view = hprcStart("ptprn2").shared.view;
const session: BrowserSession = {
  id: "first", genomeId: "hg38", createdAt: 1, updatedAt: 1, title: "", bundleId: null,
  tracks: [], metadataTerms: [], highlights: [], regionSets: [], selectedRegionSet: null,
  viewRegion: "chr7:157557784-157558383", userViewRegion: null, overrideViewRegion: null,
};
const key = sessionKey(session);

function setup() {
  const { store } = createAppStore({ enablePersistence: false });
  const dispatch = store.dispatch as AppDispatch;
  dispatch(upsertSession(session));
  dispatch(setCurrentSession(session.id));
  dispatch(ActionCreators.clearHistory());
  return { dispatch, history: () => store.getState().browser, current: () => selectCurrentSession(store.getState())! };
}

it("suspends comparisons per session and ignores late workers, including an in-place restore", () => {
  const { current, dispatch } = setup();
  dispatch(rememberPangenome({ key, view }));
  const saved = current();
  dispatch(rememberPangenome({ key, view: JSON.parse(JSON.stringify(view)) }));
  expect(current()).toBe(saved);
  dispatch(upsertSession({ ...session, id: "second" }));
  dispatch(setCurrentSession("second"));
  dispatch(rememberPangenome({ key, view }));
  expect(current().pangenome).toBeUndefined();
  dispatch(setCurrentSession(session.id));
  expect(current().pangenome).toEqual(view);
  dispatch(updateCurrentSession({ createdAt: 4, pangenome: undefined }));
  dispatch(rememberPangenome({ key, view }));
  expect(current().pangenome).toBeUndefined();
});

it("undo navigates tracks without replaying a previous mode or resurrecting a closed panel", () => {
  const { current, dispatch, history } = setup();
  dispatch(rememberPangenome({ key, view }));
  expect(history().past).toHaveLength(0);
  dispatch(updateCurrentSession({ userViewRegion: "chr1:1-500" }));
  const moved = comparisonAtPosition(view, "chr1:1-500");
  dispatch(rememberPangenome({ key, view: { ...moved, mode: "variants" } }));
  expect(history().past).toHaveLength(1);
  dispatch(ActionCreators.undo());
  expect(current().userViewRegion).toBeNull();
  expect(current().pangenome?.mode).toBe("variants");
  dispatch(rememberPangenome({ key }));
  expect(history().future).toHaveLength(1);
  dispatch(ActionCreators.redo());
  expect(current().userViewRegion).toBe("chr1:1-500");
  expect(current().pangenome).toBeUndefined();
  dispatch(ActionCreators.undo());
  expect(current().pangenome).toBeUndefined();
});

it("follows the active locus without moving old pins, walk boundaries or density selections", () => {
  expect(comparisonAtPosition(view, view.position)).toBe(view);
  for (const choice of [view, { ...view, density: { metric: "nodes" as const, pin: { contig: "chr7", bin: 1 } } },
    { ...view, walk: { start: 1, end: 2 } }, { ...view, site: 8 }]) {
    const moved = comparisonAtPosition(choice, "chr1:1-500");
    expect(moved).toMatchObject({ position: "chr1:1-500", lanes: view.lanes, overlay: true });
    expect(moved.cpg ?? moved.site ?? moved.walk ?? moved.density?.pin).toBeUndefined();
  }
});
