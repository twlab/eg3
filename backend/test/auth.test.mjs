import { strict as assert } from "node:assert";
import { test } from "node:test";
import { handleAuth } from "../api/auth/service.mjs";

const config = { SESSION_ORIGIN: "https://browser.example.org", CLIENT_ID: "client" };
const headers = {
  origin: config.SESSION_ORIGIN,
  "content-type": "application/json",
  "sec-fetch-site": "same-origin",
};
const cookie = "__Host-eg3-refresh=previous.token==";
const cleared = ["__Host-eg3-refresh=; Max-Age=0; Path=/; Secure; HttpOnly; SameSite=Strict"];
const session = {
  routeKey: "POST /auth/session", headers, body: JSON.stringify({ refreshToken: "initial.token" }),
};
const refresh = {
  routeKey: "POST /auth/refresh", headers, body: "{}", cookies: [cookie],
};
const logout = { ...refresh, routeKey: "POST /auth/logout" };

function tokens(auth_time) {
  const payload = Buffer.from(JSON.stringify({ auth_time })).toString("base64url");
  return { AccessToken: "access", IdToken: "header." + payload + ".signature" };
}

test("login and reload rotate a host-only cookie for the remaining sign-in lifetime", async () => {
  const credentials = tokens(Math.floor(Date.now() / 1000) - 3600);
  const calls = [];
  const cognito = {
    async getTokensFromRefreshToken(input) {
      calls.push(input);
      return { AuthenticationResult: { ...credentials, RefreshToken: "rotated.token==", ExpiresIn: 900 } };
    },
  };
  for (const event of [
    { ...session, cookies: [cookie] },
    {
      ...refresh, cookies: ["other=foo; " + cookie + ", unrelated=bar"],
      body: Buffer.from("{}").toString("base64"), isBase64Encoded: true,
      headers: { origin: headers.origin, "content-type": "application/json; charset=utf-8" },
    },
  ]) {
    const response = await handleAuth(event, cognito, config);
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["cache-control"], "no-store");
    assert.equal(response.headers["access-control-allow-credentials"], undefined);
    assert.deepEqual(JSON.parse(response.body), credentials);
    assert.equal(response.cookies.length, 1);
    const match = response.cookies[0].match(
      /^__Host-eg3-refresh=rotated\.token==; Max-Age=(\d+); Path=\/; Secure; HttpOnly; SameSite=Strict$/,
    );
    assert.ok(match && Number(match[1]) <= 82800 && Number(match[1]) >= 82795);
  }
  assert.deepEqual(calls, [
    { ClientId: config.CLIENT_ID, RefreshToken: "initial.token" },
    { ClientId: config.CLIENT_ID, RefreshToken: "previous.token==" },
  ]);
});

test("a second trusted site can sign in, refresh and sign out without broadening origin checks", async () => {
  const second = "https://mirror.example.org";
  const both = { ...config, ADDITIONAL_SESSION_ORIGIN: second };
  const cognito = {
    async getTokensFromRefreshToken() {
      const result = tokens(Math.floor(Date.now() / 1000));
      return { AuthenticationResult: { ...result, RefreshToken: "rotated" } };
    },
    async revokeToken() {},
  };
  for (const event of [session, refresh, logout]) {
    const request = (origin, site = "same-origin") => ({
      ...event, headers: { ...headers, origin, "sec-fetch-site": site },
    });
    for (const origin of [headers.origin, second]) {
      const response = await handleAuth(request(origin), cognito, both);
      assert.equal(response.statusCode, 200);
      assert.doesNotMatch(response.cookies[0], /Domain=/i);
    }
    for (const settings of [config, { ...config, ADDITIONAL_SESSION_ORIGIN: "" }, both]) {
      for (const origin of [undefined, "", "null", second + "/", second + ".other.org", headers.origin + "," + second]) {
        const response = await handleAuth(request(origin), cognito, settings);
        assert.equal(response.statusCode, 403);
        assert.equal(response.cookies, undefined);
      }
    }
    for (const settings of [config, { ...both, SESSION_ORIGIN: "" }]) {
      assert.equal((await handleAuth(request(second), cognito, settings)).statusCode, 403);
    }
    for (const site of ["", "same-site", "cross-site"]) {
      assert.equal((await handleAuth(request(second, site), cognito, both)).statusCode, 403);
    }
  }
});

