import assert from "node:assert/strict";
import { readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { zipSync } from "fflate";

// Use the same example for both viewers. Only the module named embed.js
// changes, so a plain HTML site can switch editions without editing imports.
export async function writeEmbedDownloads(destination, readMember) {
  const demo = {};
  for (const name of [
    "embed.js", "index.html", "iframe.html", "gencode-v50-hg38.json",
    "README.md", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt",
  ]) {
    demo[name] = await readMember(name);
    assert.ok(demo[name].length, "Missing " + name);
    await writeFile(path.join(destination, name), demo[name]);
  }

  // Published guides stay pinned to the reviewed tarball. A previous local
  // preview may have left example files that the published viewer cannot use.
  const { exports } = JSON.parse(await readMember("package.json"));
  for (const name of ["project.js", "project.html", "demo-genes.eg3.zip"]) {
    const file = path.join(destination, name);
    if (exports["./project"]) {
      demo[name] = await readMember(name);
      await writeFile(file, demo[name]);
    } else {
      await rm(file, { force: true });
    }
  }

  const basic = {
    "embed.js": await readMember("embed-basic.js"),
    "embed.d.ts": await readMember("embed.d.ts"),
    "api.d.ts": await readMember("api.d.ts"),
    "index.html": demo["index.html"],
    "gencode-v50-hg38.json": demo["gencode-v50-hg38.json"],
    "README.md": await readFile(new URL("../eg-browser/embed/README-basic.md", import.meta.url)),
    "LICENSE.txt": demo["LICENSE.txt"],
    "THIRD_PARTY_NOTICES.txt": demo["THIRD_PARTY_NOTICES.txt"],
  };
  for (const [name, data] of Object.entries(basic)) assert.ok(data.length, "Missing Basic " + name);
  const options = { mtime: new Date(2000, 0, 1) };
  await writeFile(path.join(destination, "eg3-embed.zip"), zipSync(demo, options));
  await writeFile(path.join(destination, "eg3-embed-basic.zip"), zipSync(basic, options));
}
