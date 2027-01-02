// Opt-in release check. Serve the local Full build with the public catalog,
// read actual HPRC and UCSC ranges in Chrome, then reopen a pin in a new context.
// No credentials, live application deployment or local graph database needed.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const site = "https://epigenomegateway.wustl.edu/browser/";
const catalog = "https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/";
const dist = path.resolve("eg-browser/dist");
const checkBasic = process.argv.includes("--basic");
const browser = await chromium.launch(process.env.CHROME_PATH
  ? { executablePath: process.env.CHROME_PATH } : { channel: "chrome" });

async function visit(shared, basic = false) {
  const build = basic ? dist + "-basic" : dist;
  const page = await browser.newPage({ viewport: { width: 1440, height: 920 }, serviceWorkers: "block" });
  page.setDefaultTimeout(45000);
  const pane = page.getByRole("region", { name: "Pangenome" });
  const button = name => page.getByRole("button", { name, exact: true });
  const received = { graph: 0, index: 0, methylation: 0 };
  const errors = [];
  const graphRequests = [];
  page.on("request", request => {
    if (/\.(gbz|pathindex)\.db$/.test(new URL(request.url()).pathname)) graphRequests.push(request.url());
  });
  page.on("pageerror", e => errors.push(e.message));
  page.on("response", response => {
    if (response.status() !== 206) return;
    const name = new URL(response.url()).pathname;
    if (name.endsWith(".gbz.db")) received.graph++;
    if (name.endsWith(".pathindex.db")) received.index++;
    if (name.endsWith("/methylation.bw")) received.methylation++;
  });
  await page.route("**/*", route => {
    const request = route.request();
    const url = new URL(request.url());
    if (url.href.startsWith(site)) {
      if (url.pathname === "/browser/config.json") return route.fulfill({ json: { genomeCatalogUrl: catalog + "index.json" } });
      const file = path.resolve(build, url.pathname.slice("/browser/".length) || "index.html");
      if (!file.startsWith(build + path.sep)) return route.abort();
      return route.fulfill({ path: file });
    }
    // Only allow public catalog, graph, index and donor data requests.
    if (["GET", "OPTIONS", "HEAD"].includes(request.method()) && [
      catalog,
      "https://washu-track-host.s3.amazonaws.com/public/hg38/pangenome/hprc/",
      "https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/",
      "https://hgdownload.soe.ucsc.edu/hubs/",
    ].some(prefix => url.href.startsWith(prefix))) return route.continue();
    return route.abort();
  });
  try {
    await page.goto(shared || site + "?genome=hg38&noDefaultTracks=1");
    await button("Decline").click();
    if (basic) {
      await page.getByText(/Use the Full browser to see it/).waitFor();
      const position = new URL(shared).searchParams.get("position");
      assert.equal(await page.locator(".region-button").first().innerText(), position);
      assert.equal(await pane.count(), 0);
      assert.deepEqual(graphRequests, []);
      assert.deepEqual(errors, []);
      console.log("Basic opened the pinned link at", position, "without loading the graph.");
      return;
    }
    if (!shared) {
      await button("Apps").click();
      await button("Pangenome").click();
      await button("Open at MICB").waitFor();
      assert.deepEqual(graphRequests, []);
      await button("MICB insertion").click();
      const example = pane.getByLabel("HPRC example");
      await button("Count walks").waitFor();
      assert.equal(await pane.getByLabel("Base before insertion").inputValue(), "31498631");
      await button("Count walks").click();
      await button("Boundaries").click();
      const summary = pane.locator(".eg-boundary-summary");
      await summary.getByText("6.97%", { exact: true }).waitFor();
      assert.equal(await pane.getByLabel("Insertion path").inputValue(), "HG00438#1");
      await pane.getByRole("slider", { name: "Insertion shift in donor bases" }).press("Home");
      await summary.getByText("4.78%", { exact: true }).waitFor();
      assert.match(await summary.innerText(), /2 entered · 2 left/);
      const [download] = await Promise.all([page.waitForEvent("download"), button("Export boundary CpGs").click()]);
      const [header, ...rows] = readFileSync(await download.path(), "utf8").trimEnd().split(/\r?\n/);
      const columns = header.split("\t");
      const values = key => rows.map(row => row.split("\t")[columns.indexOf(key)]);
      assert.equal(rows.length, 17);
      assert.ok(values("shift_bp").every(v => v === "-8"));
      assert.ok(values("status").every(v => v === "measured"));
      assert.equal(values("in_selected_interval").filter(v => v === "true").length, 15);
      assert.equal(values("in_graph_interval").filter(v => v === "true").length, 15);
      for (const [key, expected] of [["graph_mean_percent", "6.97"], ["selected_mean_percent", "4.78"]]) {
        assert.ok(values(key).every(v => Number(v).toFixed(2) === expected), key);
      }
      console.log("MICB boundary export verified across 17 measured CpGs.");
      // The menu opens the interval without a pin. The opening shortcut
      // must select the same site by itself, even after changing graphs.
      await example.selectOption("ptprn2");
      const pin = pane.getByRole("button", { name: /PTPRN2.*157,558,159/ });
      await pin.click();
      await pane.locator(".eg-profile[data-pin-summary*='+37.1 pp']").waitFor();
      await button("Change graph").click();
      await button("PTPRN2 · AluYb8").click();
    }
    const pair = pane.locator(".eg-profile[data-pin-summary*='+37.1 pp']");
    await pair.waitFor();
    assert.equal(await pair.locator(".eg-profile-example").getAttribute("aria-pressed"), "true");
    assert.deepEqual(await pair.locator(".eg-profile-row").evaluateAll(rows => rows.map(r => r.dataset.pinValue)), ["87.1%", "50%"]);
    await button("Share view").click();
    const link = await page.getByLabel("Pangenome link", { exact: true }).inputValue();
    assert.ok(link.startsWith(site) && link.includes("#pangenome="));
    if (shared) assert.equal(link, shared);
    assert.deepEqual(errors, []);
    for (const [source, count] of Object.entries(received)) assert.ok(count > 0, "No 206 responses for " + source);
    console.log(shared ? "Reopened PTPRN2" : "Pinned PTPRN2", await pair.getAttribute("data-pin-summary"), received);
    return link;
  } catch (error) {
    console.error("Received ranges", received, errors, (await pane.innerText({ timeout: 1500 }).catch(() => "")).slice(0, 950));
    throw error;
  } finally {
    await page.close();
  }
}

try {
  const link = await visit();
  await visit(link);
  if (checkBasic) await visit(link, true);
} finally {
  await browser.close();
}