test("invalid requests cannot exchange tokens or clear a valid cookie", async () => {
  const calls = [];
  const cognito = {
    revokeToken: (input) => calls.push(input),
    getTokensFromRefreshToken: (input) => calls.push(input),
  };
  for (const event of [session, refresh, logout]) {
    for (const [patch, status] of [
      [{ routeKey: event.routeKey.replace("POST", "GET") }, 404],
      [{ headers: undefined }, 403],
      [{ headers: { ...headers, origin: "https://other.example.org" } }, 403],
      [{ headers: { ...headers, origin: headers.origin + ",https://other.example.org" } }, 403],
      [{ headers: { ...headers, "sec-fetch-site": "same-site" } }, 403],
      [{ headers: { ...headers, "content-type": "text/plain" } }, 415],
      [{ headers: { origin: headers.origin } }, 415],
      [{ body: undefined }, 400],
      [{ body: "not-json" }, 400],
      [{ body: "[]" }, 400],
      [{ body: '{"refreshToken":"secret","ClientId":"other"}' }, 400],
    ]) {
      const response = await handleAuth({ ...event, ...patch }, cognito, config);
      assert.equal(response.statusCode, status);
      assert.equal(response.headers["cache-control"], "no-store");
      assert.equal(response.cookies, undefined);
      assert.doesNotMatch(response.body, /secret|initial|previous/);
    }
    assert.equal((await handleAuth(event, cognito, {})).statusCode, 403);
  }
  for (const refreshToken of [undefined, null, "", "invalid\r\n", "a".repeat(3801)]) {
    const request = { ...session, body: JSON.stringify({ refreshToken }) };
    assert.equal((await handleAuth(request, cognito, config)).statusCode, 400);
  }
  assert.deepEqual(calls, []);
});

test("missing, ambiguous and expired credentials clear the cookie without disclosing tokens", async () => {
  const calls = [];
  const cognito = { getTokensFromRefreshToken: (input) => calls.push(input) };
  function expired(response) {
    assert.equal(response.statusCode, 401);
    assert.deepEqual(response.cookies, cleared);
    assert.doesNotMatch(response.body, /previous|secret/);
  }
  for (const cookies of [undefined, [], ["other=x"], [cookie, cookie], [cookie + " bad"]]) {
    expired(await handleAuth({ ...refresh, cookies }, cognito, config));
  }
  assert.deepEqual(calls, []);
  for (const name of ["NotAuthorizedException", "RefreshTokenReuseException", "UserNotFoundException"]) {
    expired(await handleAuth(refresh, {
      async getTokensFromRefreshToken() { throw Object.assign(new Error("secret"), { name }); },
    }, config));
  }
  const old = tokens(Math.floor(Date.now() / 1000) - 86400);
  expired(await handleAuth(refresh, {
    async getTokensFromRefreshToken() {
      return { AuthenticationResult: { ...old, RefreshToken: "secret" } };
    },
  }, config));
});

test("provider failures or incomplete rotation preserve the last cookie", async () => {
  for (const getTokensFromRefreshToken of [
    async () => { throw Object.assign(new Error("secret"), { name: "TooManyRequestsException" }); },
    async () => { throw new Error("secret"); },
    async () => ({ AuthenticationResult: tokens(123) }),
    async () => ({ AuthenticationResult: { ...tokens(null), RefreshToken: "secret" } }),
    async () => ({ AuthenticationResult: { ...tokens(123), RefreshToken: "secret; extra=value" } }),
  ]) {
    const response = await handleAuth(refresh, { getTokensFromRefreshToken }, config);
    assert.equal(response.statusCode, 503);
    assert.equal(response.cookies, undefined);
    assert.doesNotMatch(response.body, /secret|previous/);
  }
});

test("logout revokes the current cookie and always clears it, even offline or already signed out", async () => {
  const calls = [];
  const cognito = {
    async revokeToken(input) {
      calls.push(input);
      throw new Error("secret");
    },
  };
  for (const event of [logout, { ...logout, cookies: undefined }]) {
    const response = await handleAuth(event, cognito, config);
    assert.equal(response.statusCode, 200);
    assert.deepEqual(response.cookies, cleared);
    assert.deepEqual(JSON.parse(response.body), { signedOut: true });
  }
  assert.deepEqual(calls, [{ ClientId: config.CLIENT_ID, Token: "previous.token==" }]);
});
