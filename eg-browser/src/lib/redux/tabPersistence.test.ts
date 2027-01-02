import { ActionCreators } from "redux-undo";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hprcStart } from "@/components/pangenome/hprc";
import { sessionKey } from "../rememberedFiles/tracks";
import { type AppDispatch, createAppStore, restoreLocalSessions } from "./createStore";
import {
  commitSessionDeletion, keepUpdatedSession, selectVisibleSessions, stageSessionDeletion,
  undoSessionDeletion, watchSessionDeletion,
} from "./sessionDeletion";
import {
  createSession, deleteSession, rememberPangenome, selectCurrentSession, setCurrentSession,
  updateCurrentSession, updateSession,
} from "./slices/browserSlice";
import { setCookieConsentStatus, setDarkTheme } from "./slices/settingsSlice";

vi.mock("wuepgg3-track", () => ({
  generateUUID: () => crypto.randomUUID(), TOGGLE_TOOLS: new Set(), ACTION_TOOLS: new Set(),
}));

function storage() {
  const rows = new Map<string, string>();
  return {
    get length() { return rows.size; },
    key: (index: number) => Array.from(rows.keys())[index] ?? null,
    getItem: (key: string) => rows.get(key) ?? null,
    setItem: (key: string, value: string) => { rows.set(key, value); },
    removeItem: (key: string) => { rows.delete(key); },
  };
}

let shared: ReturnType<typeof storage>;
beforeEach(() => {
  // Control the order of pagehide flushes without waiting for the autosave timer.
  vi.useFakeTimers();
  shared = storage();
  vi.stubGlobal("self", { localStorage: shared });
});

afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

// Each call mounts a real store. A reload keeps the tab's private active ID.
async function tab(privateStorage = storage(), storeId = "root") {
  vi.stubGlobal("sessionStorage", privateStorage);
  const { store, persistor } = createAppStore({ storeId });
  if (!persistor) throw new Error("Expected a persistent store");
  await new Promise<void>(resolve => {
    const unsubscribe = persistor.subscribe(() => {
      if (persistor.getState().bootstrapped) {
        unsubscribe();
        resolve();
      }
    });
  });
  return {
    store,
    dispatch: store.dispatch as AppDispatch,
    current: () => selectCurrentSession(store.getState()),
    sessions: () => store.getState().browser.present.sessions,
    state: store.getState,
    flush: async () => {
      vi.stubGlobal("sessionStorage", privateStorage);
      await persistor.flush();
    },
    purge: () => persistor.purge(),
    reload: () => {
      persistor.pause();
      return tab(privateStorage, storeId);
    },
  };
}

const open = (id: string) => createSession({
  id, genome: { id: "hg38", name: "hg38", chromosomes: [] },
  viewRegion: "chr7:157557784-157558383",
});

it("commits a batch before returning and keeps the current view and its Undo/Redo history", async () => {
  const editor = await tab();
  editor.dispatch(open("active"));
  editor.dispatch(ActionCreators.clearHistory());
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:501-1000" }));
  editor.dispatch(ActionCreators.undo());
  const copies = [open("first").payload, open("second").payload];
  await restoreLocalSessions(editor.store, copies);
  const expected = ["active", "first", "second"];
  expect(editor.current()?.id).toBe("active");
  const fresh = await tab();
  expect(fresh.sessions().ids).toEqual(expected);
  expect(fresh.sessions().entities.active?.userViewRegion).toBe("chr7:1-500");
  editor.dispatch(ActionCreators.redo());
  expect(editor.current()?.userViewRegion).toBe("chr7:501-1000");
  expect(editor.sessions().ids).toEqual(expected);
  editor.dispatch(ActionCreators.undo());
  expect(editor.current()?.userViewRegion).toBe("chr7:1-500");
  await editor.flush();
  expect((await editor.reload()).sessions().ids).toEqual(expected);
});

