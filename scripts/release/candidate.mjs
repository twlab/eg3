import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { entryScript } from "./public.mjs";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const json = bytes => JSON.parse(Buffer.from(bytes).toString("utf8"));

function checkout(run, cwd) {
  const git = (...args) => run("git", args, { cwd, encoding: "utf8" }).trim();
  assert.ok(!git("status", "--porcelain", "--untracked-files=normal"), "Use a clean checkout for a release");
  const sha = git("rev-parse", "HEAD");
  assert.match(sha, /^[a-f0-9]{40}$/);
  return sha;
}

// Pin the exact bytes exercised locally. Publishing never reads dist or rebuilds.
export function prepare(rootDir, { run = execFileSync, cwd = repo } = {}) {
  const sha = checkout(run, cwd);
  const node = script => run(process.execPath, [script], { cwd, stdio: "inherit" });
  node("eg-browser/scripts/package-browser.mjs");
  const metadata = () => json(readFileSync(join(cwd, "eg-browser/dist/version.json")));
  const { version: build, release } = metadata();
  assert.match(build, /^\d{13}$/);
  assert.match(release, /^\d+\.\d+\.\d+$/);
  const name = "eg3-browser-" + release + "-" + build;
  const archive = readFileSync(join(cwd, "dist", name + ".zip"));
  const checksum = digest(archive);
  node("scripts/check-tools.mjs");
  node("scripts/check-panels.mjs");
  node("scripts/verify-browser.mjs");
  assert.equal(metadata().version, build, "Build changed during testing");
  assert.equal(readFileSync(join(cwd, "dist", name + ".sha256"), "utf8").trimEnd(),
    checksum + "  " + name + ".zip", "Package changed during testing");
  assert.equal(checkout(run, cwd), sha, "Checkout changed during testing");

  const info = { build, release, sha, checksum };
  unpack(archive, info);
  const dir = join(rootDir, build);
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "browser.zip"), archive, { flag: "wx", mode: 0o600 });
  writeFileSync(join(dir, "candidate.json"), JSON.stringify(info) + "\n", { flag: "wx", mode: 0o600 });
  return info;
}

// Validate the entire archive before writing even one file into staging.
function unpack(archive, { build, release }) {
  const seen = new Set();
  const entries = unzipSync(archive, {
    filter({ name }) {
      const key = name.toLowerCase();
      assert.ok(name.startsWith("browser/") && name.split("/").every(part => /^[\w-][\w.-]*$/.test(part))
        && !key.split("/").includes("config.json") && !seen.has(key), "Unsafe or duplicate release path");
      seen.add(key);
      return true;
    },
  });
  const required = ["index.html", "version.json", "3Dmol-min.js", "movie-notices.txt"];
  assert.ok(required.every(path => entries["browser/" + path]?.length), "Incomplete Full build");
  const version = json(entries["browser/version.json"]);
  assert.ok(version.version === build && version.release === release && version.edition === "full",
    "Expected the pinned Full build");
  const html = Buffer.from(entries["browser/index.html"]).toString("utf8");
  const entry = entryScript(html, "candidate index.html");
  assert.ok(entries["browser/" + entry]?.length, "Invalid Full build entry");
  return entries;
}

export function candidate(dir, build, site) {
  assert.match(build, /^\d{13}$/);
  const info = json(readFileSync(join(dir, "candidate.json")));
  assert.equal(info.build, build, "Wrong build receipt");
  assert.match(info.release, /^\d+\.\d+\.\d+$/);
  assert.match(info.sha, /^[a-f0-9]{40}$/);
  const archive = readFileSync(join(dir, "browser.zip"));
  assert.equal(digest(archive), info.checksum, "Pinned ZIP checksum mismatch");
  const entries = unpack(archive, info);
  assert.ok(lstatSync(site).isDirectory() && !readdirSync(site).length, "Expected an empty staging directory");
  const files = Object.fromEntries(Object.entries(entries).map(([name, bytes]) => {
    const path = name.slice("browser/".length);
    const dest = join(site, path);
    mkdirSync(dirname(dest), { recursive: true, mode: 0o700 });
    writeFileSync(dest, bytes, { flag: "wx", mode: 0o600 });
    return [path, digest(bytes)];
  }));
  return { build, release: info.release, sha: info.sha, checksum: info.checksum, site, files };
}

// Require CI for this exact push. A PR check or an older green run is insufficient.
export function eligible(sha, run = execFileSync) {
  assert.equal(checkout(run, repo), sha, "Check out the prepared commit before publishing");
  const api = path => JSON.parse(run("gh", ["api", "--hostname", "github.com", "repos/twlab/eg3/" + path],
    { encoding: "utf8" }));
  assert.equal(api("git/ref/heads/main").object.sha, sha, "Prepared commit is no longer main");
  const [ci] = api("actions/workflows/ci.yml/runs?event=push&branch=main&head_sha=" + sha + "&per_page=1").workflow_runs;
  assert.ok(ci?.head_sha === sha && ci.event === "push" && ci.head_branch === "main"
    && ci.status === "completed" && ci.conclusion === "success", "Waiting for successful push CI on this commit");
}
