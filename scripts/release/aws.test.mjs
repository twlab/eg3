import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import test from "node:test";
import { aws } from "./aws.mjs";

const digest = data => createHash("sha256").update(data).digest("hex");
const hashes = files => Object.fromEntries(Object.entries(files).map(([k, data]) => [k, digest(data)]));
const bucket = "epigenomegateway.org";
const target = "s3://" + bucket + "/browser/";
const tag = data => '"' + digest(data).slice(0, 32) + '"';

function fixture(t) {
  const dir = mkdtempSync(join(tmpdir(), "eg-aws-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const site = join(dir, "build");
  const previous = { "config.json": "custom", "index.html": "page1", "version.json": "1", "assets/index-old.js": "old" };
  const original = { ...previous, "favicon.ico": "icon", "3Dmol-min.js": "original" };
  const next = { "index.html": "page2", "version.json": "2", "favicon.ico": "icon", "assets/index-new.js": "new",
    "assets/genomes/hg38.json": "genes", "3Dmol-min.js": "changed" };
  const ctx = { dir, site, files: hashes(next), before: hashes(previous) };
  const live = { ...original };
  const writes = [];
  function copy(folder, files) {
    for (const [key, data] of Object.entries(files)) {
      mkdirSync(dirname(join(folder, key)), { recursive: true });
      writeFileSync(join(folder, key), data);
    }
  }
  copy(site, next);
  const run = (service, action, ...args) => {
    const get = flag => args[args.indexOf(flag) + 1];
    const name = get("--key")?.slice(8);
    if (service === "s3api") assert.equal(get("--bucket"), bucket);
    switch (service + " " + action) {
      case "cloudfront get-distribution-config":
        return JSON.stringify({ Enabled: true, Aliases: { Items: [bucket] },
          Origins: { Items: [{ DomainName: bucket + ".s3-website-us-east-1.amazonaws.com", Id: "static" }] },
          DefaultCacheBehavior: { TargetOriginId: "static" }, CacheBehaviors: {} });
      case "s3api head-object":
        assert.ok(live[name]);
        return JSON.stringify({ ContentType: name === "index.html" ? "text/html" : "application/json", CacheControl: "no-cache" });
      case "s3api list-objects-v2":
        assert.equal(get("--prefix"), "browser/");
        return JSON.stringify({ Contents: Object.entries(live).map(([key, value]) => ({
          Key: "browser/" + key, Size: value.length, ETag: tag(value),
        })) });
      case "s3 sync":
        assert.equal(args[0], target);
        return copy(args[1], live);
      case "s3 cp":
        assert.equal(args[1], "-");
        return live[args[0].slice(target.length)];
      case "s3api put-object": {
        assert.ok(get("--key").startsWith("browser/"));
        assert.notEqual(name, "config.json");
        if (live[name]) assert.equal(get("--if-match"), tag(live[name]));
        else assert.equal(get("--if-none-match"), "*");
        if (["index.html", "version.json"].includes(name)) assert.equal(get("--cache-control"), "no-cache");
        const bytes = readFileSync(get("--body"));
        assert.equal(get("--checksum-sha256"), createHash("sha256").update(bytes).digest("base64"));
        writes.push(name);
        live[name] = bytes.toString();
        return;
      }
      case "cloudfront create-invalidation":
        assert.deepEqual(args.slice(-2), ["/browser", "/browser/*"]);
        writes.push("invalidate");
        return '{"Invalidation":{"Id":"check"}}';
      case "cloudfront wait":
        assert.equal(args[0], "invalidation-completed");
        assert.equal(get("--id"), "check");
        writes.push("wait");
        return;
      default: assert.fail("Unexpected AWS operation " + action);
    }
  };
  return { ctx, live, original, next, writes, run, ...aws(run) };
}

test("uploads verified assets first, switches last, waits for invalidation and safely recovers", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  assert.deepEqual(f.writes, []);
  f.publish(f.ctx);
  assert.deepEqual(f.live, { ...f.original, ...f.next });
  const controls = ["index.html", "version.json", "invalidate", "wait"];
  assert.deepEqual(f.writes, ["assets/index-new.js", "assets/genomes/hg38.json", "3Dmol-min.js", ...controls]);
  f.live["config.json"] = "admin";
  f.live["favicon.ico"] = "updated";
  aws(f.run).restore(f.ctx);
  assert.deepEqual(f.writes.slice(7), ["3Dmol-min.js", ...controls]);
  assert.deepEqual(f.live, { ...f.next, ...f.original, "config.json": "admin", "favicon.ico": "updated" });
});

test("rejects stale backups, changed configuration, and mismatched origins before switching", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  for (const name of ["index.html", "config.json", "assets/index-new.js"]) {
    f.live[name] = "someone else";
    assert.throws(() => f.publish(f.ctx), /changed/);
    if (f.original[name]) f.live[name] = f.original[name];
  }
  assert.deepEqual(f.writes, []);
  const other = fixture(t);
  other.live["version.json"] = "0";
  assert.throws(() => other.prepare(other.ctx), /differs/);
});

test("recovers a partial page switch but refuses later builds and damaged backups", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  f.publish(f.ctx);
  const count = f.writes.length;
  delete f.live["assets/index-old.js"];
  assert.throws(() => f.restore(f.ctx), /changed before switch/);
  f.live["assets/index-old.js"] = "old";
  f.live["version.json"] = "3";
  assert.throws(() => f.restore(f.ctx), /later change/);
  f.live["version.json"] = "1";
  const file = join(f.ctx.dir, "before/index.html");
  writeFileSync(file, "bad");
  assert.throws(() => f.restore(f.ctx), /Bad S3 backup/);
  assert.equal(f.writes.length, count);
  writeFileSync(file, "page1");
  f.restore(f.ctx);
  assert.deepEqual(f.writes.slice(count), ["3Dmol-min.js", "index.html", "invalidate", "wait"]);
  assert.equal(f.live["version.json"], "1");
});

test("only the bundled example and SQLite worker assets get graph content types", t => {
  const f = fixture(t);
  const expected = {
    "assets/sqlite3-Con_VOcu.wasm": "application/wasm",
    "assets/micb-kir3dl1.gbz-CvgZ8aN-.db": "application/octet-stream",
  };
  for (const name of Object.keys(expected)) {
    writeFileSync(join(f.ctx.site, name), "fixture");
    f.ctx.files[name] = digest("fixture");
  }
  f.prepare(f.ctx);
  const seen = {};
  aws((service, action, ...args) => {
    if (action === "put-object") {
      const name = args[args.indexOf("--key") + 1].slice("browser/".length);
      if (name in expected) seen[name] = args[args.indexOf("--content-type") + 1];
    }
    return f.run(service, action, ...args);
  }).publish(f.ctx);
  assert.deepEqual(seen, expected);
  for (const name of ["assets/private.db", "assets/other-deadbeef.wasm", "micb-kir3dl1.gbz-deadbeef.db"]) {
    const bad = fixture(t);
    bad.ctx.files[name] = digest("private");
    assert.throws(() => bad.prepare(bad.ctx), /Unexpected release file/);
    assert.deepEqual(bad.writes, []);
  }
});
