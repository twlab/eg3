import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { loadSiteConfig } from "./siteConfig";
import {
  accessToken,
  captureLoginCallback,
  confirmEmailCode,
  getAccount,
  restoreSignIn,
  sendEmailCode,
  signInWithGoogle,
  signOut,
  subscribeAccount,
} from "./accountAuth";

const origin = "https://browser.example.org";
const email = "user@example.org";
const accounts = {
  issuer: "https://cognito-idp.us-east-1.amazonaws.com/us-east-1_ABC",
  clientId: "abc123",
  domain: "https://test.auth.us-east-1.amazoncognito.com",
  google: true,
};
const config = {
  apiUrl: "https://api.example.org",
  features: { remoteSessions: true, accounts: true },
  accounts,
};
const fetchMock = vi.fn();

function tokens(idOverrides = {}, seconds = 3600) {
  // Synthetic responses from stubbed TLS endpoints. No actual credentials.
  const common = {
    iss: accounts.issuer,
    sub: "example-id",
    auth_time: Math.floor(Date.now() / 1000),
    exp: Math.floor(Date.now() / 1000) + seconds,
  };
  const encode = (claims: object) =>
    "header." +
    Buffer.from(JSON.stringify({ ...common, ...claims })).toString(
      "base64url",
    ) +
    ".signature";
  return {
    AccessToken: encode({ client_id: accounts.clientId, token_use: "access" }),
    IdToken: encode({
      aud: accounts.clientId,
      token_use: "id",
      email,
      email_verified: true,
      ...idOverrides,
    }),
    RefreshToken: "refresh",
  };
}
function ok(data: unknown) {
  fetchMock.mockResolvedValueOnce(Response.json(data));
}
function fail(code: string) {
  fetchMock.mockResolvedValueOnce(
    Response.json(
      { __type: code, message: "private details" },
      { status: 400 },
    ),
  );
}
function apiCalls() {
  return fetchMock.mock.calls.map(([url, init]) => {
    expect(url).toBe(new URL(accounts.issuer).origin + "/");
    expect(init).toMatchObject({
      method: "POST",
      credentials: "omit",
      redirect: "error",
      referrerPolicy: "no-referrer",
      cache: "no-store",
    });
    const body = JSON.parse(init.body);
    expect(body.ClientId).toEqual(accounts.clientId);
    expect(body).not.toHaveProperty("Password");
    return { operation: init.headers["X-Amz-Target"].split(".")[1], ...body };
  });
}
async function configure(value: unknown) {
  ok(value);
  await loadSiteConfig();
  fetchMock.mockClear();
}
beforeEach(async () => {
  vi.stubGlobal("fetch", fetchMock);
  await configure(config);
});
afterEach(() => {
  signOut();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("sends no credentials when disabled, and no Google request when disabled separately", async () => {
  await configure({});
  await expect(sendEmailCode(email)).rejects.toThrow(/disabled/);
  expect(fetchMock).not.toHaveBeenCalled();
  await configure({ ...config, accounts: { ...accounts, google: false } });
  await expect(signInWithGoogle()).rejects.toThrow(/disabled/);
  expect(fetchMock).not.toHaveBeenCalled();
});

it("confirms new accounts without a password and uses the same code for initial sign-in", async () => {
  const changed = vi.fn();
  const unsubscribe = subscribeAccount(changed);
  const result = tokens();
  ok({ Session: "signup" });
  ok({ Session: "confirmed" });
  ok({ AuthenticationResult: result });
  const challenge = await sendEmailCode(email);
  expect(getAccount()).toBeNull();
  await confirmEmailCode(challenge, "008072");
  expect(getAccount()).toEqual({ sub: "example-id", email });
  expect(await accessToken()).toBe(result.AccessToken);
  ok({});
  signOut();
  unsubscribe();
  expect(changed).toHaveBeenCalledTimes(2);
  expect(getAccount()).toBeNull();
  await expect(accessToken()).rejects.toThrow(/sign in/i);
  expect(apiCalls()).toMatchObject([
    {
      operation: "SignUp",
      Username: email,
      UserAttributes: [{ Name: "email", Value: email }],
    },
    {
      operation: "ConfirmSignUp",
      Username: email,
      Session: "signup",
      ConfirmationCode: "008072",
    },
    {
      operation: "InitiateAuth",
      AuthFlow: "USER_AUTH",
      AuthParameters: { USERNAME: email },
      Session: "confirmed",
    },
    { operation: "RevokeToken", Token: result.RefreshToken },
  ]);
});

async function existing() {
  fail("UsernameExistsException");
  ok({ ChallengeName: "EMAIL_OTP", Session: "challenge" });
  return sendEmailCode(email);
}

it("handles returning users and retries incorrect codes without displaying server details", async () => {
  const challenge = await existing();
  fail("CodeMismatchException");
  await expect(confirmEmailCode(challenge, "000000")).rejects.toThrow(
    /invalid or has expired/,
  );
  expect(getAccount()).toBeNull();
  ok({ AuthenticationResult: tokens() });
  await confirmEmailCode(challenge, "123456");
  expect(apiCalls().slice(1)).toMatchObject([
    {
      operation: "InitiateAuth",
      AuthFlow: "USER_AUTH",
      AuthParameters: { USERNAME: email, PREFERRED_CHALLENGE: "EMAIL_OTP" },
    },
    {
      operation: "RespondToAuthChallenge",
      Session: "challenge",
      ChallengeName: "EMAIL_OTP",
    },
    {
      operation: "RespondToAuthChallenge",
      ChallengeResponses: { USERNAME: email, EMAIL_OTP_CODE: "123456" },
    },
  ]);
});

it("resends confirmation to an unconfirmed user and refuses stale challenges after sign-out", async () => {
  fail("UsernameExistsException");
  fail("UserNotConfirmedException");
  ok({});
  const challenge = await sendEmailCode(email);
  expect(apiCalls()[2]).toMatchObject({
    operation: "ResendConfirmationCode",
    Username: email,
  });
  expect(challenge.confirm).toBe(true);
  signOut();
  await expect(confirmEmailCode(challenge, "123456")).rejects.toThrow(
    /cancelled/,
  );
  expect(fetchMock).toHaveBeenCalledTimes(3);
});

it("fails closed on invalid claims and sanitizes transport errors", async () => {
  for (const claims of [
    { aud: "other" },
    { iss: "wrong" },
    { exp: 0 },
    { email_verified: false },
    { sub: "other" },
  ]) {
    const challenge = await existing();
    ok({ AuthenticationResult: tokens(claims) });
    await expect(confirmEmailCode(challenge, "123456")).rejects.toThrow(
      /Could not sign in/,
    );
    expect(getAccount()).toBeNull();
  }
  fetchMock.mockRejectedValueOnce(new Error("private token details"));
  await expect(sendEmailCode(email)).rejects.toThrow(
    /^Could not sign in\. Please try again\.$/,
  );
});

it("serializes pending refreshes, rotates the token and keeps a stable account snapshot", async () => {
  const challenge = await existing();
  ok({ AuthenticationResult: tokens({}, 30) });
  await confirmEmailCode(challenge, "123456");
  const identity = getAccount();
  const next = tokens();
  ok({
    access_token: next.AccessToken,
    id_token: next.IdToken,
    refresh_token: "rotated",
  });
  expect(await Promise.all([accessToken(), accessToken()])).toEqual([
    next.AccessToken,
    next.AccessToken,
  ]);
  expect(getAccount()).toBe(identity);
  expect(fetchMock).toHaveBeenCalledTimes(4);
  const [url, init] = fetchMock.mock.calls[3];
  expect(url).toBe(accounts.domain + "/oauth2/token");
  expect(init.body.get("refresh_token")).toBe("refresh");
  ok({});
  signOut();
  expect(JSON.parse(fetchMock.mock.calls[4][1].body).Token).toBe("rotated");
});

it("never restores credentials after a pending refresh races with sign-out", async () => {
  const challenge = await existing();
  ok({ AuthenticationResult: tokens({}, 30) });
  await confirmEmailCode(challenge, "123456");
  const next = tokens();
  ok({ access_token: next.AccessToken, id_token: next.IdToken });
  const pending = accessToken();
  signOut();
  await expect(pending).rejects.toThrow(/sign in/i);
  expect(getAccount()).toBeNull();
});

function browser() {
  const popup = { location: { replace: vi.fn() }, close: vi.fn() };
  const page = Object.assign(new EventTarget(), {
    location: { origin, pathname: "/browser/", search: "?genome=hg38" },
    open: vi.fn(() => popup),
    opener: { postMessage: vi.fn() },
    history: { replaceState: vi.fn() },
    close: vi.fn(),
  });
  vi.stubGlobal("window", page);
  return { popup, page };
}

it("captures only coded popup callbacks and strips the entire query before returning the code", () => {
  const { page } = browser();
  expect(captureLoginCallback()).toBe(false);
  const state = "eg3-" + "a".repeat(43);
  page.location.search = "?state=" + state + "&code=sample";
  expect(captureLoginCallback()).toBe(true);
  expect(page.history.replaceState).toHaveBeenCalledWith(
    null,
    "",
    origin + "/browser/",
  );
  expect(page.opener.postMessage).toHaveBeenCalledWith(
    { state, code: "sample" },
    origin,
  );
  expect(page.close).toHaveBeenCalled();
  expect(fetchMock).not.toHaveBeenCalled();
});

it("binds Google sign-in to its popup, origin, state, PKCE verifier and nonce", async () => {
  const { page, popup } = browser();
  const pending = signInWithGoogle();
  await vi.waitFor(() => expect(popup.location.replace).toHaveBeenCalled());
  const target = new URL(popup.location.replace.mock.calls[0][0]);
  expect(target.origin + target.pathname).toBe(
    accounts.domain + "/oauth2/authorize",
  );
  const q = target.searchParams;
  expect(q.get("identity_provider")).toBe("Google");
  expect(q.get("redirect_uri")).toBe(origin + "/browser/");
  expect(q.get("code_challenge_method")).toBe("S256");
  const state = q.get("state");
  const reply = { origin, source: popup, data: { code: "sample", state } };
  const send = (fields: object) =>
    page.dispatchEvent(Object.assign(new Event("message"), reply, fields));
  send({ origin: "https://other.example.org" });
  send({ source: {} });
  send({ data: { code: "sample", state: "wrong" } });
  expect(popup.close).not.toHaveBeenCalled();
  const result = tokens({ nonce: q.get("nonce") });
  ok({
    access_token: result.AccessToken,
    id_token: result.IdToken,
    refresh_token: result.RefreshToken,
  });
  send({});
  await pending;
  expect(await accessToken()).toBe(result.AccessToken);
  const [url, init] = fetchMock.mock.calls[0];
  expect(url).toBe(accounts.domain + "/oauth2/token");
  const verifier = init.body.get("code_verifier");
  expect(verifier).toMatch(/^[\w-]{43}$/);
  const hash = await crypto.subtle.digest(
    "SHA-256",
    new TextEncoder().encode(verifier),
  );
  expect(Buffer.from(hash).toString("base64url")).toBe(q.get("code_challenge"));
});

it("rejects a Google response with another request's nonce", async () => {
  const { page, popup } = browser();
  const pending = signInWithGoogle();
  await vi.waitFor(() => expect(popup.location.replace).toHaveBeenCalled());
  const state = new URL(
    popup.location.replace.mock.calls[0][0],
  ).searchParams.get("state");
  const result = tokens({ nonce: "wrong" });
  ok({
    access_token: result.AccessToken,
    id_token: result.IdToken,
    refresh_token: result.RefreshToken,
  });
  page.dispatchEvent(
    Object.assign(new Event("message"), {
      origin,
      source: popup,
      data: { code: "test", state },
    }),
  );
  await expect(pending).rejects.toThrow(/Could not sign in/);
  expect(getAccount()).toBeNull();
});

async function cookieFixture() {
  const values = new Map<string, string>();
  const target = Object.assign(new EventTarget(), {
    isSecureContext: true,
    localStorage: {
      getItem: (key: string) => values.get(key) ?? null,
      setItem: (key: string, value: string) => values.set(key, value),
      removeItem: (key: string) => values.delete(key),
    },
  });
  vi.stubGlobal("window", target);
  await configure({ ...config, accounts: { ...accounts, persistSignIn: true } });
  return values;
}

function pair(seconds?: number) {
  const { AccessToken, IdToken } = tokens({}, seconds);
  return { AccessToken, IdToken };
}

it("exchanges the email refresh token once and stores only a login marker", async () => {
  const values = await cookieFixture();
  const challenge = await existing();
  ok({ AuthenticationResult: tokens() });
  ok(pair());
  await confirmEmailCode(challenge, "123456");
  expect(fetchMock.mock.calls.at(-1)).toEqual([
    "/auth/session",
    expect.objectContaining({
      method: "POST",
      mode: "same-origin",
      credentials: "same-origin",
      redirect: "error",
      cache: "no-store",
      body: JSON.stringify({ refreshToken: "refresh" }),
    }),
  ]);
  expect([...values]).toEqual([["eg3:login:abc123", expect.stringMatching(/^\d+$/)]]);
  expect(getAccount()?.email).toEqual(email);
  ok({ signedOut: true });
  signOut();
  expect(values.size).toBe(0);
  expect(getAccount()).toBeNull();
  await vi.waitFor(() => expect(fetchMock).toHaveBeenLastCalledWith(
    "/auth/logout", expect.objectContaining({ body: "{}", keepalive: true }),
  ));
});

it("restores after reload, coalesces rotation and signs out on a change in another tab", async () => {
  const values = await cookieFixture();
  values.set("eg3:login:abc123", "1");
  ok(pair(30));
  await restoreSignIn();
  expect(getAccount()?.email).toBe(email);
  const next = pair();
  ok(next);
  expect(await Promise.all([accessToken(), accessToken()])).toEqual([
    next.AccessToken, next.AccessToken,
  ]);
  expect(fetchMock.mock.calls.map(([url]) => url)).toEqual(["/auth/refresh", "/auth/refresh"]);
  values.clear();
  window.dispatchEvent(Object.assign(new Event("storage"), { key: "eg3:login:abc123" }));
  await expect(accessToken()).rejects.toThrow(/sign in/i);
  expect(getAccount()).toBeNull();
});

it("distinguishes service outages from an expired cookie and skips guests", async () => {
  const values = await cookieFixture();
  await restoreSignIn();
  expect(fetchMock).not.toHaveBeenCalled();
  values.set("eg3:login:abc123", "1");
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 503 }));
  await restoreSignIn();
  expect(values.size).toBe(1);
  expect(getAccount()).toBeNull();
  fetchMock.mockResolvedValueOnce(new Response(null, { status: 401 }));
  await restoreSignIn();
  expect(values.size).toBe(0);
  expect(getAccount()).toBeNull();
});

it("expires at the original sign-in deadline even if the access token lasts longer", async () => {
  const values = await cookieFixture();
  vi.useFakeTimers();
  try {
    values.set("eg3:login:abc123", "1");
    ok(pair(90000));
    await restoreSignIn();
    expect(getAccount()?.email).toBe(email);
    vi.advanceTimersByTime(86400000);
    expect(getAccount()).toBeNull();
    expect(values.size).toBe(0);
  } finally {
    vi.useRealTimers();
  }
});

it("does not attempt cookie restoration on static mirrors or insecure pages", async () => {
  await restoreSignIn();
  const values = await cookieFixture();
  values.set("eg3:login:abc123", "1");
  Object.assign(window, { isSecureContext: false });
  await restoreSignIn();
  expect(fetchMock).not.toHaveBeenCalled();
});
