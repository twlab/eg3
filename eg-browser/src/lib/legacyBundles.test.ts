import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { AppDispatch, RootState } from "./redux/createStore";
import { loadSiteConfig, parseSiteConfig, siteConfig } from "./siteConfig";
import { captureLegacyBundle, chooseLegacyView, legacyChoices, openLegacyBundle, takeLegacyBundle } from "./legacyBundles";
import { savedView, saveOnline } from "./onlineSessions";
import { accountView } from "./accountSessions";
import { deleteBundleSession, saveBundle } from "./sessionBundles";

const { custom, convert } = vi.hoisted(() => ({
  custom: vi.fn(),
  convert: vi.fn(view => ({ ...view, id: crypto.randomUUID() })),
}));
vi.mock("wuepgg3-track", () => ({
  getGenomeConfig: (genome: string) => genome === "hg38" ? {
    genome: {}, navContext: { parse: () => ({}) },
  } : null,
  GenomeHubManager: { getInstance: () => ({ getGenomeById: custom }) },
}));
vi.mock("./redux/thunk/session", () => ({ convertSession: convert }));
vi.mock("./redux/slices/browserSlice", () => ({
  selectCurrentSessionId: () => active,
  selectSessionById: (_: unknown, id: string) => sessions.get(id),
  upsertSession: (payload: unknown) => ({ type: "upsert", payload }),
  setCurrentSession: (payload: string) => ({ type: "select", payload }),
}));
vi.mock("./redux/slices/utilitySlice", () => ({ showNotice: (payload: unknown) => ({ type: "notice", payload }) }));

const apiUrl = "https://api.example.org";
const databaseUrl = "https://archive.firebaseio.com";
const legacyBundles = { databaseUrl, readUntil: "2028-01-01" };
const config = { apiUrl, features: { remoteSessions: true }, legacyBundles };
const id = "old-Bundle_1";
const state = { genomeName: "hg38", bundleId: id, tracks: [{ type: "ruler" }], viewRegion: "chr1:1-500" };
const entries = { a: { label: "First", state }, b: { label: "Second", state } };
const response = { currentId: "b", sessionsInBundle: entries };
const sessions = new Map();
let active = "";
const dispatch = vi.fn(({ type, payload }) => {
  if (type === "upsert") sessions.set(payload.id, payload);
  if (type === "select") active = payload;
});
const getState = () => ({} as RootState);
const send = dispatch as unknown as AppDispatch;
const open = (key = id) => openLegacyBundle(send, getState, key);
const fetchMock = vi.fn();

