import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { zipSync } from "fflate";
import { release } from "./cli.mjs";

const build = "1797819723689";
const publish = ["publish", "--confirm", build];
const rollback = ["rollback", "washu", "--confirm", build];
const hash = data => createHash("sha256").update(data).digest("hex");

function fixture(t) {
  const root = mkdtempSync(join(tmpdir(), "eg-cli-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const dir = join(root, build);
  mkdirSync(dir);
  const version = { version: build, release: "64.3.0", edition: "full" };
  const zip = zipSync({
    "browser/index.html": Buffer.from('<script src="/browser/assets/index-new.js"></script>'),
    "browser/assets/index-new.js": Buffer.from("new"),
    "browser/version.json": Buffer.from(JSON.stringify(version)),
    "browser/3Dmol-min.js": Buffer.from("3D"),
    "browser/movie-notices.txt": Buffer.from("notices"),
  });
  const pin = { build, release: version.release, sha: "a".repeat(40), checksum: hash(zip) };
  writeFileSync(join(dir, "browser.zip"), zip);
  writeFileSync(join(dir, "candidate.json"), JSON.stringify(pin));
  const calls = [];
  const fail = new Set();
  const record = step => {
    calls.push(step);
    if (fail.has(step)) throw new Error("failed " + step);
  };
  const adapter = name => () => ({
    prepare(ctx) {
      assert.equal(ctx.checksum, pin.checksum);
      assert.equal(readFileSync(join(ctx.site, "assets/index-new.js"), "utf8"), "new");
      assert.ok(!ctx.files["config.json"]);
      record(name + " backup");
    },
    publish: () => record(name + " publish"),
    restore: () => record(name + " restore"),
    close: () => record(name + " close"),
  });
  const name = host => host.endsWith(".org") ? "aws" : "washu";
  const options = {
    root, log() {}, adapters: { aws: adapter("aws"), washu: adapter("washu") },
    check: sha => assert.equal(sha, pin.sha),
    read: host => ({ previousBuild: "1797801676453", before: {
      "index.html": hash("old"), "version.json": hash("1"), "config.json": hash(name(host)),
      "assets/index-old.js": hash("script"),
    } }),
    readConfig: host => hash(name(host)),
    verify(host, files) {
      assert.equal(files["config.json"], hash(name(host)));
      assert.equal(files["assets/index-old.js"], hash("script"));
      record(name(host) + (files["assets/index-new.js"] ? " verify" : " verify old"));
    },
  };
  const receipt = name => JSON.parse(readFileSync(join(dir, name + ".json")));
  return { calls, fail, root, options, receipt, run: args => release(args, options) };
}

test("rejects missing confirmations, competing runs, stale builds and a changed main", async t => {
  const f = fixture(t);
  for (const args of [["publish", build], ["publish", "--confirm", "../" + build], ["rollback", "other", "--confirm", build]]) {
    await assert.rejects(f.run(args), /--confirm/);
  }
  const active = join(f.root, "active");
  writeFileSync(active, "other release");
  await assert.rejects(f.run(publish), /EEXIST/);
  rmSync(active);
  const oldRead = f.options.read;
  f.options.read = () => ({ previousBuild: build });
  await assert.rejects(f.run(publish), /newer/);
  assert.deepEqual(f.calls, []);
  f.options.read = oldRead;
  let checks = 0;
  f.options.check = () => { if (++checks === 2) throw new Error("main changed"); };
  await assert.rejects(f.run(publish), /main changed/);
  assert.deepEqual(f.calls, ["aws backup", "aws close"]);
});

test("a bad AWS verification restores AWS and stops before WashU", async t => {
  const f = fixture(t);
  f.fail.add("aws verify");
  await assert.rejects(f.run(publish), /failed aws verify/);
  assert.deepEqual(f.calls, ["aws backup", "aws publish", "aws verify", "aws restore", "aws verify old", "aws close"]);
  assert.equal(f.receipt("aws").status, "restored");
});

test("retry after failed SSH login rechecks AWS without republishing, then verifies both sites read-only", async t => {
  const f = fixture(t);
  f.fail.add("washu backup");
  await assert.rejects(f.run(publish), /failed washu backup/);
  assert.deepEqual(f.calls, ["aws backup", "aws publish", "aws verify", "aws close", "washu backup", "washu close"]);
  f.fail.clear();
  f.calls.length = 0;
  await f.run(publish);
  await f.run(["verify", build]);
  assert.deepEqual(f.calls, ["aws verify", "washu backup", "washu publish", "washu verify", "washu close",
    "aws verify", "washu verify"]);
  assert.equal(f.receipt("washu").status, "verified");
});

test("an interrupted recovery requires explicit rollback and preserves later site settings", async t => {
  const f = fixture(t);
  f.fail.add("washu publish");
  f.fail.add("washu restore");
  await assert.rejects(f.run(publish), /Recovery could not be verified/);
  assert.equal(f.receipt("washu").status, "recovering");
  await assert.rejects(f.run(publish), /Interrupted release/);
  f.calls.length = 0;
  f.fail.clear();
  f.options.check = () => assert.fail("Rollback should work without GitHub");
  f.options.readConfig = () => hash("new settings");
  f.options.verify = (host, files) => {
    assert.equal(files["config.json"], hash("new settings"));
    assert.equal(files["index.html"], hash("old"));
  };
  await f.run(rollback);
  assert.deepEqual(f.calls, ["washu restore", "washu close"]);
  assert.equal(f.receipt("washu").status, "restored");
  assert.equal(f.receipt("aws").status, "verified");
});
