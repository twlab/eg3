// Exercise the HPRC v2.1 GRCh38 pair in Chrome. The default and --files
// modes intercept all requests, as does --preset (simulated public pair).
// --public-graph reads HPRC. --hosted checks the shortcut against both hosts.
import assert from "node:assert/strict";
import { openSync, closeSync, readFileSync, readSync, statSync } from "node:fs";
import path from "node:path";
import { DatabaseSync } from "node:sqlite";
import { chromium } from "playwright-core";

const [graph, index, build = "eg-browser/dist", mode = "ranges", ...extra] = process.argv.slice(2);
if (!index || extra.length || !["ranges", "--files", "--preset", "--public-graph", "--hosted"].includes(mode)) {
  throw new Error("Usage: node scripts/benchmarks/hprc.mjs grch38.gbz.db grch38.pathindex.db [Full dist [--files | --preset | --public-graph | --hosted]]");
}
const hosted = mode === "--hosted";
const preset = hosted || mode === "--preset";
const live = mode === "--public-graph" || hosted;
const dist = path.resolve(build);
const db = new DatabaseSync(index, { readOnly: true });
const { etag, sha256, format } = db.prepare("SELECT etag, sha256, format FROM eg3_manifest WHERE format IN (1,2)").get();
db.close();
if (preset) assert.equal(format, 2, "Supply the same compact index as the hosted preset");
assert.equal(sha256, "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd", "Expected HPRC v2.1 GRCh38");
assert.equal(etag, '"eaf5aa05b1f22aafcff32b94a18b34a9-1199"', "Expected the matching HPRC ETag");
const site = "https://epigenomegateway.wustl.edu/browser/";
const graphUrl = (live || preset)
  ? "https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/hprc-v2.1-mc-grch38.gbz.db"
  : "https://graphs.example.test/hprc-v2.1-mc-grch38.gbz.db";
const indexUrl = "https://indexes.example.test/hprc-v2.1-mc-grch38.pathindex.db";
const files = [graph, index].map(file => ({ fd: openSync(file, "r"), size: statSync(file).size }));
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });

