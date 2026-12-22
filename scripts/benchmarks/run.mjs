import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rm, statfs, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { chromium } from "playwright-core";
import { checkExample, inBrowser, trial } from "./browser.mjs";
import { makeReference, makeAnnotation } from "./inputs.mjs";
import { csv, rawCsv, schedule, summarize } from "./report.mjs";

const { values } = parseArgs({ options: {
  paper: { type: "boolean" }, basic: { type: "boolean" }, out: { type: "string" },
} });
const paper = !!values.paper;
const root = fileURLToPath(new URL("../../", import.meta.url));
const dist = path.join(root, "eg-browser", values.basic ? "dist-basic" : "dist");
const build = JSON.parse(await readFile(path.join(dist, "version.json"), "utf8"));
if (build.edition !== (values.basic ? "basic" : "full")) throw Error("Build the selected edition first");
const cases = schedule(paper);
const command = (file, args) => execFileSync(file, args, { cwd: root, encoding: "utf8" }).trim();
const storage = await statfs(os.tmpdir());
if (paper && storage.bavail * storage.bsize < 5e9) throw Error("The full run requires 5 GB free in the temporary directory.");
const out = path.resolve(values.out || path.join(root, "dist", "benchmarks-" + Date.now()));
// Never append to an older run. An interruption leaves raw rows but no summary.
await mkdir(out);
const tmp = await mkdtemp(path.join(os.tmpdir(), "eg3-benchmark-"));
const write = (name, text) => writeFile(path.join(out, name), text);
const digest = async file => createHash("sha256").update(await readFile(file)).digest("hex");
let browser;
try {
  const references = new Map(), annotations = new Map(), files = [];
  for (const { bases, genes } of cases) {
    if (!references.has(bases)) {
      const ref = await makeReference(tmp, bases);
      references.set(bases, ref);
      files.push({ name: path.basename(ref.fasta), bytes: ref.bytes, sha256: ref.sha256 },
        { name: path.basename(ref.fai), bytes: ref.faiBytes, sha256: ref.faiSha256 });
    }
    if (genes && !annotations.has(genes)) {
      const ann = await makeAnnotation(tmp, genes);
      annotations.set(genes, ann);
      files.push({ name: path.basename(ann.gtf), bytes: ann.bytes, sha256: ann.sha256 });
    }
  }
  const executablePath = process.env.CHROME_PATH;
  browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
  const harness = {};
  for (const file of ["inputs.mjs", "browser.mjs", "report.mjs", "run.mjs"]) {
    harness[file] = await digest(new URL(file, import.meta.url));
  }
  const env = {
    protocol: 1, profile: paper ? "paper" : "quick", trials: cases.length,
    source: command("git", ["rev-parse", "HEAD"]), build,
    indexHtmlSha256: await digest(path.join(dist, "index.html")),
    node: process.version, chrome: browser.version(),
    platform: os.platform(), system: os.platform() === "darwin" ? command("sw_vers", ["-productVersion"]) : os.release(),
    arch: os.arch(), cpu: os.cpus()[0]?.model, logicalCPUs: os.cpus().length,
    ramBytes: os.totalmem(), files, harness,
    exampleSha256: await digest(path.join(root, "docs/static/downloads/local/eg3-custom-genome-example.zip")),
  };
  await write("environment.json", JSON.stringify(env, null, 2) + "\n");
  await checkExample(browser, dist);
  const records = [];
  for (const item of cases) {
    const { mode, bases, genes } = item;
    const times = await inBrowser(browser, dist, page => trial(page, {
      mode, reference: references.get(bases), annotation: annotations.get(genes),
    }));
    records.push({ ...item, ...times });
    await write("trials.csv", rawCsv(records));
    console.log(item.trial + "/" + cases.length, mode, genes || bases, times);
  }
  const rows = summarize(records, paper);
  await write("summary.csv", csv(rows, Object.keys(rows[0])));
  console.log("All checks passed. Results in " + out);
} finally {
  await browser?.close();
  await rm(tmp, { recursive: true, force: true });
}
