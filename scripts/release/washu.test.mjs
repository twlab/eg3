import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync,
  rmSync, statSync, symlinkSync, writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { washu } from "./washu.mjs";

const host = "epigenomegateway.wustl.edu";
const hashes = files => Object.fromEntries(Object.entries(files).map(([name, text]) =>
  [name, createHash("sha256").update(text).digest("hex")]));

function fixture(t, legacyPaths = false) {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), "eg3-washu-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const site = join(dir, "build");
  const root = join(dir, "public/browser");
  const id = "1234567890abcdef12345678";
  const stage = join(dir, "eg3-release-" + id);
  const old = {
    "config.json": "settings", "index.html": "old page", "version.json": "1", "assets/index-old.js": "old",
  };
  const next = {
    "index.html": "new page", "version.json": "2", "assets/index-new.js": "new",
    "assets/genomes/example.json": "genome", "3Dmol-min.js": "new 3D", "favicon.ico": "icon",
  };
  for (const [base, files] of [[root, { ...old, "3Dmol-min.js": "old 3D", "favicon.ico": "icon" }], [site, next]]) {
    for (const [name, text] of Object.entries(files)) {
      mkdirSync(dirname(join(base, name)), { recursive: true });
      writeFileSync(join(base, name), text);
    }
  }
  const ctx = { id, dir, site, before: hashes(old), files: hashes(next) };
  const read = name => readFileSync(join(root, name), "utf8");
  const writes = () => existsSync(join(dir, "writes")) ? readFileSync(join(dir, "writes"), "utf8").trim().split("\n") : [];
  const connections = [];
  // Only python3 runs locally. Redirect the fixed public path to a fixture and
  // observe atomic renames, optionally interrupting a publish before version.json.
  function run(program, args, options) {
    assert.ok(args.includes("User=maintainer"));
    if (program === "scp") {
      assert.equal(args.at(-1), host + ":eg3-release-" + id + "/candidate");
      return cpSync(args.at(-2), join(stage, "candidate"), { recursive: true });
    }
    assert.equal(program, "ssh");
    if (!options.input) {
      assert.equal(args.at(-1), host);
      connections.push(args.includes("-MNf") ? "login" : args.at(-2));
      return;
    }
    assert.deepEqual(args.slice(-2), [host, "python3 -"]);
    const input = options.input.replace('Path("/var/www/html/browser")', "Path('public/browser').resolve()");
    assert.ok(!input.includes("/var/www"));
    return execFileSync("python3", ["-"], {
      cwd: dir, env: { ...process.env, HOME: dir }, stdio: "pipe", encoding: "utf8",
      input: `import os, sys
from pathlib import Path
# Before Python 3.6, resolve() required every component to exist and
# filesystem calls such as os.replace() needed strings.
legacy_paths = ${legacyPaths ? "True" : "False"}
if legacy_paths and sys.version_info >= (3, 6):
    resolve = Path.resolve
    Path.resolve = lambda self: resolve(self, strict=True)
rename = os.replace
def record(src, dst):
    if legacy_paths:
        assert isinstance(src, str) and isinstance(dst, str)
    name = os.path.relpath(dst, "public/browser")
    if name == "version.json" and os.path.exists("interrupt"):
        raise OSError()
    rename(src, dst)
    with open("writes", "a") as log:
        print(name, file=log)
os.replace = record
` + input,
    });
  }
  function open() {
    const adapter = washu(run, "maintainer");
    t.after(adapter.close);
    return adapter;
  }
  return { ctx, root, read, writes, stage, connections, open, ...open() };
}

