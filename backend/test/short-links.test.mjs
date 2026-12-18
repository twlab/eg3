import { strict as assert } from "node:assert";
import { test } from "node:test";
import { handleShortLink } from "../api/short-links/service.mjs";

const origin = "https://mirror.example.org";
const snapshot = {
  genomeId: "hg38",
  title: "Chromatin β 🔬",
  bundleId: null,
  tracks: [{ type: "ruler", id: "track-1", fileObj: "", files: [] }],
};

function link(view = snapshot, path = "/browser/") {
  const blob = Buffer.from(JSON.stringify(view))
    .toString("base64")
    .replaceAll("+", ".")
    .replaceAll("/", "_")
    .replaceAll("=", "-");
  return `${origin}${path}?blob=${blob}`;
}

function request(url = link()) {
  return { headers: { origin }, body: JSON.stringify({ url }) };
}

const token = "synthetic-test-token";
function fixture() {
  const calls = [];
  let reads = 0;
  const options = {
    async getToken() {
      reads++;
      return token;
    },
    async fetchImpl(url, options) {
      calls.push({ url, options });
      return Response.json({ data: { tiny_url: "https://tiny.one/abc-123", url: link() } });
    },
  };
  return { options, calls, reads: () => reads };
}

test("shortens a valid browser view without forwarding caller headers or returning upstream data", async () => {
  const { options, calls, reads } = fixture();
  const event = request();
  event.headers.cookie = "local";
  event.headers.authorization = "Bearer incoming";
  const response = await handleShortLink(event, options);
  assert.equal(response.statusCode, 200);
  assert.deepEqual(JSON.parse(response.body), { shortUrl: "https://tiny.one/abc-123" });
  assert.equal(reads(), 1);
  assert.equal(calls.length, 1);
  const [call] = calls;
  assert.equal(call.url, "https://api.tinyurl.com/create");
  assert.equal(call.options.method, "POST");
  assert.equal(call.options.redirect, "error");
  assert.ok(call.options.signal instanceof AbortSignal);
  assert.deepEqual(call.options.headers, {
    Authorization: `Bearer ${token}`,
    Accept: "application/json",
    "Content-Type": "application/json",
  });
  assert.deepEqual(JSON.parse(call.options.body), { url: link(), domain: "tiny.one" });
});

test("respects the configured browser path and accepts tinyurl.com aliases", async () => {
  const { options } = fixture();
  options.browserPath = "/genomics/eg3/";
  options.fetchImpl = async () =>
    Response.json({ data: { tiny_url: "https://tinyurl.com/one_2" } });
  assert.equal((await handleShortLink(request(), options)).statusCode, 400);
  const response = await handleShortLink(request(link(snapshot, options.browserPath)), options);
  assert.equal(response.statusCode, 200);
  assert.equal(JSON.parse(response.body).shortUrl, "https://tinyurl.com/one_2");
});

test("rejects non-view links, credentials, extra parameters and malformed encodings before reading the token", async () => {
  const { options, calls, reads } = fixture();
  const full = link();
  for (const url of [
    null,
    123,
    [full],
    "/browser/?blob=data",
    full.replace("https:", "http:"),
    full.replace(origin, origin + ".other.example"),
    full.replace(origin, origin + ":8443"),
    full.replace(origin, "https://user:password@mirror.example.org"),
    full.replace("/browser/", "/other/../browser/"),
    full.replace("/browser/", "/downloads/"),
    full + "#session=hidden",
    full + "&redirect=https://example.org",
    full + "&blob=other",
    full + "%",
    origin + "/browser/?bundle=abc",
    origin + "/browser/?blob=_w--",
    origin + "/browser/?blob=e31-",
    origin + "/browser/?blob=YWJj",
  ]) {
    assert.equal((await handleShortLink(request(url), options)).statusCode, 400);
  }
  for (const body of ["{", "null", "{}", JSON.stringify({ url: full, domain: "other" })]) {
    assert.equal((await handleShortLink({ ...request(), body }, options)).statusCode, 400);
  }
  assert.equal(
    (await handleShortLink({ ...request(), isBase64Encoded: true }, options)).statusCode,
    400,
  );
  assert.equal((await handleShortLink(request("a".repeat(256 * 1024)), options)).statusCode, 413);
  assert.equal(reads(), 0);
  assert.deepEqual(calls, []);
});

test("blocks non-browser data, private session fields and local file tracks", async () => {
  const { options, calls, reads } = fixture();
  for (const view of [
    {},
    [],
    { genomeId: "hg38" },
    { ...snapshot, genomeId: " " },
    { ...snapshot, tracks: [null] },
    { ...snapshot, tracks: ["not a track"] },
    { ...snapshot, tracks: [{ type: "wig", fileObj: {} }] },
    { ...snapshot, tracks: [{ type: "matplot", tracks: [{ name: "local", files: [{}] }] }] },
    { ...snapshot, id: "local-session" },
    { ...snapshot, bundleId: "legacy" },
    { ...snapshot, sessionId: "private" },
    { ...snapshot, customTracksPool: [] },
    { ...snapshot, editToken: "secret" },
    { ...snapshot, tracks: [{ type: "wig", options: { editToken: "secret" } }] },
    { ...snapshot, title: origin + "/browser/#session=" + "a".repeat(32) + "." + "b".repeat(43) },
    { ...snapshot, ownerToken: "secret" },
    { ...snapshot, remote: { readToken: "secret" } },
    { ...snapshot, tracks: [{ type: "wig", headers: { Authorization: "secret" } }] },
  ]) {
    assert.equal((await handleShortLink(request(link(view)), options)).statusCode, 400);
  }
  assert.equal(reads(), 0);
  assert.deepEqual(calls, []);
});

test("token failures never issue requests or disclose secret details", async () => {
  const { options, calls } = fixture();
  for (const getToken of [
    async () => "",
    async () => "broken\nsecret",
    async () => {
      throw new Error(token);
    },
  ]) {
    const result = await handleShortLink(request(), { ...options, getToken });
    assert.equal(result.statusCode, 503);
    assert.deepEqual(JSON.parse(result.body), { error: "Link shortening unavailable" });
  }
  assert.deepEqual(calls, []);
});

test("provider errors, redirects, unsafe aliases and timeouts return a generic failure", async () => {
  const { options } = fixture();
  for (const response of [
    Response.json({ error: token }, { status: 429 }),
    new Response("malformed"),
    Response.json({ data: null }),
    {
      ok: true,
      redirected: true,
      json: async () => ({ data: { tiny_url: "https://tiny.one/valid" } }),
    },
    ...[
      "http://tiny.one/a",
      "https://tiny.one.example/a",
      "https://user@tiny.one/a",
      "https://tiny.one/a?q=secret",
      "https://tinyurl.com/a#fragment",
      "https://tiny.one/a/b",
      "https://tiny.one/",
    ].map((tiny_url) => Response.json({ data: { tiny_url } })),
    new DOMException(token, "TimeoutError"),
  ]) {
    const fetchImpl = async () => {
      if (response instanceof Error) throw response;
      return response;
    };
    const result = await handleShortLink(request(), { ...options, fetchImpl });
    assert.equal(result.statusCode, 502);
    assert.deepEqual(JSON.parse(result.body), { error: "Link shortening failed" });
  }
});
