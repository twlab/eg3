import { afterEach, beforeEach, expect, it, vi } from "vitest";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { loadSiteConfig } from "./siteConfig";
import { captureSessionLink, takeSessionLink } from "./onlineSessions";
import {
  accountView,
  changeSharing,
  issuedLink,
  listSessions,
  loadAccountSession,
  parseSharedLink,
  rememberAccountView,
  removeAccountSession,
  saveAccountSession,
  savePrivateCopy,
} from "./accountSessions";

const auth = vi.hoisted(() => ({
  user: null as { sub: string } | null,
  notify: () => {},
  accessToken: vi.fn(async () => "access-fixture"),
}));
vi.mock("./accountAuth", () => ({
  getAccount: () => auth.user,
  subscribeAccount: (cb: () => void) => {
    auth.notify = cb;
  },
  accessToken: auth.accessToken,
}));
const apiUrl = "https://api.example.org";
const config = {
  apiUrl,
  features: { remoteSessions: true, accounts: true },
  accounts: {
    issuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_Example",
    domain: "https://eg3.auth.us-east-1.amazoncognito.com",
    clientId: "test",
  },
};
const meta = {
  id: "a".repeat(32),
  title: "Private view",
  genomeId: "hg38",
  version: 1,
  expiresAt: 2000000000,
  access: "private" as const,
};
const session = {
  id: "local",
  title: meta.title,
  genomeId: "hg38",
  bundleId: "legacy",
  tracks: [{ type: "ruler" }, { fileObj: { name: "local" } }],
} as unknown as BrowserSession;
const shareToken = "S".repeat(43);
const fragment = "#shared=" + meta.id + "." + shareToken;
const origin = "https://mirror.example.org";
const http = vi.fn();
const reply = (data: unknown) =>
  http.mockResolvedValueOnce(Response.json(data));

