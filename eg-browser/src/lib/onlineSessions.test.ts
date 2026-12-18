import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { loadSiteConfig } from "./siteConfig";
import {
  captureSessionLink,
  parseSessionLink,
  readOnline,
  rememberView,
  savedView,
  saveOnline,
  sessionMessage,
  takeSessionLink,
  sessionLink,
} from "./onlineSessions";

const apiUrl = "https://api.example.org/v1";
const origin = "https://mirror.example.org";
const config = { apiUrl, features: { remoteSessions: true } };
const guest = { apiUrl, id: "a".repeat(32), editToken: "R".repeat(43) };
const revision = { version: 1, expiresAt: 2000000000 };
const created = { ...guest, ...revision };
const fragment = "#session=" + guest.id + "." + guest.editToken;
const publicTrack = { name: "signal", type: "bigwig", flip: true };
function local(id: string) {
  return {
    id,
    genomeId: "hg38",
    title: "Test",
    viewRegion: "chr1:100-500",
    tracks: [
      publicTrack,
      { fileObj: { name: "local" } },
      { tracks: [{ files: [{ name: "local" }] }] },
    ],
    bundleId: "legacy",
    customTracksPool: [{ name: "not visible" }],
    editToken: "private",
  } as unknown as BrowserSession;
}
const fetchMock = vi.fn();
const replaceState = vi.fn();
async function configure(value: unknown) {
  fetchMock.mockResolvedValueOnce(Response.json(value));
  await loadSiteConfig();
  fetchMock.mockClear();
}

beforeEach(async () => {
  vi.stubGlobal("window", {
    location: {
      origin,
      pathname: "/browser",
      hash: fragment,
      search: "?unrelated",
    },
    history: { replaceState, state: {} },
  });
  vi.stubGlobal("fetch", fetchMock);
  await configure(config);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("captures the guest fragment once and never copies other URL parameters", () => {
  expect(sessionLink(created)).toBe(origin + "/browser/" + fragment);
  captureSessionLink();
  expect(replaceState).toHaveBeenCalledWith(
    {},
    "",
    origin + "/browser?unrelated",
  );
  expect(parseSessionLink(takeSessionLink()!)).toEqual(guest);
  expect(takeSessionLink()).toBeUndefined();
  expect(() => parseSessionLink(fragment + "&extra=1")).toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects malformed or wrong-site edit tokens before contacting the API", async () => {
  for (const input of [
    { apiUrl: origin },
    { id: "../path" },
    { editToken: "invalid" },
    { editToken: [guest.editToken] },
    { editToken: undefined },
  ]) {
    await expect(
      readOnline({ ...guest, ...input } as typeof guest),
    ).rejects.toThrow(/invalid/);
  }
  expect(fetchMock).not.toHaveBeenCalled();
});

it("rejects a malformed creation response without remembering the link", async () => {
  const session = local("invalid");
  for (const fields of [
    { editToken: undefined },
    { version: 0 },
    { expiresAt: null },
  ]) {
    fetchMock.mockResolvedValueOnce(Response.json({ ...created, ...fields }));
    await expect(saveOnline(session)).rejects.toThrow();
    expect(savedView(session.id)).toBeUndefined();
  }
});

it("sends only visible portable tracks and locks a pending create across panel remounts", async () => {
  const session = local("creating");
  fetchMock.mockResolvedValueOnce(Response.json(created));
  const write = saveOnline(session);
  await expect(saveOnline(session)).rejects.toThrow(/already/);
  await write;
  expect(savedView(session.id)).toEqual(created);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const [url, options] = fetchMock.mock.calls[0];
  expect(url).toBe(apiUrl + "/sessions");
  expect(options).toMatchObject({
    method: "POST",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  expect(options.headers).toEqual({ "Content-Type": "application/json" });
  expect(JSON.parse(options.body).session).toEqual({
    genomeId: "hg38",
    title: "Test",
    viewRegion: session.viewRegion,
    tracks: [publicTrack],
    bundleId: null,
  });
});

it("lets a collaborator update the same link using the edit token only in request headers", async () => {
  fetchMock.mockResolvedValueOnce(Response.json({ ...revision, session: {} }));
  const { saved } = await readOnline(parseSessionLink(fragment));
  const session = local("editing");
  rememberView(session.id, saved);
  fetchMock.mockResolvedValueOnce(Response.json({ ...revision, version: 2 }));
  await saveOnline(session, saved);
  const updated = savedView(session.id)!;
  expect(sessionLink(updated)).toEqual(sessionLink(created));
  expect(updated).toEqual({ ...created, version: 2 });
  for (const [i, method] of ["GET", "PUT"].entries()) {
    const [url, options] = fetchMock.mock.calls[i];
    expect(url).toBe(apiUrl + "/sessions/" + guest.id);
    expect(options.method).toBe(method);
    expect(options.headers.Authorization).toBe("Bearer " + guest.editToken);
    expect(options.body ?? "").not.toContain(guest.editToken);
  }
  expect(JSON.parse(fetchMock.mock.calls[1][1].body).version).toBe(1);
});

it("keeps a stale session intact and lets the collaborator save an independent copy", async () => {
  const session = local("stale");
  rememberView(session.id, created);
  fetchMock.mockResolvedValueOnce(
    new Response("sensitive server message", { status: 409 }),
  );
  await expect(saveOnline(session, created)).rejects.toMatchObject({
    status: 409,
    message: expect.stringMatching(/latest version/),
  });
  const copy = { ...session, id: "copy" };
  const separate = {
    ...created,
    id: "b".repeat(32),
    editToken: "Y".repeat(43),
  };
  fetchMock.mockResolvedValueOnce(Response.json(separate));
  await saveOnline(copy);
  expect(savedView(session.id)).toBe(created);
  expect(savedView(copy.id)).toEqual(separate);
  const [url, options] = fetchMock.mock.calls[1];
  expect(url).toBe(apiUrl + "/sessions");
  expect(options.method).toBe("POST");
  expect(options.headers.Authorization).toBeUndefined();
  expect(options.body).not.toContain(guest.editToken);
});

it("explains expired links without leaking private error details", async () => {
  fetchMock.mockResolvedValueOnce(
    new Response(guest.editToken, { status: 404 }),
  );
  await expect(readOnline(guest)).rejects.toMatchObject({
    status: 404,
    message: expect.stringMatching(/expired/),
  });
  expect(sessionMessage(new Error(guest.editToken))).not.toContain(
    guest.editToken,
  );
});

it("fails closed on static and Firebase mirrors without sending any key", async () => {
  vi.stubEnv("VITE_FIREBASE_KEY", "example");
  vi.stubEnv("VITE_FIREBASE_DATABASE", "https://example.firebaseio.com");
  for (const site of [{}, { ...config, sessionProvider: "firebase" }]) {
    await configure(site);
    expect(() => parseSessionLink(fragment)).toThrow(/disabled/);
    await expect(readOnline(guest)).rejects.toThrow(/disabled/);
    expect(fetchMock).not.toHaveBeenCalled();
  }
});
