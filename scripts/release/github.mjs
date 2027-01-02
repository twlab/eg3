// Prepare notes and an explicit asset list offline. Only the maintainer runs gh.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { readFileSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

export function releaseNotes(history, version) {
  const lines = history.split(/\r?\n/);
  const heading = "## " + version;
  const matches = lines.filter(line => line.trimEnd() === heading);
  assert.equal(matches.length, 1, "Expected one " + heading + " heading in Version.md");
  const start = lines.findIndex(line => line.trimEnd() === heading) + 1;
  const end = lines.findIndex((line, index) => index >= start && /^#{1,2}\s/.test(line));
  const notes = lines.slice(start, end < 0 ? undefined : end).join("\n").trim();
  assert.ok(notes, "Empty version notes");
  return [
    notes,
    "### Downloads for mirrors",
    "- **Full** includes the Pangenome viewer, 3D, dynamic tracks and movie export.\n" +
    "- **Basic** is a smaller build for standard tracks. Its filename includes `basic`.",
    "Download one browser ZIP and its matching `.sha256` file from **Assets**. " +
    "[Verify and serve the extracted browser directory](https://epgg.github.io/installation#build-and-deploy). " +
    "Keep your existing `browser/config.json` when upgrading. The source archives require a build.",
    "For embedding, see [@twlab/eg on npm](https://www.npmjs.com/package/@twlab/eg). The package is versioned separately.",
  ].join("\n\n") + "\n";
}

export function prepareGitHub(args, {
  cwd = process.cwd(), receipts = join(homedir(), ".eg3-releases"), run = execFileSync,
} = {}) {
  assert.ok(args.length === 2 && args.every(id => /^\d{13}$/.test(id)),
    "Usage: yarn release:github FULL_BUILD_ID BASIC_BUILD_ID");
  const [full, basic] = args;
  const read = path => readFileSync(join(cwd, path), "utf8");
  const git = (...args) => run("git", args, { cwd, encoding: "utf8" }).trim();
  assert.equal(git("status", "--porcelain"), "", "Use the clean released checkout");
  const sha = git("rev-parse", "HEAD");
  const version = JSON.parse(read("eg-browser/package.json")).version;
  assert.match(sha, /^[a-f0-9]{40}$/);
  assert.match(version, /^\d+\.\d+\.\d+$/);
  const receipt = name => JSON.parse(readFileSync(join(receipts, full, name + ".json"), "utf8"));
  const pin = receipt("candidate");
  assert.ok(pin.sha === sha && pin.build === full && pin.release === version,
    "The pinned Full build does not match this checkout");
  for (const [host, domain] of [["aws", "epigenomegateway.org"], ["washu", "epigenomegateway.wustl.edu"]]) {
    const state = receipt(host);
    assert.ok(state.domain === domain && state.status === "verified" && state.checksum === pin.checksum,
      "Verify the release on " + host);
  }

  const assets = [];
  for (const [edition, id, suffix] of [["full", full, ""], ["basic", basic, "-basic"]]) {
    const stamp = JSON.parse(read("eg-browser/dist" + suffix + "/version.json"));
    assert.deepEqual(stamp, { release: version, edition, version: id }, "Unexpected " + edition + " build");
    run(process.execPath, ["scripts/verify-browser.mjs", ...(suffix ? ["--basic"] : [])], { cwd, stdio: "inherit" });
    const base = "dist/eg3-browser" + suffix + "-" + version + "-" + id;
    if (edition === "full") {
      const hash = createHash("sha256").update(readFileSync(join(cwd, base + ".zip"))).digest("hex");
      assert.equal(hash, pin.checksum, "Full ZIP differs from the published build");
    }
    assets.push(base + ".zip", base + ".sha256");
  }

  const tag = "v" + version;
  const notes = "dist/" + tag + "-notes.md";
  writeFileSync(join(cwd, notes), releaseNotes(read("Version.md"), version));
  return "gh release create " + tag + " --repo twlab/eg3 --target " + sha +
    ' --draft --title "WashU Epigenome Browser ' + tag + '" --notes-file ' + notes + " " + assets.join(" ");
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  console.log(prepareGitHub(process.argv.slice(2)));
}
