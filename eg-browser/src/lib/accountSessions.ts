import { accessToken, getAccount, subscribeAccount } from "./accountAuth";
import { persistentSignInEnabled } from "./cookieSession";
import { SessionError } from "./onlineSessions";
import type { BrowserSession } from "./redux/slices/browserSlice";
import { shareableView } from "./shareableView";
import { siteConfig } from "./siteConfig";

export type Sharing = "private" | "view" | "edit";
export interface SessionInfo {
  id: string;
  title: string;
  genomeId: string;
  access: Sharing;
  version: number;
  expiresAt: number;
}

type Source = { owner: string } | { shareToken: string };
export type AccountView = SessionInfo & Source;

// Remote associations and links are never part of the browser's persisted
// session, JSON exports, analytics or the regular Share workflow.
const views = new Map<string, AccountView>();
const links = new Map<
  string,
  { access: Sharing; version: number; url: string }
>();
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((callback) => callback());
export function subscribeSessions(callback: () => void) {
  listeners.add(callback);
  return () => {
    listeners.delete(callback);
  };
}
export function accountView(localId: string) {
  return views.get(localId);
}

let identity = getAccount()?.sub;
subscribeAccount(() => {
  const next = getAccount()?.sub;
  if (next === identity) return;
  identity = next;
  links.clear();
  for (const [id, view] of views) {
    if ("owner" in view) views.delete(id);
  }
  restoreVersions();
  notify();
});

const idPattern = /^[0-9a-f]{32}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
function checkId(id: string) {
  if (typeof id !== "string" || !idPattern.test(id))
    throw new SessionError("Invalid session ID.");
}
export function parseSharedLink(hash: string) {
  const match = /^#shared=([0-9a-f]{32})\.([A-Za-z0-9_-]{43})$/.exec(hash);
  if (!match)
    throw new SessionError("This sharing link is incomplete or invalid.");
  return { id: match[1], shareToken: match[2] };
}

function shareLink(id: string, token: string) {
  if (typeof token !== "string" || !tokenPattern.test(token))
    throw new SessionError("Invalid sharing link.");
  const url = new URL(window.location.origin + window.location.pathname);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  url.hash = `shared=${id}.${token}`;
  return url.href;
}

export function issuedLink(session: SessionInfo) {
  const link = links.get(session.id);
  // An older local copy may still say "View link" after the owner created
  // an edit link from a newer copy. Never show the new URL under that label.
  if (link && link.access === session.access && link.version <= session.version)
    return link.url;
}
function ownerId() {
  const account = getAccount();
  if (!account)
    throw new SessionError("Sign in again to access your sessions.");
  return account.sub;
}
function assertCurrent(source: Source) {
  if ("owner" in source && ownerId() !== source.owner) {
    throw new SessionError("Sign in to the account that owns this session.");
  }
}

