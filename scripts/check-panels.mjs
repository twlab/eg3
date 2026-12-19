// Exercise the compiled site at the WashU origin. Every request is intercepted.
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { chromium } from "playwright-core";
import { checkStartup } from "./check-startup.mjs";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  await checkStartup(browser, dist, site);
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
  assert.ok(current.version);
  const update = page.getByRole("alert").filter({ hasText: "A new version of the browser is available." });

  await tracks.press("Enter");
  await remote.waitFor();
  assert.equal(await focused(button("Annotation Tracks")), true);
  await remote.press("Enter");
  await button("Dock right").waitFor();
  assert.equal(await focused(button("Back")), true);
  await page.keyboard.press("Enter");
  await remote.waitFor();
  assert.equal(await focused(remote), true);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await focused(tracks), true);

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
  assert.equal((await panel.boundingBox()).width, 390);
  assert.equal((await main.boundingBox()).width, 390);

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

  // Public hub discovery is opt-in. Only a matching assembly can be loaded,
  // and adding its metadata to the facet table must not contact a file host.
  let directories = 0;
  let listings = 0;
  let signals = 0;
  const hubUrl = "https://tracks.example.org/hub.txt";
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
      { hubUrl: hubUrl + ".other", shortLabel: "Other", dbList: "hg19,hg380," },
    ] } });
  });
  await page.route("https://api.genome.ucsc.edu/list/tracks?*", route => {
    listings++;
    const url = decodeURIComponent(route.request().url());
    assert.ok(url.endsWith("hubUrl=" + hubUrl + ";genome=hg38;trackLeavesOnly=1"));
    return route.fulfill({ headers: cors, json: { hubUrl, hg38: {
      signal: { shortLabel: "Heart signal", type: "bigWig", bigDataUrl: "https://tracks.example.org/heart.bw" },
      unsupported: { type: "bigMaf", bigDataUrl: "https://tracks.example.org/other.bb" },
    } } });
  });
  await page.goto(site + "?genome=hg38");
  await tracks.click();
  await button("Public Data Hubs").click();
  assert.equal(await button("WashU").getAttribute("aria-pressed"), "true");
  assert.equal(directories, 0);
  await button("UCSC").click();
  await panel.getByRole("button", { name: "Retry", exact: true }).click();
  await button("Load Heart for hg38").waitFor();
  assert.equal(await button("Load Other for hg38").count(), 0);
  assert.equal(listings, 0);
  const hubSearch = page.getByLabel("Search hubs", { exact: true });
  await hubSearch.fill("brain");
  await panel.getByText("No hubs match your search.").waitFor();
  await hubSearch.fill("cardiac");
  await button("Load Heart for hg38").click();
  await panel.getByText("Skipped 1 duplicate or unsupported entry.").waitFor();
  await panel.locator(".facet-item").filter({ hasText: "0/1" }).waitFor();
  await button("WashU").click();
  await button("UCSC").click();
  assert.equal(await button("Loaded Heart for hg38").isDisabled(), true);
  assert.equal(directories, 2);
  assert.equal(listings, 1);
  assert.equal(signals, 0);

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
      "hub.txt": `hub panda\nuseOneFile on\n\ngenome ${id}\nchromSizes ${id}.chrom.sizes.txt\ntwoBitPath ${id}.2bit\ndefaultPos NC_1.1:101-1000`,
      [id + ".chrom.sizes.txt"]: "NC_1.1\t5000",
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
  await page.getByText(id, { exact: true }).click();
  await page.locator(".assembly-button").filter({ hasText: id }).waitFor();
  assert.deepEqual(seen, ["UCSC_GI.assemblyHubList.txt", "hub.txt", id + ".chrom.sizes.txt"]);
  assert.equal(analytics, 0);
  assert.deepEqual(errors, []);
  console.log("Passed version and update checks, panel navigation, docking, search, public hubs, GenArk, HPRC, consent and mobile checks.");
} finally {
  await browser.close();
}
