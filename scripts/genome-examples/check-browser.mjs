import assert from "node:assert/strict";
import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { fileURLToPath } from "node:url";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";
import { inBrowser } from "../benchmarks/browser.mjs";

const { values: { screenshots } } = parseArgs({ options: { screenshots: { type: "string" } } });
if (screenshots) mkdirSync(screenshots, { recursive: true });
const dist = fileURLToPath(new URL("../../eg-browser/dist", import.meta.url));
const downloads = new URL("../../docs/static/downloads/genomes/", import.meta.url);
const examples = JSON.parse(readFileSync(new URL("./examples.json", import.meta.url)));
const button = (root, name) => root.getByRole("button", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });

async function openProject(page, { id }, zip = fileURLToPath(new URL(id + ".eg3.zip", downloads))) {
  await button(page, "Open project").click();
  const panel = page.getByRole("region", { name: "Open genome project" });
  await field(panel, "Choose project ZIP").setInputFiles(zip);
  await button(panel, "Open project").click();
}

async function openExample(page, { id, title }) {
  const group = page.getByRole("group", { name: "Example projects" });
  const choose = group.getByRole("button", { name: new RegExp(title.split(",")[0]) });
  const dialog = page.getByRole("dialog");
  const panel = dialog.getByRole("region", { name: "Open genome project" });
  const url = "https://epgg.github.io/downloads/genomes/" + id + ".eg3.zip";
  const headers = { "access-control-allow-origin": "*" };
  const serve = (file = id) => page.route(url, route => route.fulfill({
    path: fileURLToPath(new URL(file + ".eg3.zip", downloads)), headers,
  }), { times: 1 });

  // inBrowser rejects all external requests. Allow only the chosen ZIP, once
  // per click, so prefetching or fetching again during gene search fails.
  await button(page, "Choose a genome").click();
  await group.waitFor();
  const search = field(page, "Search for a genome");
  await search.fill("hg38");
  await group.waitFor({ state: "hidden" });
  await search.clear();
  await group.waitFor();

  if (id === "fly-4-115") {
    // Delay the first transfer until after cancellation, then fail the next.
    const hold = Promise.withResolvers();
    await page.route(url, async route => {
      await hold.promise;
      return route.abort();
    }, { times: 1 });
    try {
      await Promise.all([page.waitForRequest(url), choose.click()]);
      await button(dialog, "Cancel").click();
      await dialog.waitFor({ state: "hidden" });
    } finally {
      hold.resolve();
    }
    await page.route(url, route => route.fulfill({ status: 503, headers }), { times: 1 });
    await choose.click();
    await dialog.getByRole("alert").filter({ hasText: "Could not download" }).waitFor();
    // A valid ZIP for a different assembly must never enter the review.
    await serve("yeast-r64-115");
    await button(dialog, "Retry").click();
    await dialog.getByRole("alert").filter({ hasText: "does not match" }).waitFor();
    assert.equal(await field(panel, "Assembly ID").count(), 0);
    await serve();
    await button(dialog, "Retry").click();
    assert.equal(await field(panel, "Assembly ID").inputValue(), id);
    await button(dialog, "Close").click();
    await dialog.waitFor({ state: "hidden" });
    assert.equal(await choose.evaluate(element => element === document.activeElement), true);
    await button(page, "Add custom genome").click();
    await button(page, "Manage genomes").click();
    await dialog.getByText(/no custom genomes on this device/).waitFor();
    await button(dialog, "Close").click();
    await button(page, "Choose a genome").click();
  }

  await serve();
  await choose.click();
  assert.equal(await field(panel, "Assembly ID").inputValue(), id);
  await button(panel, "Open project").click();
}

