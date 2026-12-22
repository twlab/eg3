import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { prepareGitHub, releaseNotes } from "./github.mjs";

const sha = "d".repeat(40);
const full = "1797960210346";
const basic = "1797960213035";
const release = "64.9.0";
const history = "# History\n\n## 64.9.0\n\n### Import\n\nSave files.\n\n## 64.8.0\n\nEarlier version.\n";
const checksum = createHash("sha256").update("archive").digest("hex");

function fixture(t) {
  const cwd = mkdtempSync(join(tmpdir(), "eg-release-"));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const put = (name, data) => writeFileSync(join(cwd, name), typeof data === "string" ? data : JSON.stringify(data));
  for (const folder of [full, "dist", "eg-browser/dist", "eg-browser/dist-basic"]) {
    mkdirSync(join(cwd, folder), { recursive: true });
  }
  put("Version.md", history);
  put("eg-browser/package.json", { version: release });
  put("eg-browser/dist/version.json", { release, edition: "full", version: full });
  put("eg-browser/dist-basic/version.json", { release, edition: "basic", version: basic });
  put("dist/eg3-browser-" + release + "-" + full + ".zip", "archive");
  put("dist/eg3-browser-previous.zip", "old");
  put(full + "/candidate.json", { sha, build: full, release, checksum });
  put(full + "/aws.json", { domain: "epigenomegateway.org", status: "verified", checksum });
  put(full + "/washu.json", { domain: "epigenomegateway.wustl.edu", status: "verified", checksum });
  const checks = [];
  const run = (cmd, args) => {
    if (cmd === "git") return args[0] === "status" ? "" : sha;
    assert.equal(cmd, process.execPath);
    checks.push(args);
  };
  return { cwd, put, checks, prepare: () => prepareGitHub([full, basic], { cwd, receipts: cwd, run }) };
}

test("extracts one version, including its subsections, and rejects incomplete notes", () => {
  const notes = releaseNotes(history.replaceAll("\n", "\r\n"), release);
  assert.ok(notes.startsWith("### Import\n\nSave files."));
  assert.doesNotMatch(notes, /Earlier version/);
  for (const text of ["## 64.90.0\nother", history + history, "## 64.9.0\n\n## 64.8.0\nolder"]) {
    assert.throws(() => releaseNotes(text, release));
  }
});

test("prints a draft command pinned to the deployed commit and exactly two verified pairs", t => {
  const f = fixture(t);
  const command = f.prepare();
  assert.deepEqual(f.checks, [["scripts/verify-browser.mjs"], ["scripts/verify-browser.mjs", "--basic"]]);
  assert.ok(command.includes("gh release create v64.9.0 --repo twlab/eg3 --target " + sha + " --draft"));
  const names = ["eg3-browser-64.9.0-" + full, "eg3-browser-basic-64.9.0-" + basic];
  assert.deepEqual(command.split(" --notes-file ")[1].split(" "), [
    "dist/v64.9.0-notes.md", ...names.flatMap(n => ["dist/" + n + ".zip", "dist/" + n + ".sha256"]),
  ]);
  assert.equal(readFileSync(join(f.cwd, "dist/v64.9.0-notes.md"), "utf8"), releaseNotes(history, release));
});

test("rejects mismatched commits, partial rollouts, stale builds and a replaced archive", t => {
  for (const [file, data, expected] of [
    [full + "/candidate.json", { sha: "0".repeat(40), build: full, release, checksum }, /checkout/],
    [full + "/washu.json", { status: "restored", domain: "epigenomegateway.wustl.edu", checksum }, /washu/],
    ["eg-browser/dist-basic/version.json", { release, edition: "basic", version: full }, /basic build/],
    ["dist/eg3-browser-" + release + "-" + full + ".zip", "different", /differs/],
  ]) {
    const f = fixture(t);
    f.put(file, data);
    assert.throws(f.prepare, expected);
  }
});
