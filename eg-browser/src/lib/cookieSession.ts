import { siteConfig } from "./siteConfig";

export function persistentSignInEnabled() {
  // The only HTTP exception is a secure-context loopback preview.
  return siteConfig.accounts?.persistSignIn === true &&
    typeof window !== "undefined" && window.isSecureContext === true;
}

// Web Storage contains a change notification only. This value can never
// authenticate a request. A failed offline logout must still stick on reload.
export function signInMarker() {
  return "eg3:login:" + siteConfig.accounts?.clientId;
}

export function hasSignIn() {
  try {
    return Boolean(window.localStorage.getItem(signInMarker()));
  } catch {
    return false;
  }
}

export function markSignIn(active: boolean) {
  try {
    if (active) window.localStorage.setItem(signInMarker(), Date.now().toString());
    else window.localStorage.removeItem(signInMarker());
  } catch {
    // A browser blocking storage can still use the current page.
  }
}

// Serialize cookie rotation, login and logout, including concurrent tabs.
// Browsers without Web Locks still serialize within this page.
let pending = Promise.resolve();
export function withCookieLock<T>(run: () => Promise<T>): Promise<T> {
  const locks = window.navigator?.locks;
  if (locks) return locks.request("eg3:auth", run);
  const next = pending.then(run);
  pending = next.then(() => {}, () => {});
  return next;
}

export class SignInExpired extends Error {}

// The only credentialed requests are same-origin JSON POSTs. The session
// endpoint exchanges the initial token for a rotated, HttpOnly cookie.
export async function cookieRequest(
  operation: "session" | "refresh" | "logout",
  refreshToken?: string,
) {
  try {
    const response = await fetch("/auth/" + operation, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      mode: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      referrerPolicy: "strict-origin",
      keepalive: operation === "logout",
      signal: AbortSignal.timeout(10000),
      body: JSON.stringify(operation === "session" ? { refreshToken } : {}),
    });
    if (response.status === 401) throw new SignInExpired("Please sign in again.");
    if (!response.ok) throw new Error();
    const data = await response.json();
    if (!data || typeof data !== "object" || "RefreshToken" in data) {
      throw new Error();
    }
    return data;
  } catch (error) {
    if (error instanceof SignInExpired) throw error;
    throw new Error("The sign-in service is unavailable. Please try again.");
  }
}
