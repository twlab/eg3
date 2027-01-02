// Exercise the compiled site at the WashU origin. Every request is intercepted.
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { checkFigures } from "./check-figures.mjs";
import { checkRegionSets } from "./check-region-sets.mjs";
import { checkSubmenus } from "./check-submenus.mjs";
import { checkGenomeBuilder } from "./check-genome-builder.mjs";
import { checkStartup } from "./check-startup.mjs";
import { checkPangenome } from "./check-pangenome.mjs";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
// Release verification calls this script without arguments and must still
// run all four checks. Each one owns its own page or browser context.
const groups = new Map([
  ["startup", checkStartup],
  ["pangenome", checkPangenome],
  ["genomes", checkGenomeBuilder],
  ["panels", checkPanels],
]);
const args = process.argv.slice(2);
if (args.length > 1 || (args.length && !groups.has(args[0]))) {
  throw new Error("Expected one of " + [...groups.keys()].join(", ") + " or no arguments for all four");
}
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  for (const name of args.length ? args : groups.keys()) {
    await groups.get(name)(browser, dist, site);
  }
} finally {
  await browser.close();
}

async function checkPanels(browser, dist, site) {
  const page = await browser.newPage({ viewport: { width: 1380, height: 824 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const errors = [];
  const snpRequests = [];
  const hg38 = "https://rest.ensembl.org/variation/human/";
  const hg19 = "https://grch37.rest.ensembl.org/variation/human/";
  const mapping = (assembly, base) => ({
    assembly_name: assembly, seq_region_name: "19", start: base, end: base,
    strand: 1, allele_string: "C/T", location: `19:${base}-${base}`,
  });
  let analytics = 0;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
    if (url.href.startsWith(site)) {
      const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
      if (file.startsWith(dist + path.sep)) return route.fulfill({ path: file });
    }
    if (url.pathname.startsWith("/variation/")) {
      const headers = { "access-control-allow-origin": "*", "access-control-allow-headers": "content-type" };
      if (route.request().method() === "OPTIONS") return route.fulfill({ headers, status: 204 });
      snpRequests.push(url.origin + url.pathname);
      if (!url.pathname.endsWith("/rs7412")) {
        return route.fulfill({ headers, status: 400, json: { error: "Variant not found" } });
      }
      // Offer both builds so an incorrect assembly filter would show two locations.
      return route.fulfill({ headers, json: {
        name: "rs7412", source: "dbSNP", ambiguity: "Y", ancestral_allele: "C", synonyms: [],
        mappings: [mapping("GRCh37", 45412079), mapping("GRCh38", 44908822)],
      } });
    }
    if (url.hostname === "www.googletagmanager.com") analytics++;
    // No analytics, genome files or other third-party content is needed.
    return route.abort();
  });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  const button = name => page.getByRole("button", { name, exact: true });
  const panel = page.locator(".eg-menu-anchor .eg-panel");
  const main = page.locator(".eg-main");
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const tracks = button("Tracks");
  const remote = button("Remote Tracks");

  // The navbar shows the release number. Open tabs compare the separate
  // build ID in version.json, which can change between builds of one release.
  const { version } = JSON.parse(readFileSync("eg-browser/package.json", "utf8"));
  await page.locator(".browser-header").getByText("v" + version, { exact: true }).waitFor();
  const versionUrl = site + "version.json";
  const checkForUpdate = async () => {
    const response = page.waitForResponse(versionUrl);
    await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange")));
    return (await response).json();
  };
  const current = await checkForUpdate();
  assert.match(current.version, /^\d+$/);
  assert.equal(current.release, version);
  assert.equal(current.edition, "full");
  const update = page.getByRole("alert").filter({ hasText: "A new version of the browser is available." });

  // Keep the first import pending so focus checks exercise a cold open.
  async function openSlowTab(name, moveFocus = false) {
    const chunk = site + "assets/" + name + "Tab-*.js";
    let release;
    const pending = new Promise(resolve => { release = resolve; });
    await page.route(chunk, async route => {
      await pending;
      return route.fallback();
    }, { times: 1 });
    try {
      await button(name).press("Enter");
      await panel.getByRole("status").filter({ hasText: "Loading panel" }).waitFor();
      if (moveFocus) await page.keyboard.press("Shift+Tab");
    } finally {
      release();
    }
  }
  await openSlowTab("Tracks");
  await remote.waitFor();
  assert.equal(await focused(button("Annotation Tracks")), true);
  assert.ok(await button("Track List").evaluate(row =>
    row.getBoundingClientRect().bottom <= row.closest(".eg-panel").getBoundingClientRect().bottom));
  await remote.press("Enter");
  await button("Dock right").waitFor();
  assert.equal(await focused(button("Back")), true);
  await page.keyboard.press("Enter");
  await remote.waitFor();
  assert.equal(await focused(remote), true);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await focused(tracks), true);

  await openSlowTab("Apps", true);
  await button("Region Set View").waitFor();
  assert.equal(await focused(button("Close")), true);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });

  // Each keyboard retry needs a fresh URL for the same file so browsers
  // that remember a rejected import will still request it.
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByTitle("Menu", { exact: true });
  const shareChunk = site + "assets/ShareTab-*.js*";
  const shareRequests = [];
  await page.route(shareChunk, route => {
    shareRequests.push(new URL(route.request().url()));
    return shareRequests.length <= 2 ? route.abort() : route.fallback();
  });
  await menu.press("Enter");
  await button("Share").press("Enter");
  for (let attempt = 1; attempt <= 2; attempt++) {
    await panel.getByRole("alert").waitFor();
    assert.equal(shareRequests.length, attempt);
    assert.equal(await focused(panel.getByRole("button", { name: "Retry", exact: true })), true);
    await Promise.all([page.waitForRequest(shareChunk), page.keyboard.press("Enter")]);
  }
  await panel.getByLabel("Full link").waitFor();
  assert.equal(await focused(button("URL")), true);
  assert.ok(shareRequests.every(url => url.pathname === shareRequests[0].pathname && !url.hash));
  assert.equal(new Set(shareRequests.map(url => url.search)).size, 3);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await focused(menu), true);
  await menu.press("Enter");
  await button("Share").press("Enter");
  await panel.getByLabel("Full link").waitFor();
  assert.equal(shareRequests.length, 3);
  await page.unroute(shareChunk);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await page.setViewportSize({ width: 1380, height: 824 });
  // The mobile menu can still expose a second Tracks button while exiting.
  await page.locator(".eg-mobile-menu").waitFor({ state: "detached" });

  await tracks.click();
  assert.equal(await button("Dock right").count(), 0);
  await button("Keep open").click();
  await main.click({ position: { x: 5, y: 20 } });
  assert.equal(await button("Keep open").getAttribute("aria-pressed"), "true");
  await remote.click();
  const url = page.getByLabel("File URL", { exact: true });
  const draft = "https://example.org/sample.bigWig";
  await url.fill(draft);
  assert.equal(await update.count(), 0);
  await page.route(versionUrl, route => route.fulfill({ json: { version: current.version + "-next" } }));
  await checkForUpdate();
  await update.getByRole("button", { name: "Refresh" }).waitFor();
  await update.getByRole("button", { name: "Dismiss" }).click();
  await page.unroute(versionUrl);
  assert.equal(await url.inputValue(), draft);
  assert.equal(await update.count(), 0);
  const fullWidth = (await main.boundingBox()).width;
  await button("Dock right").click();
  await button("Undock").waitFor();
  const dock = await panel.boundingBox();
  const view = await main.boundingBox();
  assert.ok(view.width < fullWidth && Math.abs(view.x + view.width - dock.x) < 1);
  assert.equal(analytics, 0);
  await button("Decline").click();
  await page.locator(".consent-bar").waitFor({ state: "hidden" });
  assert.ok((await panel.boundingBox()).height > dock.height);
  await button("Undock").click();
  assert.equal(await url.inputValue(), draft);
  assert.equal((await main.boundingBox()).width, fullWidth);
  await button("Settings").click();
  assert.equal(await button("Keep open").getAttribute("aria-pressed"), "false");
  await main.click({ position: { x: 5, y: 20 } });
  await panel.waitFor({ state: "hidden" });

  await page.locator(".region-button").click();
  await button("Dock right").click();
  const snp = panel.getByLabel("SNP ID", { exact: true });
  const location = base => panel.getByRole("button").filter({ hasText: `chr19:${base}-${base}` });
  await snp.fill("rs7412");
  await snp.press("Enter");
  await location(44908822).waitFor();
  assert.equal(await location(45412079).count(), 0);
  await snp.fill("rs123456789");
  await snp.press("Enter");
  await panel.getByRole("alert").waitFor();
  assert.equal(await snp.getAttribute("aria-describedby"), await panel.getByRole("alert").getAttribute("id"));
  assert.equal(await location(44908822).count(), 0);
  assert.deepEqual(snpRequests, [hg38 + "rs7412", hg38 + "rs123456789"]);

  const region = page.getByLabel("Region search", { exact: true });
  await region.fill("chr7:55000000-55220000");
  await region.press("Enter");
  await page.locator(".region-button").filter({ hasText: "chr7" }).waitFor();
  await button("Undock").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Keep open").waitFor();
  assert.equal(await button("Dock right").count(), 0);
  // The dock must release the entire available width. A classic scrollbar
  // reserves its gutter even when the content fits. Overlay scrollbars use 0.
  const workspace = page.locator(".eg-workspace");
  assert.equal((await workspace.boundingBox()).width, 390);
  const mobileWidth = await workspace.evaluate(el => el.clientWidth);
  assert.equal((await panel.boundingBox()).width, mobileWidth);
  assert.equal((await main.boundingBox()).width, mobileWidth);

  await page.setViewportSize({ width: 1380, height: 824 });
  async function openSearch(genome) {
    await page.goto(site + "?genome=" + genome + "&position=chr1:2000000-2030000");
    await page.locator(".assembly-button").filter({ hasText: genome }).waitFor();
    await page.locator(".region-button").click();
    await region.waitFor();
  }
  await openSearch("hg19");
  await snp.fill("rs7412");
  await snp.press("Enter");
  await location(45412079).click();
  await page.locator(".region-button").filter({ hasText: "chr19:45412079-45412079" }).waitFor();
  assert.equal(snpRequests.at(-1), hg19 + "rs7412");

  await openSearch("mm10");
  await panel.getByRole("combobox", { name: /Gene symbol/ }).waitFor();
  assert.equal(await panel.getByText(/^SNP search$/i).count(), 0);
  assert.equal(await snp.count(), 0);
  assert.equal(snpRequests.length, 3);

  await checkFigures(page, site);
  await checkRegionSets(page, site);
  await checkSubmenus(page, site);

  // WashU directory search should span hub fields. Only an explicit load
  // makes the hub's individual tracks searchable.
  const directoryUrl = "https://api.genome.ucsc.edu/list/publicHubs";
  const hubRoute = "https://api.genome.ucsc.edu/list/tracks?*";
  const registryRequests = [];
  const liveHub = "https://example.org/retina/hub.txt";
  const headers = { "access-control-allow-origin": "*" };
  await page.route(directoryUrl, route => {
    registryRequests.push(route.request().url());
    if (registryRequests.length === 1) return route.fulfill({ status: 503, headers });
    return route.fulfill({ headers, json: { publicHubs: [
      { hubUrl: liveHub, shortLabel: "Retina study", longLabel: "Eye group", dbList: "hg38," },
      { hubUrl: liveHub + ".other", shortLabel: "Other retina", longLabel: "Eye group", dbList: "hg19," },
    ] } });
  });
  let liveReads = 0;
  await page.route(hubRoute, route => {
    liveReads++;
    return route.fulfill({ headers, json: { hubUrl: liveHub, hg38: {
      signal: { shortLabel: "Retina glia ATAC", type: "bigWig", bigDataUrl: "https://example.org/test/glia.bw" },
    } } });
  });
  const hubFile = "https://example.org/test/eye.json";
  const hubReads = [];
  const genomePath = site + "assets/genomes/hg38-*.json";
  await page.route(genomePath, route => {
    const file = path.basename(new URL(route.request().url()).pathname);
    const genome = JSON.parse(readFileSync(path.join(dist, "assets/genomes", file)));
    genome.publicHubList = [
      { genome: "hg38", name: "Eye atlas", collection: "Test group", url: hubFile, description: "Retina" },
      { genome: "hg38", name: "Heart atlas", collection: "Test group", url: hubFile + ".other" },
    ];
    return route.fulfill({ json: genome });
  });
  await page.route("https://example.org/test/**", route => {
    const url = route.request().url();
    hubReads.push(url);
    if (url !== hubFile) return route.abort();
    const row = { name: "Astrocyte", type: "bigwig", url: "data.bw", metadata: { Assay: "ATAC", Sample: ["Eye", "Glia"] } };
    return route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: [row, row] });
  });
  await page.goto(site + "?genome=hg38");
  await tracks.click();
  await button("Public Data Hubs").click();
  const directoryQuery = panel.getByLabel("Search hubs", { exact: true });
  assert.deepEqual(registryRequests, []);
  await directoryQuery.fill("hg38 retina group");
  await button("Load Eye atlas for hg38").waitFor();
  await panel.getByRole("button", { name: "Retry", exact: true }).click();
  await button("Load Retina study for hg38").waitFor();
  await directoryQuery.fill("retina");
  assert.equal(await panel.getByText("Other retina", { exact: true }).count(), 0);
  await directoryQuery.fill("hg38 retina group");
  await button("WashU · 1").click();
  assert.equal(await button("Load Retina study for hg38").count(), 0);
  await button("All").click();
  assert.deepEqual(registryRequests, [directoryUrl, directoryUrl]);
  assert.equal(liveReads, 0);
  assert.equal(await button("Load Heart atlas for hg38").count(), 0);
  assert.deepEqual(hubReads, []);
  const hubInfo = button("More info about Eye atlas");
  await hubInfo.click();
  const details = page.getByRole("dialog", { name: "Eye atlas" });
  await details.getByText("Retina", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await details.waitFor({ state: "hidden" });
  assert.ok(await focused(hubInfo));
  assert.equal(await directoryQuery.inputValue(), "hg38 retina group");
  await button("Load Eye atlas for hg38").click();
  await button("Loaded Eye atlas for hg38").waitFor();
  await button("Loaded tracks").click();
  await panel.getByText("Facet table", { exact: true }).waitFor();
  await panel.getByLabel("Search loaded tracks").fill("glia atlas atac");
  await panel.getByText("1 match", { exact: true }).waitFor();
  assert.deepEqual(hubReads, [hubFile]);
  const dataFile = page.waitForRequest("https://example.org/test/data.bw*");
  await button("Add Astrocyte").click();
  await dataFile;
  assert.ok(await button("Displayed Astrocyte").isDisabled());
  await panel.getByRole("button", { name: "Clear search", exact: true }).click();
  await panel.getByText("Facet table", { exact: true }).waitFor();
  await button("Hubs").click();
  assert.equal(await directoryQuery.inputValue(), "hg38 retina group");
  await button("Load Retina study for hg38").click();
  await panel.getByRole("checkbox", { name: "Retina glia ATAC" }).waitFor();
  await button("Back").click();
  await button("Loaded tracks").click();
  await panel.getByLabel("Search loaded tracks").fill("glia atac");
  await panel.getByText("2 matches", { exact: true }).waitFor();
  assert.ok(await button("Displayed Astrocyte").isDisabled());
  assert.ok(await button("Add Retina glia ATAC").isEnabled());
  assert.equal(liveReads, 1);
  assert.equal(registryRequests.length, 2);
  assert.ok(!hubReads.some(url => url.includes("glia.bw")));

  // The combined search uses the same loaded tracks and only requests
  // directory and catalog metadata once the user submits a query.
  const { catalogs, files, chip, boundary, assemblies } = await mockCollections(page);
  const publicSearch = panel.getByRole("searchbox", { name: "Search public data", exact: true });
  const searchButton = panel.getByRole("button", { name: "Search", exact: true });
  const initialHubReads = hubReads.slice();
  await button("Back").click();
  await button("Search Public Data").click();
  await publicSearch.fill("retina");
  assert.equal(registryRequests.length, 2);
  assert.deepEqual(catalogs, []);
  await publicSearch.press("Enter");
  await button("Loaded Eye atlas for hg38").waitFor();
  await button("Reopen Retina study for hg38").waitFor();
  await button("Add Retina glia ATAC").waitFor();
  await button("Add 4DNFI4DXOG39").waitFor();
  for (const suffix of ["BBB", "CCC", "DDD"]) await button("Add ENCFF000" + suffix).waitFor();
  assert.deepEqual(catalogs.toSorted(), ["4dn", "chip", "hic", "other", "signals"]);
  await button("Retry ChIP signals").click();
  await button("Add ENCFF000AAA").waitFor();
  assert.deepEqual([...new Set(assemblies)], ["hg38"]);

  // Switching sources must keep the current page reachable in both directions.
  await publicSearch.fill("H3K27ac");
  await publicSearch.press("Enter");
  await button("Show more files for ENCODE · ChIP signals").click();
  await button("Next").click();
  await button("Add ENCFF030AAA").waitFor();
  const sources = panel.getByRole("group", { name: "Filter by source" });
  await sources.getByRole("button", { name: /^WashU/ }).click();
  assert.equal(await button("Add ENCFF030AAA").count(), 0);
  await sources.getByRole("button", { name: /^ENCODE/ }).click();
  await button("Add ENCFF030AAA").waitFor();
  await button("Previous").click();
  await button("Add ENCFF000AAA").waitFor();

  // A later search must replace every result group, including categories
  // that now have no matches. An already displayed track cannot be added twice.
  await publicSearch.fill("glia atac");
  await searchButton.click();
  await button("Displayed Astrocyte").waitFor();
  assert.ok(await button("Displayed Astrocyte").isDisabled());
  assert.equal(await button("Add ENCFF000AAA").count(), 0);
  assert.equal(await button("Add 4DNFI4DXOG39").count(), 0);
  await publicSearch.fill("K562 h3K27ac");
  await publicSearch.press("Enter");
  await button("Add ENCFF000AAA").waitFor();
  assert.equal(await button("Add Retina glia ATAC").count(), 0);
  assert.equal(registryRequests.length, 3);
  assert.equal(liveReads, 1);
  assert.deepEqual(hubReads, initialHubReads);
  assert.deepEqual(catalogs.toSorted(), ["4dn", "chip", "chip", "hic", "other", "signals"]);
  assert.deepEqual(files, []);
  const fromSearch = page.waitForRequest(chip);
  await button("Add ENCFF000AAA").click();
  await fromSearch;
  assert.ok(await button("Displayed ENCFF000AAA").isDisabled());
  assert.ok(files.every(url => url === chip));

  await page.unroute(hubRoute);
  await page.unroute(directoryUrl);
  await page.unroute(genomePath);

  // Public hub discovery is opt-in. Only a matching assembly can be loaded,
  // and adding its metadata to the facet table must not contact a file host.
  let directories = 0;
  let listings = 0;
  let signals = 0;
  const hubUrl = "https://custom.example.org/hub.txt";
  const cors = { "access-control-allow-origin": "*" };
  await page.route("https://tracks.example.org/**", route => {
    signals++;
    return route.abort();
  });
  await page.route("https://api.genome.ucsc.edu/list/publicHubs", route => {
    directories++;
    if (directories === 1) return route.fulfill({ status: 503, headers: cors });
    return route.fulfill({ headers: cors, json: { publicHubs: [
      { hubUrl, shortLabel: "Heart", longLabel: "Cardiac atlas", dbList: "hg38,mm10," },
      { hubUrl: hubUrl + ".old", shortLabel: "Archive", dbList: "hg38," },
      { hubUrl: hubUrl + ".slow", shortLabel: "Slow", dbList: "hg38," },
      { hubUrl: hubUrl + ".other", shortLabel: "Other", dbList: "hg19,hg380," },
    ] } });
  });
  let releaseSlow;
  const slow = new Promise(resolve => { releaseSlow = resolve; });
  await page.route("https://api.genome.ucsc.edu/list/tracks?*", async route => {
    const url = decodeURIComponent(route.request().url());
    if (url.includes(".old;")) {
      return route.fulfill({ headers: cors, json: { hubUrl: hubUrl + ".old", hg38: {
        old: { shortLabel: "Archive signal", type: "bigWig", bigDataUrl: "http://tracks.example.org/old.bw" },
      } } });
    }
    if (url.includes(".slow;")) {
      await slow;
      return route.fulfill({ headers: cors, json: { hubUrl: hubUrl + ".slow", hg38: {
        slow: { shortLabel: "Slow signal", type: "bigWig", bigDataUrl: "https://tracks.example.org/slow.bw" },
      } } });
    }
    listings++;
    assert.ok(url.endsWith("hubUrl=" + hubUrl + ";genome=hg38"));
    return route.fulfill({ headers: cors, json: { hubUrl, hg38: {
      signal: { shortLabel: "Heart signal", type: "bigWig", bigDataUrl: "https://tracks.example.org/heart.bw" },
      unsupported: { type: "bigMaf", bigDataUrl: "https://tracks.example.org/other.bb" },
    } } });
  });
  // Keep one initial signal pending while selecting a new one. Initial rendering
  // must not swallow later edits. Use a WashU JSON5 hub to exercise both formats.
  const initial = "https://initial.example.org/";
  let finishInitial;
  const hold = new Promise(resolve => { finishInitial = resolve; });
  await page.route(initial + "hub.json", route => route.fulfill({ headers: cors,
    body: "[{type:'ruler',name:'Ruler',showOnHubLoad:true},{type:'bigwig',name:'Pending',url:'slow.bw',showOnHubLoad:true}]",
  }));
  await page.route(initial + "slow.bw*", async route => {
    await hold;
    return route.abort();
  });
  const initialRequest = page.waitForRequest(initial + "slow.bw*");
  await page.goto(site + "?genome=hg38&noDefaultTracks=1&hub=" + encodeURIComponent(initial + "hub.json"));
  await initialRequest;
  await tracks.click();
  await button("Public Data Hubs").click();
  await panel.getByLabel("Search hubs", { exact: true }).waitFor();
  assert.equal(await button("UCSC").count(), 0);
  assert.equal(directories, 0);
  await button("Back").click();
  await button("UCSC Hubs").click();
  await panel.getByRole("button", { name: "Retry", exact: true }).click();
  await button("Load Heart for hg38").waitFor();
  assert.equal(await button("Load Other for hg38").count(), 0);
  assert.equal(listings, 0);
  const currentOnly = page.getByLabel("Current genome only");
  await currentOnly.uncheck();
  await panel.getByText("Other", { exact: true }).waitFor();
  assert.equal(await button("Load Other for hg38").count(), 0);
  await currentOnly.check();
  const hubSearch = page.getByLabel("Search hubs", { exact: true });
  await hubSearch.fill("brain");
  await panel.getByText("No hubs match your search.").waitFor();
  await hubSearch.fill("cardiac");
  await button("Load Heart for hg38").click();
  await panel.getByText("Skipped 1 duplicate or unsupported entry.").waitFor();
  const heart = page.getByRole("checkbox", { name: "Heart signal" });
  await heart.waitFor();
  await button("Back").click();
  await hubSearch.fill("");
  const isSlow = request => request.url().includes(".slow;");
  const pending = page.waitForRequest(isSlow);
  const aborted = page.waitForEvent("requestfailed", isSlow);
  await button("Load Slow for hg38").click();
  await pending;
  await button("Reopen Heart for hg38").click();
  releaseSlow();
  await aborted;
  await heart.waitFor();
  assert.equal(directories, 2);
  assert.equal(listings, 1);
  assert.equal(signals, 0);
  await button("Back").click();
  await button("Load Archive for hg38").click();
  await panel.getByText("Metadata only.", { exact: true }).waitFor();
  await button("Details for Archive signal").click();
  assert.equal(await panel.getByRole("checkbox").count(), 0);
  assert.equal(await panel.getByRole("link", { name: /bigwig file/i }).count(), 0);
  assert.equal(await button("Add selected").count(), 0);
  await button("Back").click();
  await button("Add hub from URL").click();
  await panel.getByLabel("Remote Hub URL").waitFor();
  await panel.getByText("UCSC track hubs", { exact: true }).waitFor();
  await button("Back").click();
  await button("Back").click();
  await button("Track Facet Table").click();
  await panel.locator(".facet-item").filter({ hasText: "0/1" }).first().click();
  // Search as soon as the facet opens. The first query used to be lost
  // until another keystroke, even if its value was visible in the box.
  const facetQuery = panel.getByLabel("Search track labels and metadata");
  const addPage = panel.getByRole("button", { name: "Add all in page" });
  await facetQuery.fill("unmatched-label");
  await panel.getByText("No matching tracks.").waitFor();
  assert.ok(await addPage.isDisabled());
  assert.equal(await button("Add Heart signal").count(), 0);
  await facetQuery.fill("heart");
  await facetQuery.fill("unmatched-label");
  await facetQuery.fill("");
  await button("Add Heart signal").waitFor();
  assert.ok(await addPage.isEnabled());
  assert.equal(signals, 0);
  await button("Back to facet table").click();
  await button("Back").click();

  // Native hub metadata is fetched directly, including nested relative paths.
  // Only a selection should start the data reader, never a hidden sibling.
  // A custom connection to a listed URL must not replace the public connection.
  const custom = hubUrl;
  const metadata = {
    "/hub.txt": "hub lab\nshortLabel Lab\ngenomesFile genomes.txt",
    "/genomes.txt": "genome hg19\ntrackDb wrong.txt\n\ngenome hg38\ntrackDb hg38/trackDb.txt",
    "/hg38/trackDb.txt": "track set\nshortLabel Samples\ncompositeTrack on\ntype bigWig\n\ninclude assays/signals.txt",
    "/hg38/assays/signals.txt": ["One", "Two", ...Array.from({ length: 10 }, (_, i) => "Row" + i)].map(name =>
      "track " + name + "\nparent set\nshortLabel Signal " + name + "\nbigDataUrl ../" + name + ".bw"
    ).join("\n\n"),
  };
  const requests = [];
  await page.route("https://custom.example.org/**", route => {
    const file = new URL(route.request().url()).pathname;
    requests.push(file);
    return metadata[file] ? route.fulfill({ headers: cors, body: metadata[file] }) : route.abort();
  });
  await remote.click();
  await button("Add Data Hubs").click();
  const address = panel.getByLabel("Remote Hub URL");
  await address.fill(custom);
  await address.press("Enter");
  const one = page.getByRole("checkbox", { name: "Signal One" });
  const two = page.getByRole("checkbox", { name: "Signal Two" });
  await one.waitFor();
  await button("Collapse all").click();
  await one.waitFor({ state: "hidden" });
  await button("Expand all").click();
  await button("Details for Signal One").click();
  assert.equal(await panel.getByRole("link", { name: /bigwig file/i }).getAttribute("href"),
    "https://custom.example.org/hg38/One.bw");
  const trackSearch = panel.getByLabel("Search tracks in this hub");
  await trackSearch.fill("One");
  await button("Select all in Samples").click();
  await trackSearch.fill("");
  assert.equal(await one.isChecked(), true);
  assert.equal(await two.isChecked(), false);
  assert.deepEqual(requests, Object.keys(metadata));
  assert.equal(listings, 1);
  const firstData = page.waitForRequest("https://custom.example.org/hg38/One.bw");
  await button("Add 1 track").click();
  await firstData;
  finishInitial();
  await panel.getByText("Added 1", { exact: true }).waitFor();
  assert.equal(await one.isDisabled(), true);
  await button("Back").click();
  await button("Back").click();
  const reopenLab = button("Lab · hg38");
  // The shared search includes connected public UCSC tracks, never pasted
  // custom hubs, unsupported rows or HTTP-only metadata previews.
  await button("Public Data Hubs").click();
  await button("View tracks in the facet table").click();
  const publicQuery = panel.getByLabel("Search loaded tracks");
  await publicQuery.fill("signal");
  await panel.getByText("1 match", { exact: true }).waitFor();
  await button("Add Heart signal").waitFor();
  await publicQuery.fill("Signal Two");
  await panel.getByText("No loaded tracks match your search.").waitFor();
  await button("Back").click();
  await reopenLab.click();
  assert.equal(await one.isDisabled(), true);
  await button("Disconnect hub").click();
  await remote.waitFor();
  assert.equal(await reopenLab.count(), 0);
  assert.ok(!requests.includes("/hg38/Two.bw"));
  assert.equal(signals, 0);

  // Hold the same-assembly link open long enough to catch a transient
  // remount of the last session and its previously selected Signal One.
  let releaseLink;
  const linkedHub = new Promise(resolve => { releaseLink = resolve; });
  await page.route(custom, async route => {
    await linkedHub;
    await route.fallback();
  }, { times: 1 });
  requests.length = 0;
  try {
    await page.goto(site + "?genome=hg38&hub=" + encodeURIComponent(custom));
    await button("Keep previous session").waitFor();
    assert.equal(await page.locator(".TrackLegend-label").count(), 0);
  } finally {
    releaseLink();
  }
  await tracks.click();
  await reopenLab.click();
  await one.waitFor();
  assert.equal(await one.isChecked(), false);
  assert.deepEqual(requests.filter(file => file.endsWith(".txt")), Object.keys(metadata));
  assert.equal(listings, 1);

  // Filtering from page two must return to page one and restrict a bulk
  // add to the visible matches. All data and trackDb requests are intercepted.
  await button("Back").click();
  await button("Track Facet Table").click();
  await panel.getByRole("button", { name: "Custom", exact: true }).click();
  await panel.locator(".facet-item").filter({ hasText: "0/12" }).first().click();
  await button("Next page").first().click();
  await panel.locator('.hub-page input[value="2"]').first().waitFor();
  await facetQuery.fill("  hG38  TWO   samples  bigwig ");
  await button("Add Signal Two").waitFor();
  assert.equal(await panel.locator(".hub-table-scroll tbody tr").count(), 1);
  assert.equal(await panel.locator(".hub-page input").first().inputValue(), "1");
  assert.equal(requests.filter(file => file.endsWith(".bw")).length, 0);
  const onlyTwo = page.waitForRequest("https://custom.example.org/hg38/Two.bw");
  await addPage.click();
  await onlyTwo;
  await panel.locator(".hub-table-scroll").getByText("Added", { exact: true }).waitFor();
  assert.ok(await addPage.isDisabled());
  assert.deepEqual([...new Set(requests.filter(file => file.endsWith(".bw")))], ["/hg38/Two.bw"]);

  // Collections are on demand. A category change must not lose prior picks,
  // and no accession file may load just because it appeared in the results.
  catalogs.length = files.length = 0;
  await page.goto(site + "?genome=hg38");
  await tracks.click();
  assert.deepEqual(catalogs, []);
  await button("ENCODE").click();
  await button("Try again").click();
  const checkFile = name => panel.getByRole("checkbox", { name, exact: true });
  const first = checkFile("ENCFF000AAA");
  await first.check();
  await button("Next").click();
  await checkFile("ENCFF030AAA").waitFor();
  await panel.getByLabel("Search files").fill("k562 h3K27ac");
  await panel.getByText("1 file").waitFor();
  assert.equal(await first.isChecked(), true);
  await panel.getByLabel("Output", { exact: true }).selectOption("signal");
  await panel.getByText(/No matching files/).waitFor();
  await button("Reset filters").click();
  await first.waitFor();
  await button("Peaks & annotations").click();
  await checkFile("ENCFF000BBB").check();
  await button("Add 2 tracks").waitFor();
  await checkFile("ENCFF000BBB").uncheck();
  assert.deepEqual(catalogs, ["chip", "chip", "other"]);
  assert.deepEqual(files, []);
  const selectedFile = page.waitForRequest(chip);
  await button("Add 1 track").click();
  await selectedFile;
  await button("ChIP signals").click();
  await first.waitFor();
  assert.equal(await first.isDisabled(), true);
  await button("Back").click();
  await button("4DN").click();
  await checkFile("4DNFI4DXOG39").check();
  assert.equal(catalogs.at(-1), "4dn");
  const selectedBed = page.waitForRequest(boundary);
  await button("Add 1 track").click();
  await selectedBed;
  assert.ok(files.every(url => url === boundary || url === chip));
  await page.goto(site + "?genome=hg19");
  await tracks.click();
  await button("ENCODE").waitFor();
  assert.equal(await button("4DN").count(), 0);
  const beforeHg19 = catalogs.length;
  assemblies.length = 0;
  await button("Search Public Data").click();
  await publicSearch.fill("retina");
  await publicSearch.press("Enter");
  for (const suffix of ["AAA", "BBB", "CCC", "DDD"]) await button("Add ENCFF000" + suffix).waitFor();
  assert.deepEqual(catalogs.slice(beforeHg19).sort(), ["chip", "hic", "other", "signals"]);
  assert.deepEqual([...new Set(assemblies)], ["hg19"]);

  // Exercise discovery from the navbar without contacting UCSC in CI.
  const id = "GCF_002007445.2";
  const listing = "https://hgdownload.soe.ucsc.edu/hubs/";
  const seen = [];
  await page.route(site + "config.json", route => route.fulfill({ json: { genomeCatalogUrl: "./genomes/index.json" } }));
  await page.route(site + "genomes/index.json", route => route.fulfill({ json: {
    schemaVersion: 2, hubs: [{ id: "genark", label: "GenArk", ucscGenArk: true,
      hprcRelease2: { HG00438: { hap1: "GCA_018472595.2", hap2: "GCA_018471515.2", population: "CHS" } },
      species: [{ name: "Human", assemblies: ["hg38"] }] }],
  } }));
  await page.route(listing + "**", route => {
    const file = route.request().url().split("/").pop();
    seen.push(file);
    const headers = { "access-control-allow-origin": "*" };
    const files = {
      "UCSC_GI.assemblyHubList.txt": id + "\tASM200744v3\tAiluropoda melanoleuca\tgiant panda\t9646\tmammals",
      // Start below one pixel per base. A shorter region can trigger a
      // legitimate DNA read while the assembly button is still rendering.
      "hub.txt": `hub panda\nuseOneFile on\n\ngenome ${id}\nchromSizes ${id}.chrom.sizes.txt\ntwoBitPath ${id}.2bit\ndefaultPos NC_1.1:101-4100`,
      [id + ".chrom.sizes.txt"]: "NC_1.1\t50000",
    };
    return files[file] ? route.fulfill({ headers, body: files[file] }) : route.abort();
  });
  await page.goto(site + "?genome=mm10");
  await page.locator(".assembly-button").filter({ hasText: "mm10" }).click();
  let manifests = 0;
  let inventories = 0;
  await page.route("https://hprc-epigenome.s3.us-east-2.amazonaws.com/**", route => {
    inventories++;
    const prefix = new URL(route.request().url()).searchParams.get("prefix");
    assert.equal(prefix, "samples/HG00438/");
    const files = [1, 2].flatMap(hap => ["", ".tbi"].map(suffix =>
      "<Contents><Key>" + prefix + "hap" + hap + "_vs_hg38.gz" + suffix + "</Key><Size>12</Size></Contents>"));
    return route.fulfill({ headers: { "access-control-allow-origin": "*" },
      body: '<ListBucketResult xmlns="http://s3.amazonaws.com/doc/2006-03-01/"><Prefix>' + prefix +
        "</Prefix><IsTruncated>false</IsTruncated>" + files.join("") + "</ListBucketResult>" });
  });
  await page.route("https://epigenome.humanpangenome.org/data/tracks.tsv", route => {
    manifests++;
    const rows = [1, 2].map(hap => ["HG00438", "assembly", 12, "{}", JSON.stringify({
      coordinate: "hg38", querygenome: "HG00438_" + hap, type: "genomealign",
      url: "https://hprc-epigenome.s3.us-east-2.amazonaws.com/samples/HG00438/hap" + hap + "_vs_hg38.gz",
    })].join("\t"));
    rows.push(["HG00438", "annotation", 12, "{}", JSON.stringify({
      coordinate: "HG00438_1", metadata: { genome: "HG00438_1" }, type: "refbed",
      url: "https://hprc-epigenome.s3.us-east-2.amazonaws.com/samples/HG00438/hap1.refbed.gz",
    })].join("\t"));
    return route.fulfill({ headers: { "access-control-allow-origin": "*" },
      body: ["sample_id\tdata_type\tsize_bytes\tdata_attributes\tbrowser_attributes", ...rows].join("\n") });
  });
  const pickerSearch = page.getByLabel("Search for a genome", { exact: true });
  await pickerSearch.fill("HPRC");
  await button("Compare epigenomes for HG00438").waitFor();
  assert.equal(manifests, 0);
  assert.equal(inventories, 0);
  await button("Compare epigenomes for HG00438").click();
  await button("Open comparison · 2 HPRC tracks").waitFor();
  await page.getByText("CAT2 genes are unavailable for this sample.").waitFor();
  await page.getByLabel("Align both haplotypes to").selectOption("t2t-chm13-v2.0");
  await page.getByText(/Both haplotype alignments are required/).waitFor();
  assert.equal(manifests, 1);
  assert.equal(inventories, 1);
  await pickerSearch.fill("giant panda");
  assert.deepEqual(seen, []);
  await button("Explore UCSC GenArk").click();
  await page.getByLabel("Filter by group").selectOption("mammals");
  assert.deepEqual(seen, ["UCSC_GI.assemblyHubList.txt"]);
  const panda = page.getByText(id, { exact: true });
  await panda.waitFor();
  // Hide the previous result during the directory debounce, even before
  // the new scan completes. The user must not be able to pick a stale hit.
  await pickerSearch.fill("unmatched species");
  assert.equal(await panda.count(), 0);
  await pickerSearch.fill("giant panda");
  await panda.click();
  await page.locator(".assembly-button").filter({ hasText: id }).waitFor();
  await page.locator(".region-button").filter({ hasText: "NC_1.1:101-4100" }).waitFor();
  await page.locator("[data-eg-scroll-root] svg:has(line.svg-line-bg)").first().waitFor();
  assert.deepEqual(seen, ["UCSC_GI.assemblyHubList.txt", "hub.txt", id + ".chrom.sizes.txt"]);
  const sequence = page.waitForRequest(listing + "**/" + id + ".2bit");
  await button("Zoom in 5").click();
  assert.match((await sequence).headers().range, /^bytes=/);
  assert.equal(analytics, 0);
  assert.deepEqual(errors, []);
  console.log("Passed version and update checks, panel navigation, docking, search, public and custom UCSC hubs, ENCODE, 4DN, GenArk, HPRC, consent and mobile checks.");
}

