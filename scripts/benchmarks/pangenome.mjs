// Reproduce the regional comparison in a packaged Full browser. All network
// requests are intercepted. See docs/phase-19c.md for data and commands.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const [database, build = "eg-browser/dist", sidecar] = process.argv.slice(2);
if (!database) throw new Error("Usage: node scripts/benchmarks/pangenome.mjs mhc.db [Full dist] [mhc.pathindex.db]");
const dist = path.resolve(build);
const site = "https://epigenomegateway.wustl.edu/browser/";
const remote = "https://graphs.example.test/mhc.gbz.db";
const indexUrl = "https://indexes.example.test/mhc.pathindex.db";
const assembly = JSON.parse(readFileSync(new URL("mhc-demo.json", import.meta.url), "utf8"));
assert.ok(statSync(database).size <= 20 * 1024 * 1024, "Use the small indexed MHC test graph");
const graph = readFileSync(database);
if (sidecar) assert.ok(statSync(sidecar).size <= 20 * 1024 * 1024, "Use the matching MHC index");
const index = sidecar && readFileSync(sidecar);
const sha = bytes => createHash("sha256").update(bytes).digest("hex");
const etag = '"' + sha(graph) + '"';
const indexTag = index && '"' + sha(index) + '"';
const browser = await chromium.launch({
  ...(process.env.CHROME_PATH ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" }),
  args: ["--enable-features=ForceEagerMeasureMemory"],
});

async function measure() {
  const page = await browser.newPage({ viewport: { width: 1380, height: 840 }, serviceWorkers: "block" });
  const ranges = [], timings = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(15000);
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.href === remote || (index && url.href === indexUrl)) {
      const source = url.href === remote ? graph : index;
      const [, start, end] = /^bytes=(\d+)-(\d+)$/.exec(route.request().headers().range).map(Number);
      assert.ok(start <= end && end < source.length && end - start < 65536);
      ranges.push({ file: url.href, start, length: end - start + 1 });
      return route.fulfill({ status: 206, headers: {
        "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Range, ETag",
        "content-range": "bytes " + start + "-" + end + "/" + source.length,
        etag: url.href === remote ? etag : indexTag,
      }, body: source.subarray(start, end + 1) });
    }
    if (!url.href.startsWith(site)) return route.abort();
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: file, headers: {
      "cross-origin-opener-policy": "same-origin", "cross-origin-embedder-policy": "require-corp",
    } });
  });

  const button = name => page.getByRole("button", { name, exact: true });
  const pane = page.getByRole("region", { name: "Pangenome" });
  const names = pane.locator(".eg-pg-name");
  const visible = text => names.getByText(text, { exact: true }).first().waitFor();
  async function step(name, run) {
    const first = ranges.length;
    const start = performance.now();
    await run();
    const ms = +(performance.now() - start).toFixed(1);
    const bytes = ranges.slice(first).reduce((sum, r) => sum + r.length, 0);
    timings.push({ name, ms, requests: ranges.length - first, bytes });
  }
  try {
    // MHC is a separate coordinate space, not hg38 chr6.
    await page.goto(site);
    await button("Decline").click();
    await button("Add custom genome").click();
    await button("Import JSON").click();
    await page.locator('input[type=file][accept=".json"]').setInputFiles({
      name: "mhc.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(assembly)),
    });
    await button("View").click();
    await button(assembly.name).click();
    await button("Apps").click();
    await button("Pangenome").click();
    await button("Open URL").click();
    await pane.getByLabel("Public graph URL").fill(remote);
    if (index) await pane.getByLabel("Path index URL").fill(indexUrl);
    const reference = pane.getByLabel("Graph reference");
    await step("open", async () => {
      await button("Connect").click();
      await reference.waitFor();
    });
    await reference.selectOption("MHC-GRCh38#0");
    await step("first", async () => {
      await button("Link to MHC-demo").click();
      await visible("2500001–2503200");
    });
    await step("pair", async () => {
      await pane.getByLabel("Haplotype 1").selectOption("MHC-HG00438#1");
      await pane.getByLabel("Haplotype 2").selectOption("MHC-HG00438#2");
      await visible("MHC-HG00438#2");
      await visible("MHC-HG00438#1");
    });
    const rows = await names.allTextContents();
    assert.deepEqual(rows, [
      "MHC-GRCh38#0RefMHC:2500001–2503200",
      "MHC-HG00438#1+MHC:2444291–2447786",
      "MHC-HG00438#2+MCH:2494444–2497643",
    ]);
    const snapshot = async () => sha(await pane.locator(".eg-pg-chart").innerHTML());
    const first = await snapshot();
    // Leave the toolbar's 150 ms navigation throttle outside our measurements.
    const settle = () => page.evaluate(() => new Promise(resolve => setTimeout(resolve, 200)));
    await settle();
    await step("pan", async () => {
      await button("Pan right").click();
      await visible("2503201–2506400");
    });
    await settle();
    await step("return", async () => {
      await button("Pan left").click();
      await visible("2500001–2503200");
    });
    assert.equal(await snapshot(), first);
    await step("tube", async () => {
      await button("Tube").click();
      await pane.locator(".eg-pg-tube").waitFor();
    });
    const tube = await snapshot();
    await step("variants", async () => {
      await button("Variants").click();
      await pane.locator(".eg-pg-signal circle").first().waitFor();
    });
    const variants = await snapshot();
    const pageMemory = await page.evaluate(async () => {
      if (!performance.measureUserAgentSpecificMemory) return null;
      return Promise.race([
        performance.measureUserAgentSpecificMemory().then(m => m.bytes),
        new Promise(resolve => setTimeout(() => resolve(null), 3000)),
      ]);
    });
    assert.deepEqual(errors, []);
    assert.ok(timings.slice(2).every(t => t.requests === 0), "Nearby queries and display changes should reuse the cache");
    assert.ok(ranges.length > 0 && new Set(ranges.map(r => r.file + ":" + r.start)).size === ranges.length);
    assert.ok(timings.reduce((n, t) => n + t.bytes, 0) < graph.length / 2);
    const indexBytes = ranges.filter(r => r.file === indexUrl).reduce((n, r) => n + r.length, 0);
    if (index) assert.ok(indexBytes > 0);
    return { timings, rows, first, tube, variants, pageMemory, indexBytes };
  } catch (error) {
    console.error((await page.locator("body").innerText()).slice(-1350), errors);
    throw error;
  } finally {
    await page.close();
  }
}

try {
  const runs = [];
  for (let i = 0; i < 3; i++) runs.push(await measure());
  for (const mode of ["first", "tube", "variants"]) {
    assert.equal(new Set(runs.map(run => run[mode])).size, 1, "Inconsistent chart for " + mode);
  }
  console.log(JSON.stringify({ chrome: browser.version(), size: graph.length, etag, runs }, null, 2));
} finally {
  await browser.close();
}
