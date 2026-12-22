import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { checkHubBuilder } from "./check-hub-builder.mjs";
import { checkGeneBuilder } from "./check-gene-builder.mjs";
import { checkIndexedFasta } from "./check-indexed-fasta.mjs";
import { checkLocalFasta } from "./check-local-fasta.mjs";
import { checkGenomeProject } from "./check-genome-project.mjs";
import { checkGenomeHubExport } from "./check-genomehub-export.mjs";
import { checkRememberedFiles } from "./check-remembered-files.mjs";

// Exercise the installed mirror with empty storage and local files only.
async function offlineContext(browser, dist, site) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block" });
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
    const file = path.resolve(dist, url.pathname.slice(new URL(site).pathname.length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });
  return context;
}

export async function checkGenomeBuilder(browser, dist, site) {
  const context = await offlineContext(browser, dist, site);
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));

  const button = name => page.getByRole("button", { name, exact: true });
  const builder = page.locator(".eg-assembly-builder");
  const field = name => builder.getByLabel(name, { exact: true });
  const save = button("Save and open");
  async function addGenome() {
    const tab = button("Add custom genome");
    if ((await tab.getAttribute("aria-pressed")) !== "true") await tab.click();
    await builder.waitFor();
  }
  async function checkView(id, region) {
    await page.locator(".assembly-button").filter({ hasText: id }).waitFor();
    await page.locator("[data-eg-scroll-root] svg:has(line.svg-line-bg)").waitFor();
    assert.equal(await page.locator(".region-button").innerText(), region);
    assert.deepEqual(await page.locator(".TrackLegend-label").allTextContents(), ["Ruler"]);
  }

  try {
    await page.goto(site);
    await button("Decline").click();
    await addGenome();
    await button("Paste sizes").click();
    const text = field("Chromosome sizes or FASTA index");
    await text.fill("chr1 20000\nchr1 30000");
    await button("Read sizes").click();
    await builder.getByText(/Line 2: Duplicate/).waitFor();

    // The chosen sequence is not first. Check its exact name and coordinates
    // both in the portable file and after reloading the local session.
    const id = "Example-assembly.1";
    const contig = "HG002#1#contig-42";
    const region = contig + ":1001-15000";
    await text.fill("chr1 20000\n" + contig + "\t18000");
    await button("Read sizes").click();
    await field("Assembly ID").fill(id);
    await builder.getByRole("combobox", { name: "Chromosome", exact: true }).selectOption(contig);
    await field("Start").fill("1001");
    await field("End").fill("18001");
    assert.ok(await save.isDisabled());
    await field("End").fill("15000");
    const pending = page.waitForEvent("download");
    await button("Download JSON").click();
    const download = await pending;
    assert.match(download.suggestedFilename(), /\.json$/);
    const genome = JSON.parse(readFileSync(await download.path(), "utf8"));
    assert.equal(genome.id, id);
    assert.equal(genome.defaultRegion, region);
    assert.deepEqual(genome.chromosomes, [{ name: "chr1", length: 20000 }, { name: contig, length: 18000 }]);
    await save.click();
    await checkView(id, region);
    await page.reload();
    await checkView(id, region);

    // An assembly built from local sizes has no implicit public catalogs.
    const lookups = [];
    page.on("request", request => {
      if (/list\/publicHubs|\/collections\/encode-|\/4dn_/.test(request.url())) lookups.push(request.url());
    });
    await button("Tracks").click();
    await button("Search Public Data").click();
    await page.getByText("No public hubs are listed for " + id, { exact: false }).waitFor();
    assert.deepEqual(lookups, []);
    await page.keyboard.press("Escape");

    // A second file must not replace a saved assembly with a different map.
    await page.getByTitle("Back to genome selection").click();
    await addGenome();
    await button("My genomes").waitFor();
    assert.equal(await page.getByTitle("View genomes in this collection").innerText(), "1");
    await builder.locator('input[type="file"]').setInputFiles({
      name: "another.fa.fai", mimeType: "text/plain", buffer: Buffer.from("NC_123.4\t9000\t12\t60\t61\r\n"),
    });
    assert.equal(await field("Assembly ID").inputValue(), "another");
    await field("Assembly ID").fill(id);
    await builder.getByText(/already saved on this device/).waitFor();
    assert.ok(await save.isDisabled());
    await field("Assembly ID").fill("another");
    await field("Start").fill("201");
    await field("End").fill("8200");
    await save.click();
    await checkView("another", "NC_123.4:201-8200");

    // The existing JSON importer should accept a generated definition too.
    await page.getByTitle("Back to genome selection").click();
    await addGenome();
    assert.equal(await page.getByTitle("View genomes in this collection").innerText(), "2");
    await button("Import JSON").click();
    const help = button("View Schema");
    await help.click();
    const schema = page.getByRole("dialog", { name: "Custom genome JSON schema" });
    await schema.waitFor();
    await page.keyboard.press("Escape");
    await schema.waitFor({ state: "hidden" });
    assert.ok(await help.evaluate(el => el === document.activeElement));
    await page.locator('input[type="file"][accept=".json"]').setInputFiles({
      name: "copy.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify({ ...genome, id: "copy", name: "copy" })),
    });
    await button("View").click();
    await button("copy").click();
    await checkView("copy", region);
    // At the left boundary the visible window starts at pixel zero of
    // the cache. The larger peak on the next screen must not set the axis.
    await page.getByTitle("Back to genome selection").click();
    await addGenome();
    await button("Example sizes").click();
    await save.click();
    await checkView("example", "chr1:1-100000");
    await button("Tracks").click();
    await button("Local Text Tracks").click();
    await page.getByLabel("Track type", { exact: true }).selectOption("bedGraph");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /Choose text files/ }).click();
    const signal = readFileSync("docs/static/downloads/local/assembly-example.bedgraph", "utf8");
    await (await chooser).setFiles({
      name: "Signal.bedgraph", mimeType: "text/plain",
      buffer: Buffer.from(signal + "chr1\t140000\t150000\t50\n"),
    });
    await button("Add Track").click();
    await button("Back").click();
    await page.locator(".TrackLegend-wrap + svg title").filter({ hasText: /^10 to 0$/ }).waitFor({ state: "attached" });
    const files = await checkGeneBuilder(page);
    const hubPage = await context.newPage();
    hubPage.on("pageerror", error => errors.push(error.message));
    hubPage.setDefaultTimeout(12000);
    await checkHubBuilder(hubPage, site, files);
    assert.deepEqual(errors, []);
    console.log("Passed custom genome sizes, FASTA index, JSON round trip, ID conflict and reload.");
  } finally {
    await context.close();
  }
  await checkLocalFasta(await offlineContext(browser, dist, site), site);
  await checkIndexedFasta(await offlineContext(browser, dist, site), site);
  await checkGenomeProject(() => offlineContext(browser, dist, site), site);
  await checkGenomeHubExport(() => offlineContext(browser, dist, site), site);
  await checkRememberedFiles(() => offlineContext(browser, dist, site), site);
}
