import type { BrowserSession } from "./redux/slices/browserSlice";
import { shareableView } from "./shareableView";
import { siteConfig } from "./siteConfig";

interface ViewerKey {
  apiUrl: string;
  id: string;
  readToken: string;
}
interface OwnerKey extends ViewerKey {
  ownerToken: string;
}
export type SavedView = (ViewerKey | OwnerKey) & {
  version: number;
  expiresAt: number;
};

const idPattern = /^[a-f0-9]{32}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;
const keyFormat = "eg3-owner-v1";

export class SessionError extends Error {}
export function sessionMessage(error: unknown) {
  return error instanceof SessionError
    ? error.message
    : "Could not reach the session service. Your local sessions are unchanged.";
}

function apiUrl() {
  if (siteConfig.sessionProvider !== "api" || !siteConfig.apiUrl) {
    throw new SessionError(
      "Online sessions are disabled here. Open this link on the site that created it.",
    );
  }
  return siteConfig.apiUrl;
}

function ownerKey(data: OwnerKey): OwnerKey {
  if (
    data?.apiUrl !== apiUrl() ||
    typeof data.id !== "string" ||
    typeof data.ownerToken !== "string" ||
    typeof data.readToken !== "string" ||
    !idPattern.test(data.id) ||
    !tokenPattern.test(data.ownerToken) ||
    !tokenPattern.test(data.readToken) ||
    data.readToken === data.ownerToken
  ) {
    throw new SessionError("Invalid owner key for this site.");
  }
  const { apiUrl: base, id, readToken, ownerToken } = data;
  return { apiUrl: base, id, readToken, ownerToken };
}

export function readOwnerFile(text: string): OwnerKey {
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    /* invalid key */
  }
  if (data?.format !== keyFormat)
    throw new SessionError("Choose a valid .eg3key file.");
  return ownerKey(data);
}

export function exportOwnerFile(saved: SavedView) {
  if (!("ownerToken" in saved))
    throw new SessionError("This is a viewer link.");
  return JSON.stringify({ format: keyFormat, ...ownerKey(saved) });
}

export function viewerLink(saved: ViewerKey) {
  const url = new URL(window.location.origin + window.location.pathname);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  url.hash = `session=${saved.id}.${saved.readToken}`;
  return url.href;
}

export function parseViewerLink(fragment: string): ViewerKey {
  const match = /^#session=([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(fragment);
  if (!match)
    throw new SessionError("This viewer link is incomplete or invalid.");
  return { apiUrl: apiUrl(), id: match[1], readToken: match[2] };
}

// Remove the capability before React mounts analytics or creates a share URL.
let initialFragment: string | undefined;
export function captureViewerLink() {
  if (!window.location.hash.startsWith("#session=")) return;
  initialFragment = window.location.hash;
  window.history.replaceState(
    window.history.state,
    "",
    window.location.pathname + window.location.search,
  );
}

export function takeViewerLink() {
  const value = initialFragment;
  initialFragment = undefined;
  return value;
}

async function request(
  method: string,
  key?: ViewerKey | OwnerKey,
  data?: unknown,
) {
  const base = apiUrl();
  const headers: Record<string, string> = {};
  if (key) {
    if (
      key.apiUrl !== base ||
      typeof key.id !== "string" ||
      !idPattern.test(key.id)
    )
      throw new SessionError("Invalid session key.");
    const token = "ownerToken" in key ? key.ownerToken : key.readToken;
    if (typeof token !== "string" || !tokenPattern.test(token))
      throw new SessionError("Invalid session key.");
    headers.Authorization = "Bearer " + token;
  }
  if (data) headers["Content-Type"] = "application/json";
  const response = await fetch(base + "/sessions" + (key ? "/" + key.id : ""), {
    method,
    headers,
    body: data === undefined ? undefined : JSON.stringify(data),
    redirect: "error",
    credentials: "omit",
    referrerPolicy: "no-referrer",
    cache: "no-store",
    signal: AbortSignal.timeout(20000),
  });
  if (!response.ok) {
    const errors: Record<number, string> = {
      400: "This view could not be saved. Check its tracks and try again.",
      403: "This key or site does not have permission to do that.",
      404: "This session may have expired or been deleted, or the key may be invalid.",
      409: "The online session changed. Open the owner key again to load the latest version before editing.",
      413: "This view exceeds the 2 MiB limit. Download a JSON file instead.",
      429: "The session service is busy or has reached its daily limit. Try again later.",
    };
    throw new SessionError(
      errors[response.status] ??
        "The session service is unavailable. Try again later.",
    );
  }
  return response.json();
}

function revision(data: SavedView) {
  if (
    !Number.isSafeInteger(data.version) ||
    data.version < 1 ||
    !Number.isSafeInteger(data.expiresAt)
  ) {
    throw new SessionError("Unexpected response from the session service.");
  }
  return { version: data.version, expiresAt: data.expiresAt };
}

export async function readOnline(key: ViewerKey | OwnerKey) {
  const data = await request("GET", key);
  if (data.access !== ("ownerToken" in key ? "owner" : "viewer")) {
    throw new SessionError("The key does not match the requested access.");
  }
  return { saved: { ...key, ...revision(data) }, session: data.session };
}

// Keys live only for the page lifetime. Never place them in Redux actions,
// browser persistence, session JSON, normal Share links or track metadata.
const views = new Map<string, SavedView>();
const listeners = new Set<() => void>();
export function subscribeViews(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
export function savedView(localId: string) {
  return views.get(localId);
}
export function rememberView(localId: string, view: SavedView) {
  views.set(localId, view);
  listeners.forEach((notify) => notify());
}

// The panel can be closed and reopened during a request. Avoid creating
// two snapshots while only retaining the key to the last one.
const saving = new Set<string>();

export async function saveOnline(session: BrowserSession, saved?: SavedView) {
  if (saving.has(session.id) || saved !== savedView(session.id)) {
    throw new SessionError(
      "The save is already in progress or has finished. Check the current version.",
    );
  }
  saving.add(session.id);
  try {
    await writeView(session, saved);
  } finally {
    saving.delete(session.id);
  }
}

async function writeView(session: BrowserSession, saved?: SavedView) {
  const view = shareableView(session);
  if (saved && "ownerToken" in saved) {
    const response = await request("PUT", saved, {
      session: view,
      version: saved.version,
    });
    rememberView(session.id, { ...saved, ...revision(response) });
  } else {
    const base = apiUrl();
    const response = await request("POST", undefined, { session: view });
    const key = ownerKey({ ...response, apiUrl: base });
    rememberView(session.id, { ...key, ...revision(response) });
  }
}

export async function deleteOnline(saved: SavedView) {
  if (!("ownerToken" in saved))
    throw new SessionError("Only the owner can delete this session.");
  const result = await request("DELETE", saved, { version: saved.version });
  if (result.deleted !== true)
    throw new SessionError("Could not confirm deletion.");
  for (const [localId, item] of views) {
    if (item.id === saved.id && item.apiUrl === saved.apiUrl)
      views.delete(localId);
  }
  listeners.forEach((notify) => notify());
}
