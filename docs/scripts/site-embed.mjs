// Production docs always serve the reviewed npm release, even when the browser
// code has advanced. Preview and CI builds still exercise the source checkout.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, readFile, readdir, unlink, writeFile } from "node:fs/promises";
import { zipSync } from "fflate";

const { version, integrity } = JSON.parse(await readFile(new URL("../embed-release.json", import.meta.url)));
assert.match(version, /^\d+\.\d+\.\d+$/);
const filename = `twlab-eg-${version}.tgz`;
const build = new URL("../build/", import.meta.url);
const guide = await readFile(new URL("embedding.html", build), "utf8");
assert.ok(guide.includes("/downloads/embed/" + filename), "The embedding guide must link to the pinned release");

async function getArchive() {
  if (process.env.EG3_EMBED_ARCHIVE) return readFile(process.env.EG3_EMBED_ARCHIVE);
  const url = `https://registry.npmjs.org/@twlab/eg/-/eg-${version}.tgz`;
  const response = await fetch(url, { signal: AbortSignal.timeout(60000) });
  if (!response.ok) throw new Error(`Could not fetch ${url} (HTTP ${response.status})`);
  return Buffer.from(await response.arrayBuffer());
}

const bytes = await getArchive();
assert.equal("sha512-" + createHash("sha512").update(bytes).digest("base64"), integrity,
  "Download differs from the approved npm archive");
// Read only named files, with no extraction to disk or package scripts.
function readMember(name) {
  return execFileSync("tar", ["-xzOf", "-", "package/" + name], { input: bytes, maxBuffer: 16 * 1024 * 1024 });
}
const pkg = JSON.parse(readMember("package.json"));
assert.equal(pkg.name, "@twlab/eg");
assert.equal(pkg.version, version);
const demo = {};
for (const file of [
  "embed.js", "index.html", "iframe.html", "gencode-v50-hg38.json",
  "README.md", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt",
]) {
  demo[file] = readMember(file);
  assert.ok(demo[file].length, `Missing ${file} in ${filename}`);
}

const dest = new URL("downloads/embed/", build);
await mkdir(dest, { recursive: true });
// A local preview may have left other generated versions under static/.
for (const file of await readdir(dest)) {
  if (/^(?:wuepgg|twlab-eg)-[\w.-]+\.tgz$/.test(file) && file !== filename) {
    await unlink(new URL(file, dest));
  }
}
for (const [file, data] of Object.entries(demo)) await writeFile(new URL(file, dest), data);
await writeFile(new URL(filename, dest), bytes);
await writeFile(new URL("eg3-embed.zip", dest), zipSync(demo, { mtime: new Date(2000, 0, 1) }));
console.log("Verified", pkg.name, pkg.version, "archive, viewer and standalone examples");
