import { accessToken, getAccount } from "./accountAuth";
import { siteConfig } from "./siteConfig";
import type { LiveView } from "./liveView";
import { isLiveView } from "../../../backend/api/live/view.mjs";

export interface ViewerKey { id: string; viewerToken: string }
interface Revision { version: number; expiresAt: number }
export type Room = Revision & ViewerKey & { owner: string | undefined };
export type Frame = Revision & { view: LiveView; collaboration?: boolean };

// The guest's write key belongs only to this page. Keep it out of the room
// object so a copied link, saved session or serialized view cannot include it.
const guestKeys = new WeakMap<Room, string>();

export class LiveError extends Error {
  constructor(message: string, readonly status = 0, readonly version?: number) {
    super(message);
  }
}

export function viewerLink(key: ViewerKey) {
  return window.location.origin + window.location.pathname + "#live=" + key.id + "." + key.viewerToken;
}

export function captureLiveLink(): ViewerKey | null | undefined {
  const { hash, pathname } = window.location;
  if (!hash.startsWith("#live=")) return undefined;
  // Neither the key nor an unrelated session query belongs in the viewer.
  window.history.replaceState(null, "", pathname);
  const match = /^#live=([a-f0-9]{32})\.([\w-]{43})$/.exec(hash);
  return match ? { id: match[1], viewerToken: match[2] } : null;
}

function baseUrl(guestWrite = false) {
  if (!siteConfig.goLive || !siteConfig.apiUrl) {
    throw new LiveError("Go Live is disabled on this site.", 403);
  }
  return siteConfig.apiUrl + (guestWrite ? "/guest/live" : "/live");
}

async function request(url: string, token: string | undefined, method: string, body?: object) {
  const response = await fetch(url, {
    method, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(10000), keepalive: method === "DELETE",
    headers: {
      ...(token && { Authorization: "Bearer " + token }),
      ...(body && { "Content-Type": "application/json" }),
    },
    body: body && JSON.stringify(body),
  });
  if (response.status === 204) return null;
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message = ({
      400: "Check the shared tracks and region.",
      401: "Sign in again to manage this presentation.",
      403: "Access denied. Check the account or mirror settings.",
      404: "This presentation has ended or the link is invalid.",
      409: "The presentation changed. Try again.",
      413: "The view is too large. Share fewer tracks.",
      429: data?.error === "Daily limit reached"
        ? "Daily presentation limit reached for this network or site. It resets at midnight UTC."
        : "Too many requests. Try again later.",
    } as Record<number, string>)[response.status];
    throw new LiveError(message || "The presentation service is unavailable.", response.status, data?.version);
  }
  if (!Number.isSafeInteger(data?.version) || data.version < 1 || !Number.isSafeInteger(data.expiresAt)) {
    throw new LiveError("Invalid presentation response.");
  }
  return data;
}

async function accountToken(owner: string) {
  if (getAccount()?.sub !== owner) throw new LiveError("Sign in as the original presenter.", 403);
  const token = await accessToken();
  if (getAccount()?.sub !== owner) throw new LiveError("Sign in as the original presenter.", 403);
  return token;
}

export async function startRoom(view: LiveView, owner: string | undefined, collaboration = false): Promise<Room> {
  if (!isLiveView(view)) throw new LiveError("Check the shared tracks and region.");
  // Choose the route once. A failed account request must never start a guest room.
  if (owner !== getAccount()?.sub) throw new LiveError("Your sign-in changed. Try again.", 403);
  const guest = owner === undefined;
  if (guest && collaboration) throw new LiveError("Sign in to host a collaboration.", 401);
  const room = await request(baseUrl(guest), guest ? undefined : await accountToken(owner), "POST",
    collaboration ? { view, collaboration } : { view });
  if (typeof room?.id !== "string" || !/^[a-f0-9]{32}$/.test(room.id) ||
      typeof room.viewerToken !== "string" || !/^[\w-]{43}$/.test(room.viewerToken)) {
    throw new LiveError("Invalid viewer link.");
  }
  const { id, viewerToken, version, expiresAt, presenterToken } = room;
  const result = { id, viewerToken, version, expiresAt, owner };
  if (guest) {
    if (typeof presenterToken !== "string" || !/^[\w-]{43}$/.test(presenterToken) || presenterToken === viewerToken) {
      throw new LiveError("Invalid presentation credentials.");
    }
    guestKeys.set(result, presenterToken);
  }
  return result;
}

// Only one presenter write is in flight. If its acknowledgement was lost,
// retry once against the current owner-only revision, including when ending.
export async function writeRoom(room: Room, update?: LiveView | "check-in"): Promise<void> {
  const ending = update === undefined;
  const view = update === "check-in" ? undefined : update;
  const { owner } = room;
  const guest = owner === undefined;
  const url = baseUrl(guest) + "/" + room.id;
  // Signing in pauses a guest room, but this tab can still revoke its link.
  if (guest && view && getAccount()) throw new LiveError("Guest presentation paused after sign-in.", 403);
  const token = guest ? guestKeys.get(room) : await accountToken(owner);
  if (!token) throw new LiveError("End the presentation in the original tab.", 403);
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await request(url, token, ending ? "DELETE" : "PUT", { version: room.version, view });
      if (!ending) room.version = result.version;
      return;
    } catch (error) {
      if (ending && error instanceof LiveError && error.status === 404 && (guest || getAccount()?.sub === owner)) return;
      if (attempt || !(error instanceof LiveError) || error.status !== 409 ||
          !Number.isSafeInteger(error.version) || !error.version || error.version <= room.version) throw error;
      room.version = error.version;
    }
  }
}

// The viewer key can identify a room for an access request. Every shared
// edit still needs the same signed-in account that the host approved.
export async function collaborationRequest(id: string, sub: string, body: object) {
  if (!/^[a-f0-9]{32}$/.test(id) || !siteConfig.accounts) {
    throw new LiveError("Collaboration is unavailable on this site.", 403);
  }
  const token = await accountToken(sub);
  const result = await request(baseUrl() + "/" + id + "/collaboration", token, "POST", body);
  if (getAccount()?.sub !== sub) throw new LiveError("Your sign-in changed.", 403);
  return result;
}

export async function readRoom(key: ViewerKey, since?: number): Promise<Frame | null> {
  const frame = await request(baseUrl() + "/" + key.id + (since ? "?since=" + since : ""),
    key.viewerToken, "GET");
  if (frame && !isLiveView(frame.view)) throw new LiveError("Invalid presentation data.", 400);
  return frame;
}