test("WashU stages privately and switches the page and version last in both directions", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  assert.equal(statSync(f.stage).mode & 0o777, 0o700);
  assert.equal(readFileSync(join(f.stage, "before/config.json"), "utf8"), "settings");
  assert.deepEqual(f.writes(), []);
  f.publish(f.ctx);
  assert.deepEqual(f.writes().slice(-2), ["index.html", "version.json"]);
  assert.equal(f.read("assets/genomes/example.json"), "genome");
  assert.equal(statSync(join(f.root, "assets/genomes")).mode & 0o777, 0o755);
  assert.equal(f.read("assets/index-old.js"), "old");
  assert.equal(f.read("3Dmol-min.js"), "new 3D");
  assert.equal(f.read("config.json"), "settings");
  assert.equal(statSync(join(f.root, "index.html")).mode & 0o777, 0o644);
  f.close();
  rmSync(join(f.stage, "candidate"), { recursive: true });
  writeFileSync(join(f.root, "config.json"), "admin update");
  writeFileSync(join(f.root, "favicon.ico"), "unrelated update");
  f.open().restore(f.ctx);
  assert.equal(f.read("favicon.ico"), "unrelated update");
  assert.deepEqual(f.writes().slice(5), ["3Dmol-min.js", "index.html", "version.json"]);
  assert.equal(f.read("assets/index-new.js"), "new");
  assert.equal(f.read("3Dmol-min.js"), "old 3D");
  assert.equal(f.read("version.json"), "1");
  assert.equal(f.read("config.json"), "admin update");
  assert.deepEqual(f.connections, ["login", "exit", "login"]);
});

test("WashU can create a stage and nested assets with strict Python 3.5 paths", t => {
  const f = fixture(t, true);
  f.prepare(f.ctx);
  f.publish(f.ctx);
  assert.equal(f.read("assets/genomes/example.json"), "genome");
  assert.equal(f.read("version.json"), "2");
  f.restore(f.ctx);
  assert.equal(f.read("version.json"), "1");
  assert.equal(f.read("config.json"), "settings");
});

test("WashU can recover from an interruption between metadata writes", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  writeFileSync(join(f.ctx.dir, "interrupt"), "");
  assert.throws(() => f.publish(f.ctx), /publish failed/);
  assert.equal(f.read("index.html"), "new page");
  assert.equal(f.read("version.json"), "1");
  f.restore(f.ctx);
  f.restore(f.ctx);
  assert.equal(f.read("index.html"), "old page");
  assert.equal(f.read("3Dmol-min.js"), "old 3D");
});

test("WashU refuses a stale baseline, changed candidate or corrupted backup", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  for (const file of [join(f.root, "config.json"), join(f.root, "3Dmol-min.js"),
    join(f.stage, "candidate/3Dmol-min.js"), join(f.stage, "before/assets/index-old.js")]) {
    const original = readFileSync(file);
    writeFileSync(file, "unexpected");
    assert.throws(() => f.publish(f.ctx), /publish failed/);
    writeFileSync(file, original);
  }
  assert.deepEqual(f.writes(), []);
  f.publish(f.ctx);
  const writes = f.writes();
  for (const file of [join(f.root, "index.html"), join(f.root, "version.json"),
    join(f.root, "assets/index-old.js"), join(f.root, "3Dmol-min.js"),
    join(f.stage, "before/3Dmol-min.js")]) {
    const original = readFileSync(file);
    writeFileSync(file, "unexpected");
    assert.throws(() => f.restore(f.ctx), /restore failed/);
    writeFileSync(file, original);
  }
  assert.deepEqual(f.writes(), writes);
});

test("WashU rejects unsafe transfers and detects unexpected staged bytes", t => {
  const f = fixture(t);
  assert.throws(() => washu(assert.fail, "user@other-host"), /Invalid EG3_WASHU_USER/);
  assert.throws(() => f.prepare({ ...f.ctx, id: "../outside" }), /transaction ID/);
  writeFileSync(join(f.ctx.site, "config.json"), "unintended config");
  assert.throws(() => f.prepare(f.ctx), /Unexpected WashU/);
  rmSync(join(f.ctx.site, "config.json"));
  symlinkSync(f.root, join(f.ctx.site, "extra"));
  assert.throws(() => f.prepare(f.ctx), /Unexpected WashU/);
  assert.deepEqual(f.connections, []);
  rmSync(join(f.ctx.site, "extra"));
  writeFileSync(join(f.ctx.site, "index.html"), "changed");
  assert.throws(() => f.prepare(f.ctx), /prepare failed/);
  assert.deepEqual(f.writes(), []);
});

test("WashU refuses redirected asset paths before any live write", t => {
  const f = fixture(t);
  f.prepare(f.ctx);
  symlinkSync(f.ctx.dir, join(f.root, "assets/genomes"));
  assert.throws(() => f.publish(f.ctx), /publish failed/);
  assert.deepEqual(f.writes(), []);
  assert.ok(!existsSync(join(f.ctx.dir, "example.json")));
});