beforeEach(async () => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-12-31T23:59:59Z"));
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockResolvedValueOnce(Response.json(config));
  await loadSiteConfig();
  fetchMock.mockClear();
  active = "";
});
afterEach(() => {
  vi.useRealTimers();
  sessions.clear();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("enables reads only with an explicit API configuration, valid Firebase origin and calendar date", () => {
  expect(parseSiteConfig(config, false).legacyBundles).toEqual(legacyBundles);
  const regional = "https://example.europe-west1.firebasedatabase.app";
  expect(parseSiteConfig({ ...config, legacyBundles: { ...legacyBundles, databaseUrl: regional + "/" } }, false)
    .legacyBundles?.databaseUrl).toBe(regional);
  for (const invalid of [
    null, true, { databaseUrl }, { readUntil: "2028-01-01" },
    ...["2027-02-29", "2028-01", "2028-01-01T00:00", "never"].map(readUntil => ({ databaseUrl, readUntil })),
    ...["http://archive.firebaseio.com", "https://a:secret@archive.firebaseio.com",
      "https://archive.firebaseio.com.evil.com", databaseUrl + "/path",
      databaseUrl + "?auth=x", databaseUrl + "#suffix"].map(url => ({ ...legacyBundles, databaseUrl: url })),
  ]) {
    expect(parseSiteConfig({ ...config, legacyBundles: invalid }, true))
      .toMatchObject({ legacyBundles: null, sessionProvider: "api" });
  }
  expect(parseSiteConfig({ ...config, sessionProvider: "firebase" }, true))
    .toMatchObject({ sessionProvider: "firebase", legacyBundles: null });
  expect(parseSiteConfig({ ...config, features: {} }, true).legacyBundles).toBeNull();
});

it("consumes either old query once and strips competing parameters before analytics and reload", async () => {
  for (const query of ["bundle", "bundleId"]) {
    const replaceState = vi.fn();
    vi.stubGlobal("window", {
      location: { search: `?genome=mm10&${query}=${id}`, pathname: "/browser/", hash: "" },
      history: { state: null, replaceState },
    });
    captureLegacyBundle();
    expect(takeLegacyBundle()).toBe(id);
    expect(takeLegacyBundle()).toBeUndefined();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/browser/");
  }
  window.location.search = "?bundle=one&bundleId=two";
  captureLegacyBundle();
  await expect(open(takeLegacyBundle())).rejects.toThrow(/Invalid/);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("opens only requested views locally from one read, then creates a new AWS session on explicit save", async () => {
  fetchMock.mockResolvedValueOnce(Response.json(response));
  await open();
  expect(fetchMock).toHaveBeenCalledExactlyOnceWith(databaseUrl + "/sessions/" + id + ".json", {
    method: "GET", credentials: "omit", cache: "no-store", redirect: "error",
    referrerPolicy: "no-referrer", signal: expect.any(AbortSignal),
  });
  const selected = active;
  expect(sessions.size).toBe(1);
  expect(sessions.get(active)).toMatchObject({ title: "Second", bundleId: null });
  expect(savedView(active)).toBeUndefined();
  expect(accountView(active)).toBeUndefined();
  expect(JSON.stringify(dispatch.mock.calls)).not.toContain(id);
  expect(legacyChoices(active)).toEqual({ index: 1, labels: ["First", "Second"] });
  sessions.get(active).title = "Local change";
  await chooseLegacyView(send, getState, 0);
  expect(sessions.get(active).title).toBe("First");
  await chooseLegacyView(send, getState, 1);
  expect(active).toBe(selected);
  expect(sessions.get(active).title).toBe("Local change");
  expect(sessions.size).toBe(2);
  await expect(saveBundle(id, {})).rejects.toThrow(/disabled/);
  await expect(deleteBundleSession(id, "a")).rejects.toThrow(/disabled/);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  fetchMock.mockResolvedValueOnce(Response.json({
    id: "a".repeat(32), editToken: "t".repeat(43), version: 1, expiresAt: 2000000000,
  }));
  await saveOnline(sessions.get(active));
  expect(fetchMock).toHaveBeenLastCalledWith(apiUrl + "/sessions", expect.objectContaining({ method: "POST" }));
  expect(fetchMock.mock.calls[1][1].body).not.toContain(id);
});

it("checks paths and the cutoff again on every lookup and never tries the other provider", async () => {
  for (const bad of ["", "a/b", "..", "a%2fb", "x.json", "x?auth=a", "x#key", "x".repeat(129)]) {
    await expect(open(bad)).rejects.toThrow(/Invalid/);
  }
  vi.setSystemTime(new Date("2028-01-01T00:00:00Z"));
  await expect(open()).rejects.toThrow(/ended/);
  expect(fetchMock).not.toHaveBeenCalled();
  expect(siteConfig.sessionProvider).toBe("api");
});

it("keeps the active session for missing, denied, malformed and timed out bundles", async () => {
  active = "untouched";
  for (const result of [
    Response.json(null), Response.json({ sessionsInBundle: {} }), new Response("bad"),
    new Response("private", { status: 403 }), new Error("timeout"),
  ]) {
    if (result instanceof Error) fetchMock.mockRejectedValueOnce(result);
    else fetchMock.mockResolvedValueOnce(result);
    await expect(open()).rejects.toThrow(/Could not load/);
    expect(active).toBe("untouched");
  }
  expect(fetchMock).toHaveBeenCalledTimes(5);
  expect(dispatch).not.toHaveBeenCalled();
});

it("falls back to a readable entry and prevents a remote custom genome installation", async () => {
  const unsupported = { state: { ...state, genomeName: "other", customGenome: true, chromosomes: [{ name: "chr1", length: 1000 }] } };
  custom.mockRejectedValue(new Error("unavailable"));
  fetchMock.mockResolvedValueOnce(Response.json({ ...response, sessionsInBundle: { a: entries.a, b: unsupported } }));
  await open();
  expect(sessions.get(active).title).toBe("First");
  await expect(chooseLegacyView(send, getState, 1)).rejects.toThrow(/genome/);
  expect(convert).toHaveBeenCalledTimes(1);
  expect(sessions.get(active).title).toBe("First");
});

it("ignores late legacy responses after a session switch or the deadline", async () => {
  fetchMock.mockResolvedValueOnce(Response.json(response));
  const slow = open();
  active = "newer";
  await slow;
  fetchMock.mockResolvedValueOnce(Response.json(response));
  const expiring = open();
  vi.setSystemTime(new Date("2028-01-01T00:00:00Z"));
  await expect(expiring).rejects.toThrow(/ended/);
  expect(dispatch).not.toHaveBeenCalled();
});
