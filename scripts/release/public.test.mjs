import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import test from "node:test";
import { snapshot, verifyPublic } from "./public.mjs";

const host = "epigenomegateway.org";
const source = {
  "config.json": '{"api":"sensitive"}\n',
  "index.html": '<script type="module" crossorigin src="/browser/assets/index-BzctOpJi.js"></script>',
  "version.json": '{"version":"1797801676453"}',
  "assets/index-BzctOpJi.js": "export default 1;",
};
const hashes = files => Object.fromEntries(Object.entries(files).map(([path, bytes]) =>
  [path, createHash("sha256").update(bytes).digest("hex")]));

test("snapshots both hosts with legacy and current build metadata, retaining only hashes", async () => {
  for (const name of [host, "epigenomegateway.wustl.edu"]) {
    const files = name === host ? source : {
      ...source,
      "version.json": '{"version":"1797801676453","edition":"full","release":"64.3.0"}',
      "index.html": "<script src='/browser/assets/index-BzctOpJi.js'></script>",
    };
    const calls = [];
    const result = await snapshot(name, async (url, options) => {
      calls.push({ url, options });
      return new Response(files[new URL(url).pathname.slice("/browser/".length)]);
    });
    assert.deepEqual(result, { previousBuild: "1797801676453", before: hashes(files) });
    assert.deepEqual(calls.map(call => call.url).sort(),
      Object.keys(files).map(path => "https://" + name + "/browser/" + path).sort());
    for (const { options } of calls) {
      assert.equal(options.credentials, "omit");
      assert.equal(options.redirect, "error");
      assert.ok(options.signal instanceof AbortSignal);
    }
  }
});

test("rejects unsafe or ambiguous entry scripts and broken configuration before fetching JS", async () => {
  for (const overrides of [
    { "index.html": '<script src="/browser/assets/index-../../x.js"></script>' },
    { "index.html": source["index.html"].repeat(2) },
    { "config.json": "sensitive invalid json" },
    { "version.json": '{"version":"sensitive"}' },
  ]) {
    const calls = [];
    await assert.rejects(snapshot(host, async url => {
      calls.push(url);
      return new Response({ ...source, ...overrides }[new URL(url).pathname.slice("/browser/".length)]);
    }), error => !error.message.includes("sensitive") && /invalid|expected/.test(error.message));
    assert.equal(calls.length, 3);
  }
});

test("rejects unknown hosts and unsafe manifests before making any requests", async () => {
  let calls = 0;
  const fetcher = async () => { calls++; return new Response(""); };
  await assert.rejects(snapshot(host + "@attacker.example", fetcher), /host/);
  await assert.rejects(verifyPublic(host + "/..", hashes(source), fetcher), /host/);
  for (const path of ["", "/a", "a//b", "..", "%2e%2e", "a/../b", "a\\b", "a?b", "a#b", "http://example.org"]) {
    await assert.rejects(verifyPublic(host, hashes({ ...source, [path]: "" }), fetcher), /manifest/);
  }
  await assert.rejects(verifyPublic(host, {}, fetcher), /manifest/);
  await assert.rejects(verifyPublic(host, { ...hashes(source), "a": "oops" }, fetcher), /manifest/);
  assert.equal(calls, 0);
});

test("checks every file plus the landing page with bounded concurrency and retries stale bytes", async () => {
  const files = { ...source };
  for (let i = 0; i < 13; i++) files["assets/genomes/a." + i + ".bin"] = Buffer.from([255, i]);
  let active = 0, peak = 0;
  const calls = [];
  await verifyPublic(host, hashes(files), async url => {
    const path = new URL(url).pathname.slice("/browser/".length);
    const stale = path === "" && !calls.includes(path);
    calls.push(path);
    peak = Math.max(peak, ++active);
    await new Promise(resolve => setImmediate(resolve));
    active--;
    return new Response(stale ? "stale" : files[path || "index.html"]);
  });
  assert.ok(peak > 1 && peak <= 6);
  assert.deepEqual(calls.sort(), [...Object.keys(files), "", ""].sort());
});

test("reports failures by path without leaking bodies, exception text or redirect targets", async () => {
  const calls = [];
  await assert.rejects(verifyPublic(host, hashes(source), async url => {
    const path = new URL(url).pathname.slice("/browser/".length);
    calls.push(path);
    if (path === "config.json") return new Response("sensitive", { status: 503 });
    if (path === "version.json") return Response.redirect("https://example.com/sensitive");
    if (path.includes("assets/")) throw new Error("sensitive");
    return new Response(path ? source[path] : "sensitive");
  }), error => {
    assert.match(error.message, /config\.json.*HTTP 503/);
    assert.match(error.message, /version\.json.*HTTP 302/);
    assert.match(error.message, /index-BzctOpJi\.js.*request failed/);
    assert.match(error.message, /\/browser\/ .*SHA-256 mismatch/);
    assert.doesNotMatch(error.message, /sensitive/);
    return true;
  });
  assert.equal(calls.filter(path => path === "config.json").length, 3);
  assert.equal(calls.filter(path => path === "version.json").length, 1);
});
