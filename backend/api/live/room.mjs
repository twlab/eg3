import { gzipSync, gunzipSync } from "node:zlib";
import { active, bearerToken, json, now } from "../sessionStorage.mjs";
import { isLiveView } from "./view.mjs";

export const idleTimeout = 30 * 60;
export const maxBytes = 240 * 1024;
export const invalid = () => json(400, { error: "Invalid presentation request" });
export const tooLarge = () => json(413, { error: "Presentation too large" });
export const missing = () => json(404, { error: "Presentation not found" });
export const signIn = () => json(401, { error: "Sign in required" });
export const changed = item => json(409, { error: "Presentation changed", version: Number(item.version.N) });

export function subject(event) {
  const claims = event.requestContext?.authorizer?.jwt?.claims;
  return bearerToken(event) && claims?.token_use === "access" &&
    typeof claims.sub === "string" && claims.sub.trim() ? claims.sub : null;
}

export function encodeView(view) {
  if (!isLiveView(view)) return invalid();
  const snapshot = JSON.stringify(view);
  if (Buffer.byteLength(snapshot) > maxBytes) return tooLarge();
  return { snapshot: { B: gzipSync(snapshot) } };
}

export function decodeView(item) {
  return JSON.parse(gunzipSync(item.snapshot.B, { maxOutputLength: maxBytes }));
}

export function metadata(item) {
  return { version: Number(item.version.N), expiresAt: Number(item.expiresAt.N) };
}

// expiresAt remains the absolute deadline and DynamoDB TTL. Rooms created
// before presenter check-ins were introduced have only that deadline.
export function liveNow(item) {
  return active(item) && (item.idleExpiresAt === undefined || Number(item.idleExpiresAt?.N) > now());
}
