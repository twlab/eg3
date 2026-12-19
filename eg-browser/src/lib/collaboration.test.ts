import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { call, changeShared, compatible, workspaceView, type SharedState } from "./collaboration";
import { startRoom } from "./liveApi";
import type { LiveView } from "./liveView";

const login = vi.hoisted(() => vi.fn(async () => "current-access-token"));
const account = vi.hoisted(() => vi.fn((): { sub: string } | null => ({ sub: "editor" })));
vi.mock("./accountAuth", () => ({ accessToken: login, getAccount: account }));
vi.mock("./siteConfig", () => ({ siteConfig: { apiUrl: "https://api.example.org", accounts: {}, goLive: true } }));
vi.mock("wuepgg3-track", () => ({}));

const identity = { id: "a".repeat(32), sub: "editor" };
const self = { role: "editor" as const, name: "Guest editor", id: "991f6adc" };
const view: LiveView = { genomeId: "hg38", viewRegion: "chr1:100-200", highlights: [],
  tracks: [{ id: 5, type: "bigwig", name: "Peaks", url: "https://public.example/signal.bw", options: { height: 50 } }] };
const state: SharedState = { role: "editor", view, version: 1, expiresAt: 2000000000, self };
const http = vi.fn();
const reply = (body: unknown, status = 200) => http.mockResolvedValueOnce(Response.json(body, { status }));
const calls = () => http.mock.calls.map(([, options]) => JSON.parse(options.body));

beforeEach(() => {
  account.mockReturnValue({ sub: identity.sub });
  vi.stubGlobal("fetch", http);
});
afterEach(() => {
  vi.unstubAllGlobals();
  http.mockReset();
  vi.clearAllMocks();
});

it("restores haplotype coordinates on shared tracks without adding unrelated metadata", () => {
  const shared = { ...view, tracks: [{ ...view.tracks[0], genome: "HG00438_2" }] };
  expect(workspaceView(shared).tracks[0].metadata).toEqual({ genome: "HG00438_2" });
  expect(workspaceView(view).tracks[0].metadata).toEqual({});
});

it("requires explicit signed-in opt-in and does not send credentials to a guest route", async () => {
  account.mockReturnValueOnce(null);
  await expect(startRoom(view, undefined, true)).rejects.toMatchObject({ status: 401 });
  expect(http).not.toHaveBeenCalled();
  reply({ version: 1, id: identity.id, expiresAt: state.expiresAt, viewerToken: "v".repeat(43) });
  await startRoom(view, identity.sub, true);
  expect(calls()).toEqual([{ view, collaboration: true }]);
  expect(http.mock.calls[0][0]).toBe("https://api.example.org/live");
});

it("uses the viewer key only to request access and omits the private roster from editor state", async () => {
  const viewerToken = "D".repeat(43);
  reply({ ...state, role: "pending", self: { ...self, role: "pending" } });
  reply({ ...state, participants: [{ name: "Host only" }] });
  const waiting = await call(identity, { action: "request", viewerToken, name: self.name });
  expect(waiting).toEqual({ role: "pending", self: { ...self, role: "pending" } });
  expect(await call(identity, { action: "status" })).toEqual(state);
  expect(calls()[1]).toEqual({ action: "status" });
  for (const [url, options] of http.mock.calls) {
    expect(url).toBe("https://api.example.org/live/" + identity.id + "/collaboration");
    expect(options.headers.Authorization).toBe("Bearer current-access-token");
    expect(options.credentials).toBe("omit");
    expect(options.referrerPolicy).toBe("no-referrer");
    expect(options.redirect).toBe("error");
  }
});

it("retains the view on an unchanged revision and rejects stale or duplicated track identities", async () => {
  reply({ ...state, view: undefined });
  const status = { action: "status", since: 1 } as const;
  expect(await call(identity, status, state)).toEqual(state);
  for (const invalid of [{ ...state, view: undefined, version: 2 },
    { ...state, view: { ...view, tracks: [...view.tracks, ...view.tracks] } }]) {
    reply(invalid);
    await expect(call(identity, status, state)).rejects.toThrow("verify");
  }
});

it("retries just the changed field when concurrent edits affect different settings", async () => {
  const latest = { ...view, tracks: [{ ...view.tracks[0], flip: true }] };
  const updated = { ...latest, tracks: [{ ...latest.tracks[0], options: { height: 60 } }] };
  const action = { action: "settings", id: 5, changes: { height: 60 } } as const;
  reply({ version: 2 }, 409);
  reply({ ...state, view: latest, version: 2 });
  reply({ ...state, view: updated, version: 3 });
  const result = await changeShared(identity, view, action, state);
  expect(result.view).toEqual(updated);
  expect(calls()).toEqual([{ ...action, version: 1 }, { action: "status" }, { ...action, version: 2 }]);
});

it("does not overwrite concurrent edits to the same field, moved tracks or removals", async () => {
  const later = { ...view, tracks: [{ ...view.tracks[0], options: { height: 30 } }] };
  reply({ version: 2 }, 409);
  reply({ ...state, view: later, version: 2 });
  await expect(changeShared(identity, view, { action: "settings", id: 5, changes: { height: 40 } }, state))
    .rejects.toMatchObject({ status: 409 });
  expect(http).toHaveBeenCalledTimes(2);
  expect(compatible({ action: "delete", id: 5 }, view, later)).toBe(false);
  expect(compatible({ action: "move", id: 5, before: null }, view, { ...view, tracks: [] })).toBe(false);
});

it("does not replay a possibly committed addition and checks identity across requests", async () => {
  const track = { name: "signal", type: "bigwig", url: "https://public.example/b.bw" };
  http.mockRejectedValueOnce(new Error("offline"));
  await expect(changeShared(identity, view, { action: "add", track }, state)).rejects.toThrow("offline");
  expect(http).toHaveBeenCalledTimes(1);
  reply(state);
  account.mockReturnValueOnce({ sub: "editor" }).mockReturnValueOnce({ sub: "editor" })
    .mockReturnValueOnce({ sub: "other" });
  await expect(call(identity, { action: "status" })).rejects.toMatchObject({ status: 403 });
});

it("creates an isolated workspace at the exact shared coordinate", () => {
  const local = workspaceView(view);
  expect(local.userViewRegion).toBe("chr1:101-200");
  expect(local.tracks[0]).toMatchObject({ id: 5, isSelected: false });
  expect(local.bundleId).toBeNull();
  expect(JSON.stringify(local)).not.toContain(self.id);
});