it("rolls back a failed ZIP import without flagging a failed save or reverting a concurrent save", async () => {
  const editor = await tab();
  editor.dispatch(open("original"));
  await editor.flush();
  const other = await tab();
  other.dispatch(open("theirs"));
  const copies = [open("first").payload, open("second").payload];
  const write = shared.setItem;
  let concurrent: Promise<void> | undefined;
  shared.setItem = (key, value) => {
    if (key.endsWith(":second")) {
      shared.setItem = write;
      concurrent = other.flush();
      throw new DOMException("Full", "QuotaExceededError");
    }
    write(key, value);
  };
  await expect(restoreLocalSessions(editor.store, copies)).rejects.toThrow(/not enough space/i);
  await concurrent;
  expect(editor.state().utility.storageFull).toBe(false);
  expect(editor.sessions().ids).toEqual(["original"]);
  await editor.flush();
  expect((await tab()).sessions().ids).toEqual(["original", "theirs"]);
  // The failed batch must not have left a baseline that blocks a retry.
  await restoreLocalSessions(editor.store, copies);
  await editor.flush();
  expect((await tab()).sessions().ids).toEqual(["original", "theirs", "first", "second"]);
});

it("rejects a conflicting or duplicate ID without replacing another tab's session", async () => {
  const stale = await tab();
  const other = await tab();
  other.dispatch(open("taken"));
  other.dispatch(updateCurrentSession({ title: "Other tab" }));
  await other.flush();
  for (const id of ["taken", "new"]) {
    await expect(restoreLocalSessions(stale.store, [open("new").payload, open(id).payload]))
      .rejects.toThrow(/already in use/);
  }
  const saved = await tab();
  expect(saved.sessions().ids).toEqual(["taken"]);
  expect(saved.sessions().entities.taken?.title).toBe("Other tab");
});

it("rejects a restore without persistence or if flushing an active edit fails for lack of space", async () => {
  const rows = [open("copy").payload];
  const memory = createAppStore({ enablePersistence: false });
  await expect(restoreLocalSessions(memory.store, rows)).rejects.toThrow(/local storage/);
  const editor = await tab();
  editor.dispatch(open("active"));
  await editor.flush();
  vi.spyOn(console, "error").mockImplementation(() => {});
  const write = shared.setItem;
  shared.setItem = (key, value) => {
    if (key.endsWith(":active")) throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
  };
  editor.dispatch(updateCurrentSession({ title: "Pending" }));
  await expect(restoreLocalSessions(editor.store, rows)).rejects.toThrow(/not enough space/i);
  expect(editor.current()?.title).toBe("Pending");
  expect(editor.sessions().ids).toEqual(["active"]);
  expect((await tab()).sessions().ids).toEqual(["active"]);
});

it("undoes successive local selections together without detaching files, a graph or the online link", async () => {
  const editor = await tab();
  const file = new File(["chr7 10 50"], "sites.bed");
  const view = hprcStart("ptprn2").shared.view;
  editor.dispatch(open("graph"));
  editor.dispatch(updateCurrentSession({
    bundleId: "online-original",
    tracks: [{ id: "sites", name: "Sites", type: "bed", url: "", metadata: {}, isSelected: false, fileObj: file }],
  }));
  editor.dispatch(rememberPangenome({ key: sessionKey(editor.current()!), view }));
  editor.dispatch(open("other"));
  editor.dispatch(open("active"));
  await editor.flush();
  const original = editor.sessions().entities.graph;
  const visible = () => selectVisibleSessions(editor.state()).map(row => row.id);

  editor.dispatch(stageSessionDeletion(["graph"]));
  expect(visible()).toEqual(["other", "active"]);
  editor.dispatch(stageSessionDeletion(["other", "active", "missing"]));
  expect(visible()).toEqual(["active"]);
  // Removing a row would trigger cleanup of remembered files and DNA.
  expect(editor.sessions().entities.graph).toBe(original);
  await editor.flush();
  expect(selectVisibleSessions((await tab()).state())).toHaveLength(3);

  editor.dispatch(undoSessionDeletion());
  editor.dispatch(commitSessionDeletion());
  expect(visible()).toEqual(["graph", "other", "active"]);
  const restored = editor.sessions().entities.graph;
  expect(restored).toBe(original);
  expect(restored?.tracks[0].fileObj).toBe(file);
  expect(restored).toMatchObject({ pangenome: view, bundleId: "online-original" });
  expect(editor.current()?.id).toBe("active");
});

