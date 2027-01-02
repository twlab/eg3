import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { plan } from "../../eg-browser/scripts/test-ui.mjs";

test("defaults to a fresh startup check and only reuses a build on request", () => {
  assert.deepEqual(plan([]), {
    reuse: false, checks: [{ name: "startup", args: ["scripts/check-panels.mjs", "startup"] }],
  });
  const selection = plan(["--reuse", "settings", "tools", "settings"]);
  assert.ok(selection.reuse);
  assert.deepEqual(selection.checks.map(check => check.name), ["settings", "tools"]);
});

test("all retains each Full check once, leaving measurements outside the queue", () => {
  const commands = plan(["all", "--reuse"]).checks.map(check => check.args.join(" "));
  assert.deepEqual(commands.sort(), [
    ...["startup", "pangenome", "genomes", "panels"].map(name => "scripts/check-panels.mjs " + name),
    "scripts/genome-examples/check-browser.mjs",
    "scripts/check-rgbpeak.mjs --full",
    "scripts/check-indexed-annotations.mjs --full",
    ...["settings", "tools", "linked-views", "hic", "vcf", "app-plots", "dynamic", "interactions"]
      .map(name => "scripts/check-" + name + ".mjs"),
  ].sort());
});

test("reject unknown suites, ambiguous combinations and unrecognized flags before building", () => {
  assert.throws(() => plan(["tools", "tool"]), /Unknown UI suite/);
  assert.throws(() => plan(["all", "startup"]), /on its own/);
  assert.throws(() => plan(["--re-use"]), /Unknown option/);
});

const cli = fileURLToPath(new URL("../../eg-browser/scripts/test-ui.mjs", import.meta.url));

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "eg3-ui-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const dist = join(cwd, "eg-browser/dist");
  mkdirSync(dist, { recursive: true });
  const run = (...args) => spawnSync(process.execPath, [cli, ...args], { cwd, encoding: "utf8" });
  return { cwd, dist, run };
}

test("list needs no build and reuse rejects missing, damaged or Basic output", t => {
  const { dist, run } = fixture(t);
  const list = run("--list");
  assert.equal(list.status, 0);
  assert.match(list.stdout, /startup/);
  writeFileSync(join(dist, "index.html"), "");
  for (const version of [null, "{", '{"edition":"basic"}']) {
    if (version) writeFileSync(join(dist, "version.json"), version);
    const result = run("--reuse");
    assert.equal(result.status, 1);
    assert.match(result.stderr, /without --reuse/);
  }
});

test("reuse gives a recovery command for missing example downloads", t => {
  const { cwd, dist, run } = fixture(t);
  writeFileSync(join(dist, "index.html"), "");
  writeFileSync(join(dist, "version.json"), '{"edition":"full"}');
  const dir = join(cwd, "scripts/genome-examples");
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "examples.json"), '[{"id":"yeast"}]');
  const result = run("--reuse", "all");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /node scripts\/genome-examples\/build.mjs/);
});

test("the command propagates a failed child and finishes the other selected check", t => {
  const { cwd, dist, run } = fixture(t);
  writeFileSync(join(dist, "index.html"), "");
  writeFileSync(join(dist, "version.json"), '{"edition":"full"}');
  mkdirSync(join(cwd, "scripts"));
  writeFileSync(join(cwd, "scripts/check-tools.mjs"), "process.exitCode = 1;");
  writeFileSync(join(cwd, "scripts/check-settings.mjs"), "console.log('Settings checked');");
  const result = run("--reuse", "tools", "settings");
  assert.equal(result.status, 1);
  assert.match(result.stdout, /Settings checked/);
  assert.match(result.stdout + result.stderr, /check-tools.mjs exited with 1/);
});