async function buildFromInputs(page, { id, region, sequences, transcripts, loci }, keep = false) {
  const inputs = unzipSync(readFileSync(new URL(id + "-inputs.zip", downloads)));
  const files = [id + ".fa", id + ".gtf"].map(name => ({
    name, mimeType: "text/plain", buffer: Buffer.from(inputs[name]),
  }));
  await field(page, "Choose chromosome sizes or FASTA index").setInputFiles(files);
  await field(page, "Track label").waitFor();
  const count = n => n.toLocaleString("en-US");
  assert.equal(await page.locator(".ab-genes [role=status] p").textContent(),
    "GTF · " + count(transcripts) + " transcripts · " + count(loci) + " loci");
  await field(page, "Assembly ID").fill(id);
  const [, chrom, start, end] = /^(.+):(\d+)-(\d+)$/.exec(region);
  const chromosome = page.getByRole("combobox", { name: "Chromosome", exact: true });
  assert.equal(await chromosome.locator("option").count(), sequences);
  await chromosome.selectOption(chrom);
  await field(page, "Start").fill(start);
  await field(page, "End").fill(end);
  const copies = page.getByRole("checkbox", { name: "Keep DNA and genes after refresh", exact: true });
  assert.equal(await copies.isChecked(), false);
  if (keep) await copies.check();
  await button(page, "Save and open").click();
}

async function verifyView(page, { id, region, geneId, symbol, isoforms, dnaRegion, dna }, capture) {
  const location = page.locator(".region-button");
  assert.equal(await location.innerText(), region);
  assert.equal(await page.locator(".assembly-button").innerText(), id);

  await page.locator("[data-eg-scroll-root] svg").getByText(symbol, { exact: true }).first().waitFor();

  if (capture) {
    await page.mouse.move(1, 1);
    const tracks = await page.locator("[data-eg-scroll-root]").first().boundingBox();
    await page.screenshot({ path: join(screenshots, id + "-view.png"),
      clip: { x: 0, y: 0, width: 1264, height: Math.ceil(tracks.y + tracks.height) + 6 } });
  }
  await button(page, "Apps").click();
  await button(page, "Fetch Sequence").click();
  await field(page, "List of regions").fill(dnaRegion);
  await button(page, "Batch fetch").click();
  assert.equal(await page.locator("pre.FetchSequence-seq").innerText(), ">" + dnaRegion + "\n" + dna);
  await button(page, "Close").click();

  await location.click();
  await field(page, "Gene symbol or ID").fill(geneId);
  const hit = page.locator(".eg-genes-hits [role=option]").filter({
    has: page.getByText(symbol, { exact: true }),
  });
  await hit.click();
  const ids = page.locator(".eg-iso-list button strong");
  await ids.first().waitFor();
  assert.deepEqual((await ids.allTextContents()).sort(), [...isoforms].sort());
  if (capture) {
    if (id === "fly-4-115") await ids.filter({ hasText: "FBtr0100396" }).hover();
    await page.locator(".eg-panel").filter({ has: ids.first() }).screenshot({
      path: join(screenshots, id + "-search.png"), animations: "disabled",
    });
  }
}

// Exercise the files a colleague would actually receive. The second profile
// can only use the downloaded ZIP, even when the sender kept local copies.
async function checkHandoff(browser, example) {
  const zip = await inBrowser(browser, dist, async page => {
    await buildFromInputs(page, example, true);
    await page.locator(".region-button").waitFor();
    await page.reload();
    await verifyView(page, example);
    await page.keyboard.press("Escape");
    await button(page, "Share").click();
    await button(page, "Save project ZIP").click();
    const dna = field(page, "Include local FASTA in the ZIP");
    assert.equal(await dna.isChecked(), false);
    await dna.check();
    const pending = page.waitForEvent("download");
    await button(page, "Download project ZIP").click();
    const download = await pending;
    return { name: download.suggestedFilename(), mimeType: "application/zip",
      buffer: readFileSync(await download.path()) };
  });
  await inBrowser(browser, dist, async page => {
    await openProject(page, example, zip);
    await verifyView(page, example);
  });
  console.log("Verified", example.id, "after refresh and ZIP transfer to a fresh offline profile");
}

const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
try {
  for (const example of examples) {
    for (const open of [openProject, buildFromInputs, openExample]) {
      // Separate offline contexts prevent an earlier import from supplying missing DNA or genes.
      await inBrowser(browser, dist, async page => {
        await open(page, example);
        await verifyView(page, example, screenshots && open === openProject);
      });
      console.log("Verified", example.id, "via", open.name, "at", example.region,
        "including", example.geneId, "and", example.dnaRegion);
    }
    await checkHandoff(browser, example);
  }
} finally {
  await browser.close();
}