async function measure() {
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block" });
  const ranges = [], steps = [], errors = [];
  page.setDefaultTimeout(35000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const req = route.request();
    const url = new URL(req.url());
    if (url.href.startsWith(site)) {
      if (url.href === site + "config.json") return route.fulfill({ json: {} });
      const file = path.resolve(dist, url.pathname.slice(new URL(site).pathname.length) || "index.html");
      if (!file.startsWith(dist + path.sep)) return route.abort();
      if (/\/genomes\/hg38-/.test(file)) {
        const data = JSON.parse(readFileSync(file));
        data.defaultTracks = [{ type: "ruler", name: "Ruler" }];
        return route.fulfill({ json: data });
      }
      return route.fulfill({ path: file });
    }
    const isGraph = url.href === graphUrl;
    const isHostedIndex = preset && url.origin === "https://washu-track-host.s3.amazonaws.com" &&
      url.pathname.startsWith("/public/hg38/pangenome/hprc/v2.1/") && url.pathname.endsWith(".pathindex.db");
    if (!isGraph && !isHostedIndex && url.href !== indexUrl) return route.abort();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET",
      "access-control-allow-headers": "Range, If-Match" };
    if (req.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const { fd, size } = files[isGraph ? 0 : 1];
    if (isGraph) assert.equal(req.headers()["if-match"], etag);
    const [, start, last] = req.headers().range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
    const end = Math.min(size, last + 1);
    assert.ok(end > start && end - start <= (isGraph ? 65536 : 8 * 65536));
    ranges.push({ isGraph, start, length: end - start });
    if ((hosted && isHostedIndex) || (live && isGraph)) {
      assert.ok(ranges.filter(r => r.isGraph === isGraph).length <= 100, "Exceeded public range budget");
      return route.continue();
    }
    const body = Buffer.alloc(end - start);
    assert.equal(readSync(fd, body, 0, body.length, start), body.length);
    return route.fulfill({ status: 206, headers: { ...headers,
      "access-control-expose-headers": isGraph ? "Content-Range" : "Content-Range, ETag",
      "content-range": "bytes " + start + "-" + (end - 1) + "/" + size, etag: isGraph ? etag : preset ? '"c7d88717c83a48d41f55948fc5e79469"' : '"index-1"',
    }, body });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const pane = page.getByRole("region", { name: "Pangenome" });
  const names = pane.locator(".eg-pg-name");
  const visible = text => names.getByText(text, { exact: true }).first().waitFor();
  async function step(name, action) {
    const first = ranges.length;
    const start = performance.now();
    await action();
    const ms = +(performance.now() - start).toFixed(1);
    const reads = ranges.slice(first);
    const sum = graph => reads.reduce((n, r) => n + (r.isGraph === graph ? r.length : 0), 0);
    steps.push({ name, ms, requests: reads.length, graphBytes: sum(true), indexBytes: sum(false) });
  }
  async function screenshot(name) {
    const prefix = hosted ? "HPRC-hosted-" : live ? "HPRC-public-" : mode === "--files" ? "HPRC-local-" : "HPRC-";
    if (process.env.RESULTS) await pane.screenshot({ path: path.join(process.env.RESULTS, prefix + name + ".png") });
  }
  try {
    await page.goto(site + "?genome=hg38&position=chr6:31502001-31505200");
    await button("Decline").click();
    await button("Apps").click();
    await button("Pangenome").click();
    if (preset) {
      await button("Open HPRC v2.1").waitFor();
      assert.equal(ranges.length, 0);
      await screenshot("Picker");
    } else if (mode !== "--files") {
      await button("Open URL").click();
      await pane.getByLabel("Public graph URL").fill(graphUrl);
      await pane.getByLabel("Path index URL").fill(indexUrl);
    }
    if (!preset) await step("Open", async () => {
      if (mode === "--files") await pane.getByLabel("Local graph database").setInputFiles([index, graph]);
      else await button("Connect").click();
      await pane.getByLabel("Graph reference").selectOption("GRCh38#0");
    });
    await step(preset ? "Open and compare" : "Compare", async () => {
      if (preset) await button("Open HPRC v2.1").click();
      else {
        await button("Link to hg38").click();
        for (const n of [1, 2]) {
          const select = pane.getByLabel("Haplotype " + n);
          if (await select.inputValue() !== "HG00438#" + n) await select.selectOption("HG00438#" + n);
        }
      }
      await visible("HG00438#1");
      await visible("HG00438#2");
      await visible("31502001–31505200");
      await pane.getByText("Graph " + sha256.slice(0, 12) + " · Index v" + format, { exact: false }).waitFor();
    });
    if (preset) {
      // Every unique haplotype except the selected reference must remain
      // selectable, even when startup skips the full Paths scan.
      const menu = await pane.getByLabel("Haplotype 1").locator("option").evaluateAll(options => options.map(o => o.value));
      const catalog = new DatabaseSync(index, { readOnly: true });
      try {
        const available = catalog.prepare("SELECT DISTINCT sample, haplotype FROM Paths").all()
          .map(row => row.sample + "#" + row.haplotype).filter(key => key !== "GRCh38#0");
        assert.deepEqual(menu.sort(), available.sort());
      } finally { catalog.close(); }
    }
    const rows = await names.allTextContents();
    assert.deepEqual(rows, [
      "GRCh38#0Refchr6:31502001–31505200",
      "HG00438#1+CM089172.1:31453895–31457092",
      "HG00438#2+CM089191.1:31430540–31433741",
    ]);
    await screenshot("Linear");
    const before = ranges.length;
    await button("Tube").click();
    await pane.locator(".eg-pg-tube").waitFor();
    await screenshot("Tube");
    await button("Variants").click();
    await pane.locator(".eg-pg-signal circle").first().waitFor();
    await screenshot("Variants");
    await button("Sequence").click();
    await pane.getByLabel("Difference filter").selectOption("cpg");
    assert.equal(await pane.getByLabel("Reference position").inputValue(), "31,502,371");
    assert.match(await pane.locator(".eg-seq-position").nth(1).textContent(), /CM089172.1:31454265/);
    assert.equal(await pane.getByRole("option", { name: "CpG changes (4)" }).count(), 1);
    assert.equal(await pane.locator(".eg-seq-ont").count(), preset ? 3 : 0);
    await screenshot("Sequence");
    if (preset) {
      await button("Overview").click();
      await pane.getByRole("button", { name: "Explore chr6", exact: true }).click();
      await pane.getByText(/15.6 branch points/).first().waitFor();
      await button("Walks").click();
      await button("Count walks").click();
      await pane.getByText("24 walks", { exact: true }).waitFor();
      await pane.getByText("462 spanning haplotypes", { exact: true }).waitFor();
      assert.equal(await pane.getByLabel("Graph node").inputValue(), "163263769+");
      await pane.getByText("329 / 462", { exact: true }).waitFor();
      await screenshot("Walks");
    }
    assert.equal(ranges.length, before);
    await button("Linear").click();
    await visible("31502001–31505200");
    await step("Zoom", async () => {
      await button("Zoom in 1").click();
      await visible("31502801–31504400");
    });
    await step("Pan", async () => {
      await button("Pan right").click();
      await visible("31504401–31506000");
    });
    if (preset) {
      await pane.getByLabel("HPRC example").selectOption("chr17");
      await visible("249489–250512");
      assert.equal(await pane.getByRole("checkbox", { name: "5mC + genes" }).isChecked(), true);
      await button("Walks").click();
      await button("Count walks").click();
      await pane.getByText("41 walks", { exact: true }).waitFor();
      await pane.getByText("460 spanning haplotypes", { exact: true }).waitFor();
      await pane.getByText("113 match the walk shared by both selected paths", { exact: true }).waitFor();
      const shared = pane.locator(".eg-walk-row").filter({ hasText: "HG01496#1, NA18522#1" });
      assert.equal(await shared.locator(".eg-walk-support").innerText(), "113");
      const reads = ranges.length;
      await button("Methylation").click();
      await pane.getByText(/66 graph CpGs/).waitFor();
      await pane.getByText(/HPRC assembly catalog is unavailable/).waitFor();
      assert.equal(await pane.locator('[data-profile="HG01496#1"] [data-state="unavailable"]').count(), 39);
      await pane.getByLabel("Filter haplotypes").fill("NA18522#1");
      assert.equal(await pane.locator("[data-profile]").count(), 1);
      await button("Walk support").click();
      assert.equal(await shared.locator(".eg-walk-support").innerText(), "113");
      assert.equal(ranges.length, reads);
      assert.equal(await button("Boundaries").count(), 0);
    }
    if (mode === "--preset") {
      // Offline, no ONT catalog. CpG membership comes from donor DNA alone.
      await pane.getByLabel("HPRC example").selectOption("insertion");
      await button("Walks").click();
      assert.equal(await pane.getByLabel("Base before insertion").inputValue(), "31498631");
      await button("Count walks").click();
      await button("Boundaries").click();
      const slider = pane.getByRole("slider", { name: "Insertion shift in donor bases" });
      await slider.waitFor();
      assert.equal(await pane.getByLabel("Insertion path").inputValue(), "HG00438#1");
      assert.equal(await slider.getAttribute("min"), "-8");
      assert.equal(await slider.getAttribute("max"), "9");
      await pane.getByText("13 stable · 4 boundary-dependent").waitFor();
      await pane.getByText(/No verified ONT track/).waitFor();
      const reads = ranges.length;
      await slider.press("Home");
      await pane.getByText("15 CpGs inside").waitFor();
      await pane.getByText("2 entered · 2 left").waitFor();
      await screenshot("Boundaries");
      await pane.getByText("Inspect 17 CpG positions").click();
      assert.equal(await pane.getByRole("cell", { name: "Entered", exact: true }).count(), 2);
      assert.equal(await pane.getByRole("cell", { name: "Left", exact: true }).count(), 2);
      await button("Reset to graph").click();
      assert.equal(await slider.inputValue(), "0");
      assert.equal(ranges.length, reads);
    }
    assert.deepEqual(errors, []);
    if (process.env.TRACE_RANGES) console.error(ranges.map(r => [r.isGraph ? "graph" : "index", r.start / 65536, r.length / 65536]));
    return { steps, rows };
  } catch (error) {
    console.error({ steps, reads: ranges.length, errors, panel: (await pane.textContent().catch(() => ""))?.slice(-420) });
    throw error;
  } finally {
    await page.close();
  }
}
try {
  const runs = [];
  for (let i = 0; i < (mode === "ranges" ? 3 : 1); i++) runs.push(await measure());
  console.log(JSON.stringify({ mode, format, graphSha256: sha256, browser: browser.version(), runs }, null, 2));
} finally {
  for (const { fd } of files) closeSync(fd);
  await browser.close();
}
