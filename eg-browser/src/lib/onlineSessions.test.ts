import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { loadSiteConfig } from "./siteConfig";
import {
  captureViewerLink,
  deleteOnline,
  exportOwnerFile,
  parseViewerLink,
  readOnline,
  readOwnerFile,
  rememberView,
  savedView,
  saveOnline,
  sessionMessage,
  takeViewerLink,
  viewerLink,
} from "./onlineSessions";

const apiUrl = "https://api.example.org/v1";
const origin = "https://mirror.example.org";
const config = { apiUrl, features: { remoteSessions: true } };
const viewer = { apiUrl, id: "a".repeat(32), readToken: "R".repeat(43) };
const owner = { ...viewer, ownerToken: "W".repeat(43) };
const revision = { version: 1, expiresAt: 2000000000 };
const created = { ...owner, ...revision };
const fragment = "#session=" + viewer.id + "." + viewer.readToken;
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
    ownerToken: "private",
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

it("captures the viewer fragment once and never copies the query or owner key", () => {
  expect(viewerLink(created)).toBe(origin + "/browser/" + fragment);
  captureViewerLink();
  expect(replaceState).toHaveBeenCalledWith({}, "", "/browser?unrelated");
  expect(parseViewerLink(takeViewerLink()!)).toEqual(viewer);
  expect(takeViewerLink()).toBeUndefined();
  expect(() => parseViewerLink(fragment + "&extra=1")).toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("exports portable owner keys only for this API and validates the owner role", async () => {
  const file = exportOwnerFile(created);
  expect(readOwnerFile(file)).toEqual(owner);
  for (const bad of [
    { format: "other" },
    { apiUrl: origin },
    { id: "../path" },
    { ownerToken: viewer.readToken },
    { ownerToken: [owner.ownerToken] },
    { readToken: undefined },
  ]) {
    expect(() =>
      readOwnerFile(JSON.stringify({ ...JSON.parse(file), ...bad })),
    ).toThrow();
  }
  expect(() => readOwnerFile("not json")).toThrow();
  expect(fetchMock).not.toHaveBeenCalled();
  fetchMock.mockResolvedValueOnce(
    Response.json({ ...revision, access: "viewer" }),
  );
  await expect(readOnline(owner)).rejects.toThrow(/access/);
  fetchMock.mockResolvedValueOnce(
    Response.json({ ...revision, access: "owner", session: {} }),
  );
  expect((await readOnline(readOwnerFile(file))).saved).toEqual(created);
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe(
    "Bearer " + owner.ownerToken,
  );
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

it("reads through bearer headers and lets a viewer save only an independent copy", async () => {
  fetchMock.mockResolvedValueOnce(
    Response.json({ access: "viewer", ...revision, session: {} }),
  );
  const { saved } = await readOnline(viewer);
  const session = local("copy");
  rememberView(session.id, saved);
  expect(fetchMock).toHaveBeenCalledWith(
    apiUrl + "/sessions/" + viewer.id,
    expect.objectContaining({
      method: "GET",
      headers: { Authorization: "Bearer " + viewer.readToken },
    }),
  );
  expect(() => exportOwnerFile(saved)).toThrow();
  await expect(deleteOnline(saved)).rejects.toThrow(/owner/);
  expect(fetchMock).toHaveBeenCalledTimes(1);
  const copy = { ...created, id: "b".repeat(32) };
  fetchMock.mockResolvedValueOnce(Response.json(copy));
  await saveOnline(session, saved);
  expect(fetchMock.mock.calls[1][1].method).toBe("POST");
  expect(fetchMock.mock.calls[1][1].headers.Authorization).toBeUndefined();
  expect(savedView(session.id)).toEqual(copy);
});

it("preserves the old version on conflict, updates a stable link and revokes local keys on deletion", async () => {
  const session = local("editing");
  rememberView(session.id, created);
  rememberView("reading", { ...viewer, ...revision });
  fetchMock.mockResolvedValueOnce(
    new Response("sensitive server message", { status: 409 }),
  );
  await expect(saveOnline(session, created)).rejects.toThrow(/latest version/);
  expect(savedView(session.id)).toBe(created);
  fetchMock.mockResolvedValueOnce(Response.json({ ...revision, version: 2 }));
  await saveOnline(session, created);
  const updated = savedView(session.id)!;
  expect(viewerLink(updated)).toEqual(viewerLink(created));
  fetchMock.mockResolvedValueOnce(Response.json({ deleted: true }));
  await deleteOnline(updated);
  expect(savedView(session.id)).toBeUndefined();
  expect(savedView("reading")).toBeUndefined();
  for (const [i, method] of ["PUT", "PUT", "DELETE"].entries()) {
    const [url, options] = fetchMock.mock.calls[i];
    expect(url).toBe(apiUrl + "/sessions/" + viewer.id);
    expect(options.method).toBe(method);
    expect(options.headers.Authorization).toBe("Bearer " + owner.ownerToken);
    expect(JSON.parse(options.body).version).toBe(method === "PUT" ? 1 : 2);
    expect(options.body).not.toContain(owner.ownerToken);
    expect(options.body).not.toContain(viewer.readToken);
  }
});

it("fails closed on static and Firebase mirrors without sending any key", async () => {
  vi.stubEnv("VITE_FIREBASE_KEY", "example");
  vi.stubEnv("VITE_FIREBASE_DATABASE", "https://example.firebaseio.com");
  for (const site of [{}, { ...config, sessionProvider: "firebase" }]) {
    await configure(site);
    expect(() => parseViewerLink(fragment)).toThrow(/disabled/);
    await expect(readOnline(owner)).rejects.toThrow(/disabled/);
    expect(fetchMock).not.toHaveBeenCalled();
  }
  expect(sessionMessage(new Error(owner.ownerToken))).not.toContain(
    owner.ownerToken,
  );
});
