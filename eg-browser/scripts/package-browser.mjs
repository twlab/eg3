// The full and basic builds have separate output directories for Chrome tests.
// Each mirror manages its own config.json independently of the upgrade ZIP.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdirSync, readdirSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { unzipSync, zipSync } from "fflate";
import { build } from "vite";

const root = fileURLToPath(new URL("../", import.meta.url));
const basic = process.argv.includes("--basic");
const outDir = basic ? "dist-basic" : "dist";
const dist = path.join(root, outDir);
const read = name => readFileSync(path.join(dist, name));
const omit = name => basic && ["3Dmol-min.js", "movie-notices.txt"].includes(path.basename(name));
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const { version } = JSON.parse(readFileSync(path.join(root, "package.json")));
const { output } = await build(basic ? { root, mode: "basic", build: { outDir } } : { root });
assert.deepEqual(JSON.parse(read("config.json")), {}, "Build with the default empty site settings");
const { version: buildId, release, edition } = JSON.parse(read("version.json"));
assert.match(buildId, /^\d+$/);
assert.equal(release, version, "Unexpected release in version.json");
assert.equal(edition, basic ? "basic" : "full", "Unexpected edition in version.json");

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
  if (omit(name)) continue;
  if (basic) assert.doesNotMatch(name, /(?:sqlite3-.*\.wasm|\.gbz-.*\.db|PangenomePanel-)/i);
  if (basic && item.type === "chunk") {
    // A lazy import may be bundled into a generic chunk such as index.js.
    for (const [id, module] of Object.entries(item.modules)) {
      if (!module.renderedLength) continue;
      const file = id.replaceAll("\\", "/");
      assert.doesNotMatch(file, /\/components\/pangenome\//, "Full-only graph in basic build: " + file);
      assert.doesNotMatch(file, /\/node_modules\/(?:pixi\.js|@pixi|mediabunny|gifenc|3dmol)\//i,
        "Full-only dependency in basic build: " + file);
      assert.doesNotMatch(file, /\/(?:ThreedmolContainer|load3Dmol|DynamicRenderers|ExportMovie|DynamicRecord|movieEncoder)\.[jt]sx?\b/i,
        "Full-only module in basic build: " + file);
    }
  }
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
  const name = file.slice("public/".length);
  if (name !== "config.json" && !omit(name)) add(name, readFileSync(path.join(root, file)));
}
assert.equal(files.has("3Dmol-min.js"), !basic);
assert.equal(files.has("movie-notices.txt"), !basic);
assert.ok(!files.has("config.json"));
for (const item of readdirSync(dist, { recursive: true, withFileTypes: true })) {
  if (item.isDirectory()) continue;
  const name = path.relative(dist, path.join(item.parentPath, item.name)).split(path.sep).join("/");
  if (item.isFile() && omit(name)) {
    // Vite copies public/ wholesale. Remove only the generated basic copies.
    unlinkSync(path.join(dist, name));
    continue;
  }
  assert.ok(item.isFile() && (name === "config.json" || files.has(name)), "Unexpected build file " + name);
}

const entries = [...files.keys()].sort().map(name => ["browser/" + name, files.get(name)]);
const archive = zipSync(Object.fromEntries(entries), { mtime: new Date(2000, 0, 1), level: 6 });
const unpacked = unzipSync(archive);
assert.equal(Object.keys(unpacked).length, files.size);
for (const [name, bytes] of files) {
  assert.ok(bytes.equals(unpacked["browser/" + name]), "ZIP content mismatch for " + name);
  if (basic) {
    // Include assets such as workers and references to missing lazy chunks.
    assert.doesNotMatch(name, /(?:^|\/)(?:pixi|3Dmol|Threedmol|mediabunny|gifenc|ExportMovie|DynamicRecord|movie-notices)[^/]*$/i);
    if (/\.(?:m?js|html)$/.test(name)) {
      assert.doesNotMatch(bytes.toString(), /\bpixi\.?js\b|mediabunny|gifenc|3Dmol-min\.js|ThreedmolContainer|ExportMovie-/i,
        "Full-only code or reference in basic ZIP: " + name);
    }
  }
}

const base = "eg3-browser-" + (basic ? "basic-" : "") + version + "-" + buildId;
const destination = path.resolve(root, "../dist");
mkdirSync(destination, { recursive: true });
writeFileSync(path.join(destination, base + ".zip"), archive);
writeFileSync(path.join(destination, base + ".sha256"), digest(archive) + "  " + base + ".zip\n");
console.log("Verified", genomes.size, "assemblies and packaged", files.size,
  "files in dist/" + base + ".zip (site config excluded)");
