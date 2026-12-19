import { renderToStaticMarkup } from "react-dom/server";
import { Provider } from "react-redux";
import { afterEach, expect, it, vi } from "vitest";
import { createAppStore } from "../../lib/redux/createStore";
import { selectCookieConsentStatus, setCookieConsentStatus } from "../../lib/redux/slices/settingsSlice";
import GoogleAnalytics from "./GoogleAnalytics";

vi.mock("wuepgg3-track", () => ({
  generateUUID: () => "session",
  TOGGLE_TOOLS: new Set(),
  ACTION_TOOLS: new Set(),
}));

// Static rendering skips effects. Run the mount callback against the fake document.
vi.mock("react", async importOriginal => ({
  ...await importOriginal<typeof import("react")>(),
  useEffect: (effect: () => void) => effect(),
}));

afterEach(() => { vi.unstubAllGlobals(); });

function site(url = "https://epigenomegateway.wustl.edu/browser/") {
  const scripts: HTMLScriptElement[] = [];
  vi.stubGlobal("window", { location: new URL(url) });
  vi.stubGlobal("document", {
    getElementById: (id: string) => scripts.find(script => script.id === id),
    createElement: () => ({}),
    head: { appendChild: (script: HTMLScriptElement) => scripts.push(script) },
  });
  const { store } = createAppStore({ enablePersistence: false });
  const render = () => renderToStaticMarkup(<Provider store={store}><GoogleAnalytics /></Provider>);
  return { scripts, store, render };
}

it("offers both choices on WashU and makes no analytics request while pending or declined", () => {
  const { scripts, store, render } = site();
  const prompt = render();
  expect(prompt).toContain("Google Analytics cookies");
  expect(prompt).toContain("Accept");
  expect(prompt).toContain("Decline");
  store.dispatch(setCookieConsentStatus("denied"));
  expect(render()).toBe("");
  expect(scripts).toHaveLength(0);
  expect(window.dataLayer).toBeUndefined();
});

it("loads analytics once after consent even when the browser remounts", () => {
  const { scripts, store, render } = site();
  store.dispatch(setCookieConsentStatus("granted"));
  expect(render()).toBe("");
  expect(render()).toBe("");
  expect(scripts).toHaveLength(1);
  expect(scripts[0].src).toMatch(/^https:\/\/www\.googletagmanager\.com\/gtag\/js\?id=G-/);
  const commands = window.dataLayer.map(args => Array.from(args as IArguments));
  expect(commands.filter(([name]) => name === "config")).toEqual([["config", "G-KSVNDZFZSM"]]);
});

it("keeps the prompt and analytics off mirrors, including after a saved grant", () => {
  const { scripts, store, render } = site("https://mirror.example/browser/");
  expect(render()).toBe("");
  store.dispatch(setCookieConsentStatus("granted"));
  expect(render()).toBe("");
  expect(scripts).toHaveLength(0);
  expect(window.dataLayer).toBeUndefined();
});

it.each(["granted", "denied"] as const)("remembers a %s choice across a site reload", async status => {
  const entries = new Map<string, string>();
  const storage = {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => entries.set(key, value),
    removeItem: (key: string) => entries.delete(key),
  };
  vi.stubGlobal("self", { localStorage: storage });
  vi.stubGlobal("sessionStorage", storage);
  const open = async () => {
    const { store, persistor } = createAppStore({ storeId: "root", enablePersistence: true });
    await vi.waitFor(() => expect(persistor?.getState().bootstrapped).toBe(true));
    return { store, persistor };
  };
  const first = await open();
  first.store.dispatch(setCookieConsentStatus(status));
  await first.persistor?.flush();
  first.persistor?.pause();
  const next = await open();
  expect(selectCookieConsentStatus(next.store.getState())).toBe(status);
  next.persistor?.pause();
  await next.persistor?.flush();
});