it("restarts the deadline for a second batch, ignores canceled timers and flushes before leaving", () => {
  vi.stubGlobal("window", new EventTarget());
  const { store } = createAppStore({ enablePersistence: false });
  const dispatch = store.dispatch as AppDispatch;
  const flush = vi.fn();
  const stop = watchSessionDeletion(store, flush);
  const ids = () => store.getState().browser.present.sessions.ids;
  for (const id of ["one", "two", "active"]) dispatch(open(id));
  dispatch(stageSessionDeletion(["one"]));
  vi.advanceTimersByTime(14_000);
  dispatch(stageSessionDeletion(["two"]));
  vi.advanceTimersByTime(14_000);
  expect(ids()).toHaveLength(3);
  dispatch(undoSessionDeletion());
  vi.advanceTimersByTime(2000);
  expect(selectVisibleSessions(store.getState())).toHaveLength(3);
  dispatch(stageSessionDeletion(["one", "two"]));
  dispatch(keepUpdatedSession("two"));
  vi.advanceTimersByTime(15_000);
  expect(ids()).toEqual(["two", "active"]);
  expect(flush).toHaveBeenCalled();
  flush.mockClear();
  dispatch(stageSessionDeletion(["two"]));
  window.dispatchEvent(new Event("pagehide"));
  expect(ids()).toEqual(["active"]);
  expect(flush).toHaveBeenCalledOnce();
  stop();
});

it("commits only the selected identities that are still inactive", async () => {
  const editor = await tab();
  for (const id of ["reused", "switch", "remove", "active"]) editor.dispatch(open(id));
  editor.dispatch(stageSessionDeletion(["reused", "switch", "remove", "active"]));
  // A replacement with the same ID must not inherit a pending deletion.
  editor.dispatch(updateSession({ id: "reused", changes: { createdAt: Date.now() + 1 } }));
  editor.dispatch(setCurrentSession("switch"));
  editor.dispatch(commitSessionDeletion());
  expect(editor.current()?.id).toBe("switch");
  expect(editor.sessions().ids).toEqual(["switch", "active", "reused"]);
  expect(selectVisibleSessions(editor.state())).toHaveLength(3);
});

it("checks each saved view and label before staging and again at commit without storage events", async () => {
  const editor = await tab();
  for (const id of ["edited", "renamed", "late", "remove", "active"]) editor.dispatch(open(id));
  await editor.flush();
  const stale = await tab();
  stale.dispatch(setCurrentSession("active"));
  // Timestamps deliberately tie. The rename lives in its own label key.
  editor.dispatch(updateSession({ id: "edited", changes: { userViewRegion: "chr7:1-500" } }));
  editor.dispatch(updateSession({ id: "renamed", changes: { title: "New name" } }));
  await editor.flush();

  stale.dispatch(stageSessionDeletion(["edited", "renamed", "late", "remove", "active"]));
  expect(selectVisibleSessions(stale.state()).map(row => row.id)).toEqual(["edited", "renamed", "active"]);
  expect(stale.state().utility.notice?.message).toMatch(/kept/i);
  editor.dispatch(updateSession({ id: "late", changes: { title: "Saved during Undo" } }));
  await editor.flush();
  stale.dispatch(commitSessionDeletion());
  await stale.flush();
  expect(stale.sessions().ids).toEqual(["edited", "renamed", "late", "active"]);
  const fresh = await tab();
  expect(fresh.sessions().ids).toEqual(stale.sessions().ids);
  expect(fresh.sessions().entities.edited?.userViewRegion).toBe("chr7:1-500");
  expect(fresh.sessions().entities.renamed?.title).toBe("New name");
  expect(fresh.sessions().entities.late?.title).toBe("Saved during Undo");
});