async function request(
  source: Source,
  method: "GET" | "POST" | "PUT" | "DELETE",
  id?: string,
  body?: unknown,
  sharing = false,
) {
  const { apiUrl, accounts } = siteConfig;
  if (!accounts || !apiUrl) {
    throw new SessionError(
      "Account sessions are disabled here. Open the link on the original site.",
    );
  }
  if (id !== undefined) checkId(id);
  const shared = "shareToken" in source;
  if (
    shared &&
    (!id ||
      typeof source.shareToken !== "string" ||
      !tokenPattern.test(source.shareToken) ||
      (method !== "GET" && method !== "PUT") ||
      sharing)
  ) {
    throw new SessionError("Invalid sharing link.");
  }
  assertCurrent(source);
  const token = shared ? source.shareToken : await accessToken();
  assertCurrent(source);
  const path =
    (shared ? "/shared" : "/me/sessions") +
    (id ? "/" + id : "") +
    (sharing ? "/sharing" : "");
  const res = await fetch(apiUrl + path, {
    method,
    headers: {
      Authorization: "Bearer " + token,
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    referrerPolicy: "no-referrer",
    redirect: "error",
    credentials: "omit",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) {
    const messages: Record<number, string> = {
      400: "Check the session name and track settings and try again.",
      401: "Your sign-in has expired. Sign in again.",
      403: "You don’t have permission to change this session.",
      404: "This session or link is no longer available. It may have expired or been revoked.",
      409: "The online version changed. Open the latest version before updating. Your local changes are still here.",
      413: "This view exceeds the 2 MiB limit. Download a session file instead.",
      429: "The session service is busy or has reached its daily limit. Try again later.",
    };
    throw new SessionError(
      messages[res.status] ||
        "The session service is unavailable. Please try again.",
      res.status,
    );
  }
  const data = await res.json();
  assertCurrent(source);
  return data;
}

function info(data: SessionInfo, expectedId?: string): SessionInfo {
  const { id, title, genomeId, access, version, expiresAt } = data;
  checkId(id);
  if (
    (expectedId && expectedId !== id) ||
    typeof title !== "string" ||
    typeof genomeId !== "string" ||
    !["private", "view", "edit"].includes(access) ||
    !Number.isSafeInteger(version) ||
    version < 1 ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= 0
  )
    throw new SessionError("Invalid session response.");
  return { id, title, genomeId, access, version, expiresAt };
}

// Save just the version the user actually opened in this tab. Never
// re-fetch it on reload: an intervening edit must still produce a 409.
// No titles, view data, share links or credentials belong in this index.
function indexKey() {
  return "eg3:owned:" + siteConfig.apiUrl + ":" + siteConfig.accounts?.clientId;
}

function rememberVersions() {
  if (!identity || !persistentSignInEnabled()) return;
  const entries = [];
  for (const [localId, saved] of views) {
    if (!("owner" in saved) || saved.owner !== identity) continue;
    const { id, version, genomeId, expiresAt, access } = saved;
    entries.push({ localId, id, version, genomeId, expiresAt, access });
  }
  try {
    window.sessionStorage.setItem(
      indexKey(),
      JSON.stringify({ owner: identity, entries }),
    );
  } catch {
    // Storage may be unavailable. Leave this page's associations intact.
  }
}

function restoreVersions() {
  if (!identity || !persistentSignInEnabled()) return;
  try {
    const index = JSON.parse(window.sessionStorage.getItem(indexKey()) || "null");
    if (index?.owner !== identity || !Array.isArray(index.entries)) return;
    for (const entry of index.entries) {
      if (typeof entry?.localId !== "string" || views.has(entry.localId)) continue;
      const saved = info({ ...entry, title: "" });
      if (saved.expiresAt > Date.now() / 1000)
        views.set(entry.localId, { ...saved, owner: identity });
    }
  } catch {
    // Missing or corrupt metadata leaves a local copy.
  }
}

restoreVersions();

export async function listSessions(): Promise<SessionInfo[]> {
  const data = await request({ owner: ownerId() }, "GET");
  if (!Array.isArray(data.sessions))
    throw new SessionError("Could not read the list of sessions.");
  return data.sessions.map((item: SessionInfo) => info(item));
}

export async function loadAccountSession(key: {
  id: string;
  shareToken?: string;
  owner?: string;
}) {
  const source =
    "shareToken" in key
      ? { shareToken: key.shareToken! }
      : { owner: key.owner ?? ownerId() };
  const data = await request(source, "GET", key.id);
  const saved: AccountView = { ...info(data, key.id), ...source };
  if ("shareToken" in saved && saved.access === "private")
    throw new SessionError("This link is no longer active.");
  return { saved, session: data.session };
}

export function rememberAccountView(localId: string, saved: AccountView) {
  assertCurrent(saved);
  views.set(localId, saved);
  rememberVersions();
  notify();
}

const saving = new Set<string>();
export async function saveAccountSession(
  session: BrowserSession,
  previous?: AccountView,
) {
  if (saving.has(session.id) || previous !== views.get(session.id))
    throw new SessionError("Check the current version before saving again.");
  if (previous && "shareToken" in previous && previous.access !== "edit") {
    throw new SessionError("This link allows viewing only.");
  }
  const source: Source =
    previous && "shareToken" in previous
      ? { shareToken: previous.shareToken }
      : { owner: previous?.owner ?? ownerId() };
  saving.add(session.id);
  try {
    const data = await request(
      source,
      previous ? "PUT" : "POST",
      previous?.id,
      { session: shareableView(session), version: previous?.version },
    );
    const saved = { ...info(data, previous?.id), ...source };
    rememberAccountView(session.id, saved);
    return saved;
  } finally {
    saving.delete(session.id);
  }
}

// A collaboration copy has no local session to associate with a remote id.
// Always create a new private snapshot without changing any existing view.
export async function savePrivateCopy(session: BrowserSession, sub: string) {
  const data = await request({ owner: sub }, "POST", undefined, { session: shareableView(session) });
  const saved = info(data);
  if (saved.access !== "private") throw new SessionError("Could not confirm the private copy.");
  notify();
  return saved;
}

export async function changeSharing(session: SessionInfo, access: Sharing) {
  const owner = ownerId();
  const data = await request(
    { owner },
    "PUT",
    session.id,
    { version: session.version, access },
    true,
  );
  const next = info(data, session.id);
  if (next.access !== access)
    throw new SessionError("Could not confirm the sharing setting.");
  if (access === "private") links.delete(session.id);
  else
    links.set(session.id, {
      access,
      version: next.version,
      url: shareLink(session.id, data.shareToken),
    });
  for (const [localId, saved] of views) {
    // Never advance a stale local view past another collaborator's edits.
    if (
      saved.id === session.id &&
      "owner" in saved &&
      saved.version === session.version
    ) {
      views.set(localId, { ...next, owner });
    }
  }
  rememberVersions();
  notify();
  return next;
}

export async function removeAccountSession(session: SessionInfo) {
  const data = await request({ owner: ownerId() }, "DELETE", session.id, {
    version: session.version,
  });
  if (data.deleted !== true)
    throw new SessionError("Could not confirm deletion.");
  for (const [id, view] of views) {
    if (view.id === session.id) views.delete(id);
  }
  links.delete(session.id);
  rememberVersions();
  notify();
}
