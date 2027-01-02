import { ActionCreators } from "redux-undo";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { hprcStart } from "@/components/pangenome/hprc";
import { sessionKey } from "../rememberedFiles/tracks";
import { type AppDispatch, createAppStore } from "./createStore";
import {
  createSession, deleteSession, rememberPangenome, selectCurrentSession,
  updateCurrentSession, updateSession,
} from "./slices/browserSlice";
import { setCookieConsentStatus, setDarkTheme } from "./slices/settingsSlice";
import { requestStorageRecheck } from "./slices/utilitySlice";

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
  editor.dispatch(requestStorageRecheck());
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
  editor.dispatch(requestStorageRecheck());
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