it("allows cleanup of a tab's own renamed view and rows that never fit in storage", async () => {
  const editor = await tab();
  editor.dispatch(open("mine"));
  await editor.flush();
  editor.dispatch(updateCurrentSession({ title: "Mine" }));
  await editor.flush();
  editor.dispatch(open("unsaved"));
  editor.dispatch(open("active"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const write = shared.setItem;
  shared.setItem = () => { throw new DOMException("Full", "QuotaExceededError"); };
  await editor.flush();
  expect(editor.state().utility.storageFull).toBe(true);
  shared.setItem = write;
  editor.dispatch(stageSessionDeletion(["mine", "unsaved", "active"]));
  editor.dispatch(commitSessionDeletion());
  await editor.flush();
  expect(editor.sessions().ids).toEqual(["active"]);
  expect((await tab()).sessions().ids).toEqual(["active"]);
  expect(editor.state().utility.notice).toBeNull();
});

it("recognizes a migrated region set before the first persistence flush", async () => {
  const old = { ...open("legacy").payload, regionSets: [{ name: "No ID" }] };
  const sessions = { ids: ["legacy"], entities: { legacy: old } };
  shared.setItem("persist:root", JSON.stringify({
    _persist: JSON.stringify({ version: 2, rehydrated: true }),
    browser: JSON.stringify({ present: { sessions }, past: [], future: [] }),
  }));
  const editor = await tab();
  expect(editor.sessions().entities.legacy?.regionSets[0].id).toBe("region-0");
  editor.dispatch(stageSessionDeletion(["legacy"]));
  editor.dispatch(commitSessionDeletion());
  await editor.flush();
  expect(editor.sessions().ids).toEqual([]);
  expect((await tab()).sessions().ids).toEqual([]);
});

it("keeps a committed bulk deletion out of Undo and Redo without losing active navigation", async () => {
  const editor = await tab();
  for (const id of ["one", "two", "active"]) editor.dispatch(open(id));
  await editor.flush();
  editor.dispatch(ActionCreators.clearHistory());
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:501-1000" }));
  editor.dispatch(ActionCreators.undo());
  expect(editor.current()?.userViewRegion).toBe("chr7:1-500");

  editor.dispatch(stageSessionDeletion(["one", "two"]));
  editor.dispatch(commitSessionDeletion());
  await editor.flush();
  expect((await tab()).sessions().ids).toEqual(["active"]);
  editor.dispatch(ActionCreators.redo());
  expect(editor.current()?.userViewRegion).toBe("chr7:501-1000");
  expect(editor.sessions().ids).toEqual(["active"]);
  editor.dispatch(ActionCreators.undo());
  editor.dispatch(ActionCreators.undo());
  expect(editor.current()?.userViewRegion).toBeNull();
  expect(editor.sessions().ids).toEqual(["active"]);
  await editor.flush();
  const restored = await editor.reload();
  expect(restored.current()?.id).toBe("active");
  expect(restored.sessions().ids).toEqual(["active"]);
});

async function sameSession() {
  const editor = await tab();
  editor.dispatch(open("shared"));
  editor.dispatch(updateCurrentSession({
    bundleId: "online-original",
    tracks: [{ id: "ruler", name: "Ruler", type: "ruler", url: "", metadata: {}, isSelected: false }],
  }));
  await editor.flush();
  // Duplicating a tab copies the active ID into independent sessionStorage.
  const active = storage();
  active.setItem("eg3:active:root", "shared");
  const stale = await tab(active);
  return { editor, stale };
}

it("keeps both same-time edits and follows the detached graph copy through Undo and reload", async () => {
  const { editor, stale } = await sameSession();
  const view = hprcStart("ptprn2").shared.view;
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  stale.dispatch(updateCurrentSession({ userViewRegion: "chr7:501-1000" }));
  stale.dispatch(rememberPangenome({ key: sessionKey(stale.current()!), view }));
  expect(stale.current()?.updatedAt).toBe(editor.current()?.updatedAt);
  await editor.flush();
  await stale.flush();

  const copyId = stale.current()!.id;
  expect(copyId).not.toBe("shared");
  expect(stale.current()).toMatchObject({
    bundleId: null, userViewRegion: "chr7:501-1000", pangenome: view,
  });
  expect(stale.sessions().entities.shared).toEqual(editor.current());
  stale.dispatch(ActionCreators.undo());
  await stale.flush();
  expect(stale.current()?.id).toBe(copyId);
  const restored = await stale.reload();
  expect(restored.current()).toMatchObject({
    id: copyId, bundleId: null, userViewRegion: "chr7:501-1000", pangenome: view,
  });

  restored.dispatch(updateCurrentSession({ userViewRegion: "chr7:1001-1500" }));
  await restored.flush();
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1501-2000" }));
  await editor.flush();
  const original = await editor.reload();
  expect(original.current()).toMatchObject({
    id: "shared", bundleId: "online-original", userViewRegion: "chr7:1501-2000",
  });
  expect(original.current()?.pangenome).toBeUndefined();
  expect(original.sessions().ids).toHaveLength(2);
  expect(original.sessions().entities[copyId]).toMatchObject({
    bundleId: null, userViewRegion: "chr7:1001-1500", pangenome: view,
  });
});

it("merges a rename without forking or rolling back another tab on selection and timestamp changes", async () => {
  const { editor, stale } = await sameSession();
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  await editor.flush();
  vi.advanceTimersByTime(10);
  stale.dispatch(updateCurrentSession({}));
  await stale.flush();
  stale.dispatch(updateCurrentSession({ title: "Renamed" }));
  await stale.flush();
  stale.dispatch(updateCurrentSession({
    tracks: stale.current()!.tracks.map(track => ({ ...track, isSelected: true, changeConfigInitial: true })),
  }));
  await stale.flush();
  const restored = await stale.reload();
  expect(restored.sessions().ids).toEqual(["shared"]);
  expect(restored.current()).toMatchObject({ title: "Renamed", userViewRegion: "chr7:1-500" });
});

it("cannot roll back a pan that lands between reading a session and writing its new title", async () => {
  const { editor, stale } = await sameSession();
  await stale.flush();
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  stale.dispatch(updateCurrentSession({ title: "Renamed" }));
  const write = shared.setItem;
  let pan: Promise<void> | undefined;
  shared.setItem = (key, value) => {
    shared.setItem = write;
    pan = editor.flush();
    write(key, value);
  };
  await stale.flush();
  expect(pan).toBeDefined();
  await pan;
  const saved = await stale.reload();
  expect(saved.sessions().ids).toEqual(["shared"]);
  expect(saved.current()).toMatchObject({ title: "Renamed", userViewRegion: "chr7:1-500" });
});

it("keeps one session when both tabs make the same change at different times", async () => {
  const { editor, stale } = await sameSession();
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  await editor.flush();
  vi.advanceTimersByTime(10);
  stale.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  await stale.flush();
  const restored = await stale.reload();
  expect(restored.sessions().ids).toEqual(["shared"]);
  expect(restored.current()?.userViewRegion).toBe("chr7:1-500");
});

it("leaves the original intact when the graph copy exceeds quota and retries the pending edit", async () => {
  const { editor, stale } = await sameSession();
  const view = hprcStart("ptprn2").shared.view;
  editor.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  await editor.flush();
  stale.dispatch(rememberPangenome({ key: sessionKey(stale.current()!), view }));
  const write = shared.setItem;
  vi.spyOn(console, "error").mockImplementation(() => {});
  shared.setItem = (key, value) => {
    if (shared.getItem(key) === null) throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
  };
  await stale.flush();
  expect(stale.state().utility.storageFull).toBe(true);
  expect(stale.current()).toMatchObject({ id: "shared", pangenome: view });
  const beforeRetry = await editor.reload();
  expect(beforeRetry.sessions().ids).toEqual(["shared"]);
  expect(beforeRetry.current()).toEqual(editor.current());
  shared.setItem = write;
  // Space became available in another tab, without a manual recheck.
  stale.dispatch(setDarkTheme(true));
  await stale.flush();
  expect(stale.state().utility.storageFull).toBe(false);
  const restored = await stale.reload();
  expect(restored.sessions().ids).toHaveLength(2);
  expect(restored.sessions().entities.shared).toEqual(editor.current());
  expect(restored.current()).toMatchObject({ bundleId: null, pangenome: view, userViewRegion: null });
});

it("keeps a second tab's graph when the first edits repeatedly and undoes to an older timestamp", async () => {
  const first = await tab();
  const second = await tab();
  first.dispatch(open("linear"));
  await first.flush();
  vi.advanceTimersByTime(10);
  second.dispatch(open("graph"));
  const view = hprcStart("ptprn2").shared.view;
  second.dispatch(rememberPangenome({ key: sessionKey(second.current()!), view }));
  // pagehide can return before the promise settles.
  const pending = second.flush();
  expect((await tab()).sessions().entities.graph?.pangenome).toEqual(view);
  await pending;
  vi.advanceTimersByTime(10);
  first.dispatch(updateCurrentSession({ userViewRegion: "chr1:1-500" }));
  await first.flush();
  first.dispatch(ActionCreators.undo());
  await first.flush();
  const restored = await first.reload();
  expect(restored.current()).toMatchObject({ id: "linear", userViewRegion: null });
  expect(restored.sessions().ids).toEqual(["linear", "graph"]);
  expect((await second.reload()).current()).toMatchObject({ id: "graph", pangenome: view });
  expect((await tab()).current()).toBeNull();
});

it("preserves renames and deletions across a stale tab's settings flush and subsequent edit", async () => {
  const editor = await tab();
  for (const id of ["rename", "remove", "keep"]) editor.dispatch(open(id));
  await editor.flush();
  const stale = await tab();
  stale.dispatch(open("new"));
  await stale.flush();
  editor.dispatch(updateSession({ id: "rename", changes: { title: "New name" } }));
  editor.dispatch(deleteSession("remove"));
  editor.dispatch(setCookieConsentStatus("denied"));
  await editor.flush();
  stale.dispatch(setDarkTheme(true));
  await stale.flush();
  const saved = await stale.reload();
  expect(saved.state().settings).toMatchObject({ darkTheme: true, cookieConsentStatus: "denied" });
  expect(saved.sessions().entities.rename?.title).toBe("New name");
  expect(saved.sessions().entities.remove).toBeUndefined();
  expect(saved.current()?.id).toBe("new");
  editor.dispatch(updateSession({ id: "rename", changes: { userViewRegion: "chr2:1-150" } }));
  await editor.flush();
  saved.dispatch(updateSession({ id: "rename", changes: { title: "Second name" } }));
  await saved.flush();
  expect((await saved.reload()).sessions().entities.rename).toMatchObject({
    title: "Second name", userViewRegion: "chr2:1-150",
  });
});

it("keeps an unsaved edit pending through a quota failure while another tab adds a session", async () => {
  const editor = await tab();
  editor.dispatch(open("mine"));
  await editor.flush();
  const other = await tab();
  const write = shared.setItem;
  const remove = vi.spyOn(shared, "removeItem");
  vi.spyOn(console, "error").mockImplementation(() => {});
  shared.setItem = (key, value) => {
    if (value !== shared.getItem(key)) throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
  };
  editor.dispatch(updateCurrentSession({ title: "Pending" }));
  await editor.flush();
  expect(editor.state().utility.storageFull).toBe(true);
  expect(remove).not.toHaveBeenCalled();
  shared.setItem = write;
  expect((await tab()).sessions().entities.mine?.title).toBe("");
  other.dispatch(open("theirs"));
  await other.flush();
  editor.dispatch(setDarkTheme(true));
  await editor.flush();
  expect(editor.state().utility.storageFull).toBe(false);
  const restored = await editor.reload();
  expect(restored.current()?.title).toBe("Pending");
  expect(restored.sessions().entities.theirs).toBeDefined();
});

it("allows two tabs to commit right between each other's read and write", async () => {
  const left = await tab();
  const right = await tab();
  left.dispatch(open("left"));
  right.dispatch(open("right"));
  await left.flush();
  await right.flush();
  left.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-500" }));
  right.dispatch(updateCurrentSession({ userViewRegion: "chr7:501-1000" }));

  // Deterministically interleave the two writes without relying on timing.
  const write = shared.setItem;
  let interrupted: Promise<void> | undefined;
  shared.setItem = (key, value) => {
    shared.setItem = write;
    interrupted = right.flush();
    write(key, value);
  };
  await left.flush();
  expect(interrupted).toBeDefined();
  await interrupted;
  expect((await left.reload()).current()?.userViewRegion).toBe("chr7:1-500");
  expect((await right.reload()).current()?.userViewRegion).toBe("chr7:501-1000");
});

it("keeps old sessions readable and moves only an edited view out of the v65.1 library", async () => {
  const active = storage();
  active.setItem("eg3:active:root", "first");
  const entities = { first: open("first").payload, other: open("other").payload };
  const present = { currentSession: "other", sessions: { ids: Object.keys(entities), entities } };
  shared.setItem("persist:root", JSON.stringify({
    _persist: JSON.stringify({ version: 3, rehydrated: true }),
    browser: JSON.stringify({ present, past: [present], future: [] }),
  }));
  const editor = await tab(active);
  expect(editor.current()?.id).toBe("first");
  editor.dispatch(updateCurrentSession({ title: "Moved" }));
  await editor.flush();
  const root = JSON.parse(shared.getItem("persist:root")!);
  expect(JSON.parse(root.browser)).toMatchObject({
    present: { sessions: { ids: ["other"] } }, past: [], future: [],
  });
  const restored = await editor.reload();
  expect(restored.current()?.title).toBe("Moved");
  expect(restored.sessions().entities.other).toEqual(entities.other);
  restored.dispatch(deleteSession("other"));
  await restored.flush();
  expect((await restored.reload()).sessions().ids).toEqual(["first"]);
});

it("can reopen and remove a committed row when the next row exceeds quota", async () => {
  const editor = await tab();
  await editor.flush();
  editor.dispatch(open("first"));
  editor.dispatch(open("second"));
  vi.spyOn(console, "error").mockImplementation(() => {});
  const write = shared.setItem;
  let full = false;
  shared.setItem = (key, value) => {
    if (full) throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
    full = true;
  };
  await editor.flush();
  expect(editor.state().utility.storageFull).toBe(true);
  expect((await tab()).sessions().ids).toEqual(["first"]);
  const remove = shared.removeItem;
  shared.removeItem = key => { remove(key); full = false; };
  shared.setItem = (key, value) => {
    if (full) throw new DOMException("Full", "QuotaExceededError");
    write(key, value);
  };
  editor.dispatch(deleteSession("first"));
  editor.dispatch(setDarkTheme(true));
  await editor.flush();
  expect(editor.state().utility.storageFull).toBe(false);
  expect((await editor.reload()).sessions().ids).toEqual(["second"]);
});

it("isolates opt-in stores even when IDs overlap and one store is purged", async () => {
  const first = await tab(storage(), "sample");
  const second = await tab(storage(), "sample:detail");
  first.dispatch(open("same"));
  second.dispatch(open("same"));
  second.dispatch(updateCurrentSession({ title: "Other viewer" }));
  await first.flush();
  await second.flush();
  expect((await first.reload()).current()?.title).toBe("");
  await first.purge();
  expect((await first.reload()).sessions().ids).toEqual([]);
  expect((await second.reload()).current()?.title).toBe("Other viewer");
});

it("isolates an unreadable session and never revives a removed view from a stale tab", async () => {
  const first = await tab();
  first.dispatch(open("removed"));
  await first.flush();
  const second = await tab();
  second.dispatch(open("good"));
  second.dispatch(deleteSession("removed"));
  await second.flush();
  first.dispatch(updateCurrentSession({ title: "Late save" }));
  await first.flush();
  shared.setItem("eg3:session:persist%3Aroot:broken", "{");
  expect((await first.reload()).current()).toBeNull();
  expect((await second.reload()).sessions().ids).toEqual(["good"]);
});
