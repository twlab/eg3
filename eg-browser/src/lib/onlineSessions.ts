import type { BrowserSession } from "./redux/slices/browserSlice";
import { shareableView } from "./shareableView";
import { siteConfig } from "./siteConfig";

interface SessionKey {
  apiUrl: string;
  id: string;
  editToken: string;
}
export interface SavedView extends SessionKey {
  version: number;
  expiresAt: number;
}

const idPattern = /^[a-f0-9]{32}$/;
const tokenPattern = /^[A-Za-z0-9_-]{43}$/;

export class SessionError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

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

function checkKey(key: SessionKey) {
  if (
    key.apiUrl !== apiUrl() ||
    typeof key.id !== "string" ||
    !idPattern.test(key.id) ||
    typeof key.editToken !== "string" ||
    !tokenPattern.test(key.editToken)
  ) {
    throw new SessionError("This session link is incomplete or invalid.");
  }
}

export function sessionLink(saved: SessionKey) {
  checkKey(saved);
  const url = new URL(window.location.origin + window.location.pathname);
  if (!url.pathname.endsWith("/")) url.pathname += "/";
  url.hash = `session=${saved.id}.${saved.editToken}`;
  return url.href;
}

export function parseSessionLink(fragment: string): SessionKey {
  const match = /^#session=([a-f0-9]{32})\.([A-Za-z0-9_-]{43})$/.exec(fragment);
  if (!match)
    throw new SessionError("This session link is incomplete or invalid.");
  return { apiUrl: apiUrl(), id: match[1], editToken: match[2] };
}

// Remove the capability before React mounts analytics or creates a share URL.
let initialFragment: string | undefined;
export function captureSessionLink() {
  if (!/^#(session|shared)=/.test(window.location.hash)) return;
  initialFragment = window.location.hash;
  window.history.replaceState(
    window.history.state,
    "",
    window.location.origin + window.location.pathname + window.location.search,
  );
}

export function takeSessionLink() {
  const value = initialFragment;
  initialFragment = undefined;
  return value;
}

async function request(
  method: "POST" | "GET" | "PUT",
  key?: SessionKey,
  data?: unknown,
) {
  const base = apiUrl();
  const headers: Record<string, string> = {};
  if (key) {
    checkKey(key);
    headers.Authorization = "Bearer " + key.editToken;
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
      403: "This site does not have permission to access the session.",
      404: "This session link is invalid or has expired.",
      409:
        method === "GET"
          ? "The online session changed as it loaded. Please open the link again."
          : "Someone saved a newer version. Your changes are still here. Open the latest version or save your own copy.",
      413: "This view exceeds the 2 MiB limit. Download a JSON file instead.",
      429: "The session service is busy or has reached its daily limit. Try again later.",
    };
    throw new SessionError(
      errors[response.status] ??
        "The session service is unavailable. Try again later.",
      response.status,
    );
  }
  return response.json();
}

function revision(data: SavedView) {
  if (
    !Number.isSafeInteger(data.version) ||
    data.version < 1 ||
    !Number.isSafeInteger(data.expiresAt) ||
    data.expiresAt <= 0
  ) {
    throw new SessionError("Unexpected response from the session service.");
  }
  return { version: data.version, expiresAt: data.expiresAt };
}

export async function readOnline(key: SessionKey) {
  const data = await request("GET", key);
  return { saved: { ...key, ...revision(data) }, session: data.session };
}

// Edit tokens live only for the page lifetime. Never place them in Redux actions,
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
// two snapshots while only retaining the link to the last one.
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
  if (saved) {
    const response = await request("PUT", saved, {
      session: view,
      version: saved.version,
    });
    rememberView(session.id, { ...saved, ...revision(response) });
  } else {
    const base = apiUrl();
    const response = await request("POST", undefined, { session: view });
    const key = {
      apiUrl: base,
      id: response.id,
      editToken: response.editToken,
    };
    checkKey(key);
    rememberView(session.id, { ...key, ...revision(response) });
  }
}
