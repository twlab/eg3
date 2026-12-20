// Build once for both hosts. Keep the same files in eg-browser/dist for
// Chrome tests and exclude each site's independently managed config from the ZIP.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { unzipSync, zipSync } from "fflate";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const read = name => readFileSync(path.join(root, "dist", name));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const { version } = JSON.parse(readFileSync(path.join(root, "package.json")));
const { output } = await build({ root });
assert.deepEqual(JSON.parse(read("config.json")), {}, "Build with the default empty site settings");
const { version: buildId } = JSON.parse(read("version.json"));
assert.match(buildId, /^\d+$/);

// Take the complete Vite output, including code-split views, styles and workers.
// Check the exact bytes on disk before putting them in the upgrade package.
const files = new Map();
function add(name, source) {
  const bytes = read(name);
  assert.ok(bytes.length && bytes.equals(Buffer.from(source)), "Unexpected build content in " + name);
  files.set(name, bytes);
}
const genomes = new Set();
for (const item of output) {
  const name = item.fileName;
  add(name, item.type === "chunk" ? item.code : item.source);
  if (name.startsWith("assets/genomes/")) {
    const bytes = files.get(name);
    const { id } = JSON.parse(bytes);
    assert.equal(name, "assets/genomes/" + id + "-" + digest(bytes).slice(0, 16) + ".json");
    genomes.add(id);
  }
}
assert.equal(genomes.size, 67, "Expected all built-in assemblies");
assert.ok(files.has("index.html") && files.has("version.json"));

// Use tracked public files only. A leftover preview or site override should
// stop the release before anyone copies the dist tree to a live site.
const tracked = execFileSync("git", ["ls-files", "-z", "--", "public/"], { cwd: root, encoding: "utf8" });
for (const file of tracked.split("\0").filter(Boolean)) {
  if (file !== "public/config.json") add(file.slice("public/".length), readFileSync(path.join(root, file)));
}
assert.ok(files.has("3Dmol-min.js") && !files.has("config.json"));
const dist = path.join(root, "dist");
for (const item of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (item.isDirectory()) continue;
  const name = path.relative(dist, path.join(item.parentPath, item.name)).split(path.sep).join("/");
  assert.ok(item.isFile() && (name === "config.json" || files.has(name)), "Unexpected build file " + name);
}

const entries = [...files.keys()].sort().map(name => ["browser/" + name, files.get(name)]);
const archive = zipSync(Object.fromEntries(entries), { mtime: new Date(2000, 0, 1), level: 6 });
const unpacked = unzipSync(archive);
assert.equal(Object.keys(unpacked).length, files.size);
for (const [name, bytes] of files) {
  assert.ok(bytes.equals(unpacked["browser/" + name]), "ZIP content mismatch for " + name);
}

const base = "eg3-browser-" + version + "-" + buildId;
const destination = path.resolve(root, "../dist");
mkdirSync(destination, { recursive: true });
writeFileSync(path.join(destination, base + ".zip"), archive);
writeFileSync(path.join(destination, base + ".sha256"), digest(archive) + "  " + base + ".zip\n");
console.log("Verified", genomes.size, "assemblies and packaged", files.size,
  "files in dist/" + base + ".zip (site config excluded)");
