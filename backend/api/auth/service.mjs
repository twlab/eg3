const start = "POST /auth/session";
const refresh = "POST /auth/refresh";
const logout = "POST /auth/logout";
export const authRoutes = [start, refresh, logout];

const cookieName = "__Host-eg3-refresh";
const lifetime = 24 * 60 * 60;
const headers = {
  "cache-control": "no-store",
  "content-type": "application/json",
  "x-content-type-options": "nosniff",
};

function json(statusCode, data, cookies) {
  const response = { statusCode, headers, body: JSON.stringify(data) };
  if (cookies) response.cookies = cookies;
  return response;
}

function cookie(token = "", seconds = 0) {
  return [`${cookieName}=${token}; Max-Age=${seconds}; Path=/; Secure; HttpOnly; SameSite=Strict`];
}

const expired = () => json(401, { error: "Sign in again" }, cookie());
const unavailable = () => json(503, { error: "Sign-in service unavailable" });

// Cognito refresh tokens use a restricted alphabet. Stay below browser cookie
// limits and never put an unvalidated value into a Set-Cookie header.
function validToken(value) {
  return typeof value === "string" && /^[A-Za-z0-9_.=-]{1,3800}$/.test(value);
}

// HTTP API payload v2 can combine cookie headers. Reject duplicate names.
function readCookie(cookies = []) {
  const prefix = cookieName + "=";
  const matches = cookies.join(";").split(/[;,]/)
    .map((part) => part.trim()).filter((part) => part.startsWith(prefix));
  return matches.length === 1 ? matches[0].slice(prefix.length) : undefined;
}

function parseBody(event) {
  if (typeof event.body !== "string" || event.body.length > 8192) return null;
  try {
    const body = event.isBase64Encoded ? Buffer.from(event.body, "base64") : event.body;
    const data = JSON.parse(body);
    if (!data || typeof data !== "object" || Array.isArray(data)) return null;
    const keys = Object.keys(data);
    if (event.routeKey === start) {
      return keys.length === 1 && validToken(data.refreshToken) ? data : null;
    }
    return keys.length === 0 ? data : null;
  } catch {
    return null;
  }
}

export async function handleAuth(event, cognito, {
  SESSION_ORIGIN, ADDITIONAL_SESSION_ORIGIN, CLIENT_ID,
} = process.env) {
  if (!authRoutes.includes(event.routeKey)) return json(404, { error: "Not found" });

  // API Gateway lowercases headers. Reject cross-site requests before doing
  // anything with cookies, including clearing a previously valid session.
  const { origin, "content-type": type, "sec-fetch-site": site } = event.headers ?? {};
  // Missing headers must never match an unset optional origin.
  if (!SESSION_ORIGIN || typeof origin !== "string" || !origin ||
      (origin !== SESSION_ORIGIN && origin !== ADDITIONAL_SESSION_ORIGIN) ||
      (site !== undefined && site !== "same-origin")) {
    return json(403, { error: "Origin not allowed" });
  }
  if (!/^application\/json(?:\s*;\s*charset=utf-8)?$/i.test(type)) {
    return json(415, { error: "Expected JSON" });
  }
  const data = parseBody(event);
  if (!data) return json(400, { error: "Invalid request" });

  const ClientId = CLIENT_ID;
  const token = event.routeKey === start ? data.refreshToken : readCookie(event.cookies);
  const options = { abortSignal: AbortSignal.timeout(5500) };
  if (event.routeKey === logout) {
    if (validToken(token)) {
      try {
        await cognito.revokeToken({ ClientId, Token: token }, options);
      } catch {
        // Always expire this browser's cookie, even if Cognito is unreachable.
      }
    }
    return json(200, { signedOut: true }, cookie());
  }
  if (!validToken(token)) return expired();

  try {
    const { AuthenticationResult } = await cognito.getTokensFromRefreshToken(
      { ClientId, RefreshToken: token }, options,
    );
    const { AccessToken, IdToken, RefreshToken } = AuthenticationResult ?? {};
    if (!AccessToken || !IdToken || !validToken(RefreshToken)) return unavailable();

    // Read only the ID token issued directly by Cognito, never a caller's JWT.
    // Rotation preserves the original session lifetime. Match its remaining
    // time so a page reload never grants an additional day in this browser.
    const { auth_time } = JSON.parse(Buffer.from(IdToken.split(".")[1], "base64url"));
    if (!Number.isSafeInteger(auth_time)) return unavailable();
    const remaining = Math.min(lifetime, auth_time + lifetime - Math.floor(Date.now() / 1000));
    if (remaining <= 0) return expired();
    return json(200, { AccessToken, IdToken }, cookie(RefreshToken, remaining));
  } catch (error) {
    if (["NotAuthorizedException", "RefreshTokenReuseException", "UserNotFoundException"].includes(error?.name)) {
      return expired();
    }
    // A timeout, throttling or provider failure must not erase the cookie.
    return unavailable();
  }
}