async function mockCollections(page) {
  const cors = { "access-control-allow-origin": "*" };
  const catalogs = [];
  const assemblies = [];
  const files = [];
  const folder = "2020/07/23/d37ff369-d331-400c-9e2a-200841f1bb2c";
  const encodeRoot = "https://encode-public.s3.amazonaws.com/";
  const fourDnRoot = "https://4dn-open-data-public.s3.amazonaws.com/";
  const boundary = fourDnRoot + "fourfront-webprod/wfoutput/1d071487-fc3d-46fd-b652-b5d322b726ae/4DNFI4DXOG39.bed.gz";
  const chip = encodeRoot + folder + "/ENCFF000AAA.bigWig";
  for (const base of [encodeRoot, fourDnRoot]) {
    await page.route(base + "**", route => {
      files.push(route.request().url());
      return route.abort();
    });
  }
  await page.route("https://washu-track-host.s3.amazonaws.com/public/eg3/genomes/*/collections/*.json", route => {
    const [genome, , file] = new URL(route.request().url()).pathname.split("/").slice(-3);
    assemblies.push(genome);
    const category = file.slice("encode-".length, -".json".length);
    const fail = category === "chip" && !catalogs.includes("chip");
    catalogs.push(category);
    if (fail) return route.fulfill({ headers: cors, status: 503 });
    const [suffix, format] = {
      chip: ["AAA", "bigWig"], other: ["BBB", "bigBed"], signals: ["CCC", "bigWig"], hic: ["DDD", "hic"],
    }[category];
    const rows = Array.from({ length: category === "chip" ? 31 : 1 }, (_, i) =>
      ["ENCFF" + String(i).padStart(3, "0") + suffix,
        i ? "GM12878" : "K562", "ChIP-seq", "H3K27ac", "1", "1_1", i ? "signal" : "fold change",
        format, i ? "Lab" : "Retina lab", "ENCSR214UZE", folder]);
    return route.fulfill({ headers: cors, json: { genome, category, rows } });
  });
  await page.route("https://raw.githubusercontent.com/igvteam/igv-data/main/data/4dn/4dn_GRCh38_tracks.txt", route => {
    catalogs.push("4dn");
    return route.fulfill({ headers: cors, body: [
      "url\tProject\tAssembly\tType\tBiosource\tAssay\tReplicate\tDataset\tDescription\tLab\tPublications\tAccession\tExperiment\tname\tcolor\taltColor",
      [boundary, "4DN", "GRCh38", "boundaries", "WTC-11", "DpnII", "merged", "Hi-C", "", "Retina lab", "",
        "4DNFI4DXOG39", "DNESW7WYVHO", "", "", ""].join("\t"),
    ].join("\n") });
  });
  return { catalogs, files, chip, boundary, assemblies };
}
