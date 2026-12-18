import { accessToken, getAccount } from "./accountAuth";
import { siteConfig } from "./siteConfig";
import type { LiveView } from "./liveView";
import { isLiveView } from "../../../backend/api/live/view.mjs";

export interface ViewerKey { id: string; viewerToken: string }
interface Revision { version: number; expiresAt: number }
export type Room = Revision & ViewerKey & { owner: string };
export type Frame = Revision & { view: LiveView };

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

function baseUrl() {
  if (!siteConfig.goLive || !siteConfig.apiUrl) {
    throw new LiveError("Go Live is disabled on this site.", 403);
  }
  return siteConfig.apiUrl + "/live";
}

async function request(url: string, token: string, method: string, body?: object) {
  const response = await fetch(url, {
    method, credentials: "omit", referrerPolicy: "no-referrer", redirect: "error", cache: "no-store",
    signal: AbortSignal.timeout(10000), keepalive: method === "DELETE",
    headers: {
      Authorization: "Bearer " + token,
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
      429: "Too many requests. Try again later.",
    } as Record<number, string>)[response.status];
    throw new LiveError(message || "The presentation service is unavailable.", response.status, data?.version);
  }
  if (!Number.isSafeInteger(data?.version) || data.version < 1 || !Number.isSafeInteger(data.expiresAt)) {
    throw new LiveError("Invalid presentation response.");
  }
  return data;
}

async function presenterToken(owner: string) {
  if (getAccount()?.sub !== owner) throw new LiveError("Sign in as the original presenter.", 403);
  const token = await accessToken();
  if (getAccount()?.sub !== owner) throw new LiveError("Sign in as the original presenter.", 403);
  return token;
}

export async function startRoom(view: LiveView, owner: string): Promise<Room> {
  if (!isLiveView(view)) throw new LiveError("Check the shared tracks and region.");
  const room = await request(baseUrl(), await presenterToken(owner), "POST", { view });
  if (typeof room?.id !== "string" || !/^[a-f0-9]{32}$/.test(room.id) ||
      typeof room.viewerToken !== "string" || !/^[\w-]{43}$/.test(room.viewerToken)) {
    throw new LiveError("Invalid viewer link.");
  }
  return { ...room, owner };
}

// Only one presenter write is in flight. If its acknowledgement was lost,
// retry once against the current owner-only revision, including when ending.
export async function writeRoom(room: Room, view?: LiveView): Promise<void> {
  const url = baseUrl() + "/" + room.id;
  const token = await presenterToken(room.owner);
  for (let attempt = 0; ; attempt++) {
    try {
      const result = await request(url, token, view ? "PUT" : "DELETE", { version: room.version, view });
      if (view) room.version = result.version;
      return;
    } catch (error) {
      if (!view && error instanceof LiveError && error.status === 404 && getAccount()?.sub === room.owner) return;
      if (attempt || !(error instanceof LiveError) || error.status !== 409 ||
          !Number.isSafeInteger(error.version) || !error.version || error.version <= room.version) throw error;
      room.version = error.version;
    }
  }
}

export async function readRoom(key: ViewerKey, since?: number): Promise<Frame | null> {
  const frame = await request(baseUrl() + "/" + key.id + (since ? "?since=" + since : ""),
    key.viewerToken, "GET");
  if (frame && !isLiveView(frame.view)) throw new LiveError("Invalid presentation data.", 400);
  return frame;
}
