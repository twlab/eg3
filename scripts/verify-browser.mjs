// Offline check for a reviewed build before transferring or deploying it.
// Compare against the ZIP in memory. Never unpack files over the mirror.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";

const args = process.argv.slice(2);
assert.ok(!args.length || (args.length === 1 && args[0] === "--basic"), "Usage: node scripts/verify-browser.mjs [--basic]");
const basic = args.length === 1;
const root = fileURLToPath(new URL("../", import.meta.url));
const site = path.join(root, "eg-browser", basic ? "dist-basic" : "dist");
const { version } = JSON.parse(readFileSync(path.join(root, "eg-browser/package.json")));
const { version: buildId, release, edition } = JSON.parse(readFileSync(path.join(site, "version.json")));
assert.match(buildId, /^\d+$/);
assert.equal(release, version, "Unexpected release in version.json");
assert.equal(edition, basic ? "basic" : "full", "Unexpected edition in version.json");

const name = "eg3-browser-" + (basic ? "basic-" : "") + version + "-" + buildId;
const file = path.join(root, "dist", name);
const archive = readFileSync(file + ".zip");
const checksum = createHash("sha256").update(archive).digest("hex");
assert.equal(readFileSync(file + ".sha256", "utf8").trimEnd(), checksum + "  " + name + ".zip", "ZIP checksum mismatch");

const files = new Map(Object.entries(unzipSync(archive)));
assert.ok(files.has("browser/index.html") && files.has("browser/version.json"));
assert.equal(files.has("browser/3Dmol-min.js"), !basic);
assert.equal(files.has("browser/movie-notices.txt"), !basic);
assert.ok(!files.has("browser/config.json"));
for (const entry of readdirSync(site, { recursive: true, withFileTypes: true })) {
  if (entry.isDirectory()) continue;
  const full = path.join(entry.parentPath, entry.name);
  const relative = path.relative(site, full).split(path.sep).join("/");
  assert.ok(entry.isFile(), "Unexpected non-file in build: " + relative);
  if (relative === "config.json") continue;
  const key = "browser/" + relative;
  assert.ok(files.has(key), "Unexpected build file: " + relative);
  assert.ok(readFileSync(full).equals(files.get(key)), "Build differs from ZIP: " + relative);
  files.delete(key);
}
assert.equal(files.size, 0, "Missing build files: " + [...files.keys()].join(", "));
console.log(name + ".zip matches the build and checksum (site config excluded).");
