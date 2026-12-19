import { renderToStaticMarkup } from "react-dom/server";
import { Provider, useStore } from "react-redux";
import { afterEach, expect, it, vi } from "vitest";
import AppProvider from "./AppProvider";
import { clearAllStoreCaches, getOrCreateStore, type AppStore, type StoreConfig } from "./createStore";
import { createSession, selectCurrentSession, updateCurrentSession } from "./slices/browserSlice";
import { useSessionData } from "../hooks/useSessionData";

vi.mock("wuepgg3-track", () => ({
  generateUUID: () => "session",
  TOGGLE_TOOLS: new Set(),
  ACTION_TOOLS: new Set(),
}));

afterEach(() => {
  clearAllStoreCaches();
  vi.unstubAllGlobals();
});

function mount(storeConfig?: StoreConfig) {
  let store!: AppStore;
  function Capture() {
    store = useStore() as AppStore;
    return null;
  }
  renderToStaticMarkup(<AppProvider storeConfig={storeConfig}><Capture /></AppProvider>);
  return store;
}

const open = () => createSession({
  genome: { id: "hg38", name: "hg38", chromosomes: [] },
  viewRegion: "chr17:7660000-7690000",
});

it("keeps anonymous embeds independent with no persisted state", () => {
  const left = mount();
  const right = mount();
  left.dispatch(open());
  expect(selectCurrentSession(left.getState())?.genomeId).toBe("hg38");
  expect(selectCurrentSession(right.getState())).toBeNull();
  expect(mount()).not.toBe(left);
  expect(left.getState()).not.toHaveProperty("_persist");
});

it("shares an explicitly named store without implicitly enabling persistence", () => {
  const left = mount({ storeId: "panel" });
  expect(mount({ storeId: "panel", enablePersistence: false })).toBe(left);
  expect(mount({ storeId: "other" })).not.toBe(left);
  expect(left.getState()).not.toHaveProperty("_persist");
});

it("opts into a separate persistence key while keeping the website's existing key", async () => {
  const storage = { getItem: vi.fn(), setItem: vi.fn(), removeItem: vi.fn() };
  vi.stubGlobal("self", { localStorage: storage });
  vi.stubGlobal("sessionStorage", storage);
  mount();
  expect(storage.setItem).not.toHaveBeenCalled();
  mount({ enablePersistence: true });
  mount({ storeId: "root", enablePersistence: true });
  expect(storage.getItem).toHaveBeenCalledWith("persist:eg3-embed");
  expect(storage.getItem).toHaveBeenCalledWith("persist:root");
  for (const storeId of ["eg3-embed", "root"]) {
    const { persistor } = getOrCreateStore({ storeId });
    persistor?.pause();
    await persistor?.flush();
  }
});

it("reports the effective initial region and the latest user selection", () => {
  const store = mount();
  function Read() {
    const data = useSessionData();
    return <>{data?.genomeName} {data?.viewRegion}</>;
  }
  const view = () => renderToStaticMarkup(<Provider store={store}><Read /></Provider>);
  store.dispatch(open());
  expect(view()).toBe("hg38 chr17:7660000-7690000");
  store.dispatch(updateCurrentSession({ userViewRegion: "chr7:1-250" }));
  expect(view()).toBe("hg38 chr7:1-250");
});