beforeEach(async () => {
  vi.stubGlobal("window", {
    location: { origin, pathname: "/browser/", search: "", hash: fragment },
    history: { replaceState: vi.fn() },
  });
  vi.stubGlobal("fetch", http);
  reply(config);
  await loadSiteConfig();
  http.mockClear();
  auth.user = { sub: "owner-fixture" };
  auth.notify();
});
afterEach(() => {
  auth.user = null;
  auth.notify();
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it("authenticates owner actions without putting ownership, local tracks or tokens in the view", async () => {
  reply(meta);
  const saved = await saveAccountSession(session);
  expect(saved.access).toBe("private");
  const [url, options] = http.mock.calls[0];
  expect(url).toBe(apiUrl + "/me/sessions");
  expect(options).toMatchObject({
    method: "POST",
    headers: { Authorization: "Bearer access-fixture" },
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    referrerPolicy: "no-referrer",
  });
  expect(JSON.parse(options.body)).toEqual({
    session: {
      title: session.title,
      genomeId: "hg38",
      tracks: [{ type: "ruler" }],
      bundleId: null,
    },
  });
  reply({ sessions: [{ ...meta, ownerSub: "secret", shareToken }] });
  expect(await listSessions()).toEqual([meta]);
  reply({ ...meta, version: 2, expiresAt: meta.expiresAt + 300 });
  await saveAccountSession(session, saved);
  expect(accountView(session.id)?.expiresAt).toBe(meta.expiresAt + 300);
  expect(JSON.parse(http.mock.calls[2][1].body).version).toBe(1);
});

it("rotates and revokes sharing without advancing stale copies past someone else's changes", async () => {
  const owner = { ...meta, owner: auth.user!.sub };
  rememberAccountView(session.id, owner);
  const view = { ...meta, version: 2, access: "view" as const };
  reply({ ...view, shareToken });
  await changeSharing(meta, "view");
  expect(issuedLink(view)).toBe(origin + "/browser/" + fragment);
  expect(accountView(session.id)).toEqual({ ...view, owner: owner.owner });
  const editor = { ...meta, version: 3, access: "edit" as const };
  reply({ ...editor, shareToken: "T".repeat(43) });
  await changeSharing(view, "edit");
  expect(issuedLink(editor)).toContain("T".repeat(43));
  expect(issuedLink(view)).toBeUndefined();
  expect(issuedLink({ ...editor, version: 2 })).toBeUndefined();
  reply({ ...meta, version: 5 });
  await changeSharing({ ...editor, version: 4 }, "private");
  expect(issuedLink({ ...meta, version: 5, access: "edit" })).toBeUndefined();
  expect(accountView(session.id)?.version).toBe(3);
  expect(http.mock.calls[2][0]).toBe(
    apiUrl + "/me/sessions/" + meta.id + "/sharing",
  );
  expect(JSON.parse(http.mock.calls[2][1].body)).toEqual({
    version: 4,
    access: "private",
  });
  reply({ deleted: true });
  await removeAccountSession({ ...meta, version: 5 });
  expect(accountView(session.id)).toBeUndefined();
  expect(http.mock.calls[3][1]).toMatchObject({
    method: "DELETE",
    body: '{"version":5}',
  });
});

it("never uses an owner JWT to open a sharing link, even when signed in", async () => {
  captureSessionLink();
  expect(window.history.replaceState).toHaveBeenCalledWith(
    undefined,
    "",
    origin + "/browser/",
  );
  const key = parseSharedLink(takeSessionLink()!);
  expect(() => parseSharedLink(fragment + "?extra")).toThrow();
  reply({ ...meta, access: "view", session });
  const { saved } = await loadAccountSession(key);
  rememberAccountView("view", saved);
  await expect(
    saveAccountSession({ ...session, id: "view" }, saved),
  ).rejects.toThrow(/viewing/);
  expect(http).toHaveBeenCalledTimes(1);
  auth.user = null;
  auth.notify();
  reply({ ...meta, access: "edit", session });
  const editor = (await loadAccountSession(key)).saved;
  rememberAccountView("edit", editor);
  reply({ ...meta, access: "edit", version: 2 });
  await saveAccountSession({ ...session, id: "edit" }, editor);
  for (const [url, options] of http.mock.calls) {
    expect(url).toBe(apiUrl + "/shared/" + meta.id);
    expect(options.headers.Authorization).toBe("Bearer " + shareToken);
    expect(options.body || "").not.toContain(shareToken);
  }
  expect(auth.accessToken).not.toHaveBeenCalled();
});

it("rejects conflicts and drops owner and link state on sign-out, including late responses", async () => {
  reply(meta);
  await saveAccountSession(session);
  reply({ ...meta, version: 2, access: "view", shareToken });
  await changeSharing(meta, "view");
  http.mockResolvedValueOnce(new Response("secret", { status: 409 }));
  await expect(
    saveAccountSession(session, accountView(session.id)),
  ).rejects.toMatchObject({ status: 409 });
  expect(accountView(session.id)?.version).toBe(2);
  let complete!: (res: Response) => void;
  http.mockImplementationOnce(
    () =>
      new Promise<Response>((resolve) => {
        complete = resolve;
      }),
  );
  const operation = listSessions();
  await vi.waitFor(() => expect(complete).toBeDefined());
  auth.user = null;
  auth.notify();
  complete(Response.json({ sessions: [meta] }));
  await expect(operation).rejects.toThrow(/Sign in/);
  expect(accountView(session.id)).toBeUndefined();
  expect(issuedLink({ ...meta, version: 2, access: "view" })).toBeUndefined();
  await expect(listSessions()).rejects.toThrow(/Sign in/);
});

it("ignores account links on guest-only mirrors and prevents cross-account uploads", async () => {
  await expect(
    loadAccountSession({ id: meta.id, owner: "other" }),
  ).rejects.toThrow();
  expect(http).not.toHaveBeenCalled();
  reply({ apiUrl, features: { remoteSessions: true } });
  await loadSiteConfig();
  await expect(loadAccountSession(parseSharedLink(fragment))).rejects.toThrow(
    /disabled/,
  );
  expect(http).toHaveBeenCalledTimes(1);
});

it("restores only the owner's last local version and never stores sharing secrets", async () => {
  const storage = new Map<string, string>();
  Object.assign(window, {
    isSecureContext: true,
    sessionStorage: {
      setItem: (key: string, value: string) => storage.set(key, value),
      getItem: (key: string) => storage.get(key),
    },
  });
  reply({ ...config, accounts: { ...config.accounts, persistSignIn: true } });
  await loadSiteConfig();
  const owner = auth.user!;
  rememberAccountView(session.id, { ...meta, owner: owner.sub });
  rememberAccountView("shared", { ...meta, access: "edit", shareToken });
  reply({ ...meta, access: "edit", shareToken, version: 2 });
  await changeSharing(meta, "edit");
  const dump = JSON.stringify([...storage]);
  expect(dump).not.toContain(shareToken);
  expect(dump).not.toContain("access-fixture");
  expect(dump).not.toContain(meta.title);
  auth.user = null;
  auth.notify();
  expect(accountView(session.id)).toBeUndefined();
  auth.user = { sub: "somebody-else" };
  auth.notify();
  expect(accountView(session.id)).toBeUndefined();
  auth.user = owner;
  auth.notify();
  const restored = accountView(session.id);
  expect(restored).toMatchObject({ owner: owner.sub, id: meta.id, version: 2 });
  expect(issuedLink(restored!)).toBeUndefined();
  reply({ sessions: [{ ...meta, version: 3 }] });
  await listSessions();
  http.mockResolvedValueOnce(new Response(null, { status: 409 }));
  await expect(saveAccountSession(session, restored)).rejects.toThrow(/online version changed/);
  const [url, options] = http.mock.calls.at(-1)!;
  expect(url).toBe(apiUrl + "/me/sessions/" + meta.id);
  expect(options.method).toBe("PUT");
  expect(JSON.parse(options.body).version).toBe(2);
  reply({ deleted: true });
  await removeAccountSession({ ...meta, version: 3 });
  expect(JSON.stringify([...storage])).not.toContain(meta.id);
});

it("saves a collaboration as a new private session without changing any local association", async () => {
  const temporary = { ...session, id: "collaboration" };
  reply(meta);
  await savePrivateCopy(temporary, "owner-fixture");
  expect(http.mock.calls[0][0]).toBe(apiUrl + "/me/sessions");
  expect(http.mock.calls[0][1].method).toBe("POST");
  expect(accountView(temporary.id)).toBeUndefined();
  await expect(savePrivateCopy(temporary, "different")).rejects.toThrow("owns");
  expect(http).toHaveBeenCalledTimes(1);
});
