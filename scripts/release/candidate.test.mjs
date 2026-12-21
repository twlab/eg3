import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { zipSync } from "fflate";
import { candidate, eligible, prepare } from "./candidate.mjs";

const sha = "7".repeat(40);
const build = "1797819723689";
const version = { version: build, release: "64.3.0", edition: "full" };
const hash = bytes => createHash("sha256").update(bytes).digest("hex");
const bundle = {
  "browser/index.html": '<script src="/browser/assets/index-Ab3.js"></script>',
  "browser/version.json": JSON.stringify(version),
  "browser/assets/index-Ab3.js": "export default 1",
  "browser/3Dmol-min.js": "3D",
  "browser/movie-notices.txt": "notices",
};

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "eg-candidate-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dir = join(cwd, build);
  const site = join(cwd, "stage");
  mkdirSync(site);
  mkdirSync(join(cwd, "eg-browser/dist"), { recursive: true });
  mkdirSync(join(cwd, "dist"));
  const name = "eg3-browser-64.3.0-" + build;
  const archive = join(cwd, "dist", name + ".zip");
  const steps = [];
  const run = (cmd, [arg]) => {
    if (cmd === "git") return arg === "status" ? "" : sha;
    assert.equal(cmd, process.execPath);
    steps.push(arg);
    if (arg.endsWith("package-browser.mjs")) {
      const bytes = zipSync(Object.fromEntries(Object.entries(bundle).map(([k, v]) => [k, Buffer.from(v)])));
      writeFileSync(join(cwd, "eg-browser/dist/version.json"), JSON.stringify(version));
      writeFileSync(archive, bytes);
      writeFileSync(join(cwd, "dist", name + ".sha256"), hash(bytes) + "  " + name + ".zip\n");
    }
  };
  return { cwd, run, steps, dir, site, archive };
}

test("prepares once and restages the tested bytes independently of dist", t => {
  const f = fixture(t);
  const info = prepare(f.cwd, f);
  assert.deepEqual(f.steps, ["eg-browser/scripts/package-browser.mjs", "scripts/check-tools.mjs",
    "scripts/check-panels.mjs", "scripts/verify-browser.mjs"]);
  assert.deepEqual(info, { build, sha, release: version.release, checksum: hash(readFileSync(f.archive)) });
  writeFileSync(f.archive, "newer build");
  const { files } = candidate(f.dir, build, f.site);
  for (const [key, value] of Object.entries(bundle)) {
    const name = key.slice("browser/".length);
    assert.equal(files[name], hash(value));
    assert.equal(readFileSync(join(f.site, name), "utf8"), value);
  }
  assert.throws(() => candidate(f.dir, build, f.site), /empty staging/);
  assert.throws(() => prepare(f.cwd, f), /EEXIST/);
  writeFileSync(join(f.dir, "browser.zip"), "damaged");
  assert.throws(() => candidate(f.dir, build, f.site), /checksum/);
});

test("never pins a dirty, changed or untested build", t => {
  for (const reason of ["dirty", "changed", "rebuilt", "failed"]) {
    const f = fixture(t);
    assert.throws(() => prepare(f.cwd, { cwd: f.cwd, run(cmd, args) {
      if (args[0] === "status" && reason === "dirty") return "?? untracked";
      if (args[0] === "rev-parse" && f.steps.length && reason === "changed") return "b".repeat(40);
      if (args[0] === "scripts/check-panels.mjs" && reason === "failed") throw new Error("test failure");
      if (args[0] === "scripts/verify-browser.mjs" && reason === "rebuilt") {
        writeFileSync(join(f.cwd, "eg-browser/dist/version.json"), '{"version":"9999999999999"}');
      }
      return f.run(cmd, args);
    } }), /clean checkout|changed|test failure/);
    assert.ok(!readdirSync(f.cwd).includes(build));
  }
});

test("rejects unsafe paths, missing files, Basic and mismatched versions before writing", t => {
  const f = fixture(t);
  const info = prepare(f.cwd, f);
  for (const [key, value] of [
    ["other/file", "x"], ["browser/config.json", "{}"], ["browser/Config.JSON", "{}"],
    ["browser/../escape", "x"], ["browser/x\\y", "x"], ["browser/INDEX.html", "x"],
    ["browser/3Dmol-min.js", ""], ["browser/assets/index-Ab3.js", ""],
    ["browser/version.json", JSON.stringify({ ...version, edition: "basic" })],
    ["browser/version.json", JSON.stringify({ ...version, version: "9999999999999" })],
  ]) {
    const entries = Object.entries({ ...bundle, [key]: value });
    const bytes = zipSync(Object.fromEntries(entries.map(([k, v]) => [k, Buffer.from(v)])));
    writeFileSync(join(f.dir, "browser.zip"), bytes);
    writeFileSync(join(f.dir, "candidate.json"), JSON.stringify({ ...info, checksum: hash(bytes) }));
    assert.throws(() => candidate(f.dir, build, f.site), /Unsafe|Full build/);
    assert.deepEqual(readdirSync(f.site), []);
  }
});

test("requires the exact checkout, main revision and successful push run", () => {
  const success = { head_sha: sha, head_branch: "main", event: "push", status: "completed", conclusion: "success" };
  const mock = (runs, main = sha) => (cmd, args) => {
    if (cmd === "git") return args[0] === "status" ? "" : sha;
    assert.equal(cmd, "gh");
    if (args.at(-1) === "repos/twlab/eg3/git/ref/heads/main") return JSON.stringify({ object: { sha: main } });
    assert.ok(args.at(-1).endsWith("/ci.yml/runs?event=push&branch=main&head_sha=" + sha + "&per_page=1"));
    return JSON.stringify({ workflow_runs: runs });
  };
  eligible(sha, mock([success]));
  assert.throws(() => eligible("a".repeat(40), mock([success])), /prepared commit/);
  assert.throws(() => eligible(sha, mock([success], "stale")), /no longer main/);
  for (const runs of [[], [{ ...success, event: "pull_request" }], [{ ...success, head_sha: "other" }],
    [{ ...success, conclusion: "failure" }], [{ ...success, status: "in_progress" }]]) {
    assert.throws(() => eligible(sha, mock(runs)), /successful push CI/);
  }
});
