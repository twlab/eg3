import { siteConfig } from "./siteConfig";

import {
  cookieRequest, hasSignIn, markSignIn, persistentSignInEnabled,
  signInMarker, SignInExpired, withCookieLock,
} from "./cookieSession";
export { persistentSignInEnabled } from "./cookieSession";

// Tokens are never serialized in app state. With the same-origin service,
// the rotated refresh token is held exclusively in an HttpOnly cookie.
interface Login {
  account: { email: string; sub: string };
  access: string;
  expiresAt: number;
  refresh?: string;
  deadline?: number;
  pending?: Promise<string>;
}

let login: Login | null = null;
let attempt = 0;
const listeners = new Set<() => void>();

export function getAccount() {
  return login?.account ?? null;
}

export function subscribeAccount(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let expiryTimer: ReturnType<typeof setTimeout> | undefined;
function replaceLogin(next: Login | null) {
  clearTimeout(expiryTimer);
  login = next;
  if (next?.deadline) {
    expiryTimer = setTimeout(() => {
      markSignIn(false);
      forgetAccount();
    }, next.deadline - Date.now());
  }
  listeners.forEach((listener) => listener());
}

function config() {
  if (!siteConfig.accounts)
    throw new Error("Sign-in is disabled on this site.");
  return siteConfig.accounts;
}

const unavailable = "Could not sign in. Please try again.";
const cancelled = "Sign-in was cancelled.";
const invalidCode =
  "That code is invalid or has expired. Try again or request a new code.";
const signedOut = "Please sign in again.";

class CognitoError extends Error {
  constructor(readonly code: string) {
    super(
      ["CodeMismatchException", "ExpiredCodeException"].includes(code)
        ? invalidCode
        : [
              "LimitExceededException",
              "TooManyRequestsException",
              "TooManyFailedAttemptsException",
            ].includes(code)
          ? "Too many attempts. Wait a few minutes before trying again."
          : unavailable,
    );
  }
}

// Never bubble up server messages, raw responses, codes or network details.
async function post(
  url: string,
  body: string | URLSearchParams,
  headers?: Record<string, string>,
) {
  try {
    const response = await fetch(url, {
      method: "POST",
      headers,
      body,
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
      signal: AbortSignal.timeout(15000),
    });
    const data = await response.json();
    if (!response.ok)
      throw new CognitoError(String(data?.__type).split("#").pop()!);
    if (!data || typeof data !== "object") throw new Error();
    return data;
  } catch (error) {
    if (error instanceof CognitoError) throw error;
    throw new Error(unavailable);
  }
}

function cognito(operation: string, input: Record<string, unknown>) {
  const { issuer, clientId } = config();
  return post(
    new URL(issuer).origin + "/",
    JSON.stringify({ ClientId: clientId, ...input }),
    {
      "Content-Type": "application/x-amz-json-1.1",
      "X-Amz-Target": "AWSCognitoIdentityProviderService." + operation,
    },
  );
}

async function oauth(parameters: Record<string, string>) {
  const { domain, clientId } = config();
  const data = await post(
    domain + "/oauth2/token",
    new URLSearchParams({ client_id: clientId, ...parameters }),
  );
  return {
    AccessToken: data.access_token,
    IdToken: data.id_token,
    RefreshToken: data.refresh_token,
  };
}

// Only decode tokens from Cognito or the same-origin refresh service
// for UI state. The API Gateway authorizer validates the JWT signature
// and Lambda independently enforces ownership on every protected request.
function claims(jwt: string) {
  const parts = jwt.split(".");
  if (parts.length !== 3) throw new Error();
  const binary = atob(parts[1].replace(/-/g, "+").replace(/_/g, "/"));
  const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

function parseLogin(
  tokens: { AccessToken: string; IdToken: string; RefreshToken?: string },
  nonce?: string,
  previous?: Login,
  cookie = false,
): Login {
  const { clientId, issuer } = config();
  try {
    const id = claims(tokens.IdToken);
    const access = claims(tokens.AccessToken);
    const refresh = cookie ? undefined : tokens.RefreshToken ?? previous?.refresh;
    const deadline = cookie ? (access.auth_time + 86400) * 1000 : undefined;
    if (
      id.iss !== issuer ||
      access.iss !== issuer ||
      id.aud !== clientId ||
      access.client_id !== clientId ||
      id.token_use !== "id" ||
      access.token_use !== "access" ||
      typeof id.email !== "string" ||
      !id.email ||
      id.email_verified !== true ||
      typeof id.sub !== "string" ||
      !id.sub ||
      id.sub !== access.sub ||
      !Number.isSafeInteger(access.exp) ||
      !Number.isSafeInteger(id.exp) ||
      Math.min(id.exp, access.exp) * 1000 <= Date.now() ||
      (nonce !== undefined && id.nonce !== nonce) ||
      (previous && previous.account.sub !== id.sub) ||
      (!cookie && (typeof refresh !== "string" || !refresh)) ||
      (cookie && (!Number.isSafeInteger(access.auth_time) || !deadline || deadline <= Date.now()))
    )
      throw new Error();
    return {
      account: previous?.account ?? { email: id.email, sub: id.sub },
      expiresAt: Math.min(access.exp * 1000, deadline ?? Infinity),
      deadline,
      access: tokens.AccessToken,
      refresh,
    };
  } catch {
    throw new Error(unavailable);
  }
}

// Install once in the standalone browser after loading site configuration.
// The server is the sole authority for whether the cookie is still valid.
export async function restoreSignIn() {
  if (!persistentSignInEnabled()) return;
  window.addEventListener("storage", event => {
    if (event.key !== signInMarker() && event.key !== null) return;
    forgetAccount();
    if (hasSignIn()) void resume();
  });
  window.addEventListener("online", () => {
    if (!login && hasSignIn()) void resume();
  });
  window.addEventListener("pageshow", event => {
    if (!event.persisted) return;
    forgetAccount();
    if (hasSignIn()) void resume();
  });
  if (hasSignIn()) await resume();
}

async function resume() {
  const request = ++attempt;
  await withCookieLock(async () => {
    if (attempt !== request || !hasSignIn()) return;
    try {
      const tokens = await cookieRequest("refresh");
      if (attempt === request && hasSignIn())
        replaceLogin(parseLogin(tokens, undefined, undefined, true));
    } catch (error) {
      // A network failure must not erase the local view or revoke the cookie.
      if (error instanceof SignInExpired && attempt === request) markSignIn(false);
    }
  });
}

async function finishSignIn(initial: Login, request: number) {
  if (!persistentSignInEnabled()) {
    replaceLogin(initial);
    return;
  }
  await withCookieLock(async () => {
    if (attempt !== request) throw new Error(cancelled);
    const tokens = await cookieRequest("session", initial.refresh);
    if (attempt !== request) {
      await cookieRequest("logout").catch(() => {});
      throw new Error(cancelled);
    }
    const signedIn = parseLogin(tokens, undefined, initial, true);
    markSignIn(true);
    replaceLogin(signedIn);
  });
}

export async function accessToken(): Promise<string> {
  const current = login;
  if (!current) throw new Error(signedOut);
  if (Date.now() + 60000 < current.expiresAt) return current.access;
  // Refresh once per access token even with simultaneous API requests.
  current.pending ??= (current.refresh
    ? oauth({ grant_type: "refresh_token", refresh_token: current.refresh })
    : withCookieLock(async () => {
        if (login !== current) throw new SignInExpired();
        return cookieRequest("refresh");
      }))
    .then((tokens) => {
      if (login !== current) throw new SignInExpired();
      login = parseLogin(tokens, undefined, current, !current.refresh);
      return login.access;
    })
    .catch((error) => {
      if (login === current) {
        if (!current.refresh && !(error instanceof SignInExpired)) {
          current.pending = undefined;
          throw new Error("Could not refresh sign-in. Please try again.");
        }
        if (!current.refresh) markSignIn(false);
        forgetAccount();
      }
      throw new Error(signedOut);
    });
  return current.pending;
}

function forgetAccount() {
  attempt++;
  replaceLogin(null);
}

export function signOut() {
  const current = login;
  forgetAccount();
  if (current?.refresh) {
    void cognito("RevokeToken", { Token: current.refresh }).catch(() => {});
  } else if (current && persistentSignInEnabled()) {
    markSignIn(false);
    void withCookieLock(() => cookieRequest("logout")).catch(() => {});
  }
}

export interface EmailChallenge {
  email: string;
  confirm: boolean;
  session?: string;
  attempt: number;
}

// Cognito's managed signup form requires a password. The JSON API permits
// omitting Password, and returns a session to sign in with the same code.
export async function sendEmailCode(email: string): Promise<EmailChallenge> {
  const request = ++attempt;
  const Username = email.trim();
  if (!/^[^\s@]+@[^\s@]+$/.test(Username))
    throw new Error("Enter a valid email address.");
  const challenge = { email: Username, attempt: request };
  try {
    const signup = await cognito("SignUp", {
      Username,
      UserAttributes: [{ Name: "email", Value: Username }],
    });
    return { ...challenge, confirm: true, session: signup.Session };
  } catch (error) {
    if (
      !(
        error instanceof CognitoError &&
        error.code === "UsernameExistsException"
      )
    )
      throw error;
  }

  try {
    const auth = await cognito("InitiateAuth", {
      AuthFlow: "USER_AUTH",
      AuthParameters: { USERNAME: Username, PREFERRED_CHALLENGE: "EMAIL_OTP" },
    });
    if (auth.ChallengeName !== "EMAIL_OTP" || !auth.Session)
      throw new Error(unavailable);
    return { ...challenge, confirm: false, session: auth.Session };
  } catch (error) {
    if (
      !(
        error instanceof CognitoError &&
        error.code === "UserNotConfirmedException"
      )
    )
      throw error;
    await cognito("ResendConfirmationCode", { Username });
    return { ...challenge, confirm: true };
  }
}

export async function confirmEmailCode(
  challenge: EmailChallenge,
  input: string,
): Promise<void> {
  if (challenge.attempt !== attempt) throw new Error(cancelled);
  const code = input.trim();
  if (!code) throw new Error(invalidCode);
  const { email, session } = challenge;
  let response;
  if (challenge.confirm) {
    const confirmed = await cognito("ConfirmSignUp", {
      Username: email,
      ConfirmationCode: code,
      Session: session,
    });
    if (!confirmed.Session)
      throw new Error("Email confirmed. Request a new sign-in code.");
    response = await cognito("InitiateAuth", {
      AuthFlow: "USER_AUTH",
      AuthParameters: { USERNAME: email },
      Session: confirmed.Session,
    });
  } else {
    response = await cognito("RespondToAuthChallenge", {
      ChallengeName: "EMAIL_OTP",
      Session: session,
      ChallengeResponses: { USERNAME: email, EMAIL_OTP_CODE: code },
    });
  }
  if (challenge.attempt !== attempt) throw new Error(cancelled);
  await finishSignIn(parseLogin(response.AuthenticationResult), challenge.attempt);
}

function base64Url(bytes: Uint8Array) {
  return btoa(String.fromCharCode(...bytes))
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/, "");
}

const random = () => base64Url(crypto.getRandomValues(new Uint8Array(32)));

function browserUrl() {
  const { origin, pathname } = window.location;
  return origin + pathname + (pathname.endsWith("/") ? "" : "/");
}

// Called before analytics and browser initialisation in the callback popup.
// A tab opened directly from a URL cannot sign itself in with a supplied code.
export function captureLoginCallback(): boolean {
  const params = new URLSearchParams(window.location.search);
  const state = params.get("state");
  if (
    !state ||
    !/^eg3-[A-Za-z0-9_-]{43}$/.test(state) ||
    (!params.has("code") && !params.has("error"))
  )
    return false;
  window.history.replaceState(null, "", browserUrl());
  const code = params.has("error") ? null : params.get("code");
  if (window.opener) {
    window.opener.postMessage({ state, code }, window.location.origin);
    window.close();
  } else {
    document.body.textContent =
      "Sign-in window disconnected. Close it and try again in the original tab.";
  }
  return true;
}

function waitForCode(
  popup: Window,
  state: string,
  url: string,
): Promise<string> {
  return new Promise((resolve, reject) => {
    const timeout = Date.now() + 5 * 60000;
    const watch = setInterval(() => {
      if (popup.closed || Date.now() > timeout) finish();
    }, 500);
    function finish(code?: string) {
      clearInterval(watch);
      window.removeEventListener("message", receive);
      popup.close();
      if (typeof code === "string" && code) resolve(code);
      else reject(new Error(cancelled));
    }
    function receive(event: MessageEvent) {
      if (
        event.origin !== window.location.origin ||
        event.source !== popup ||
        event.data?.state !== state
      )
        return;
      finish(event.data.code);
    }
    window.addEventListener("message", receive);
    popup.location.replace(url);
  });
}

export async function signInWithGoogle(): Promise<void> {
  const { clientId, domain, google } = config();
  if (!google) throw new Error("Google sign-in is disabled on this site.");
  const request = ++attempt;
  const state = "eg3-" + random();
  const verifier = random();
  const nonce = random();
  const redirect_uri = browserUrl();
  // Open synchronously on the click to avoid popup blockers. The parent keeps
  // the verifier and original view, including local-only data and guest links.
  const popup = window.open(
    "about:blank",
    "_blank",
    "popup,width=520,height=690",
  );
  if (!popup)
    throw new Error("Allow popups for this site to sign in with Google.");
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  const params = new URLSearchParams({
    client_id: clientId,
    identity_provider: "Google",
    response_type: "code",
    redirect_uri,
    scope: "openid email",
    prompt: "select_account",
    state,
    nonce,
    code_challenge: base64Url(new Uint8Array(hash)),
    code_challenge_method: "S256",
  });
  const code = await waitForCode(
    popup,
    state,
    domain + "/oauth2/authorize?" + params,
  );
  if (request !== attempt) throw new Error(cancelled);
  const tokens = await oauth({
    grant_type: "authorization_code",
    code,
    redirect_uri,
    code_verifier: verifier,
  });
  if (request !== attempt) throw new Error(cancelled);
  await finishSignIn(parseLogin(tokens, nonce), request);
}
