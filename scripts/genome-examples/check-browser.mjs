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

async function openProject(page, { id }) {
  await button(page, "Open project").click();
  const panel = page.getByRole("region", { name: "Open genome project" });
  await field(panel, "Choose project ZIP").setInputFiles(fileURLToPath(new URL(id + ".eg3.zip", downloads)));
  await button(panel, "Open project").click();
}

async function buildFromInputs(page, { id, region, sequences, transcripts, loci }) {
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

const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
try {
  for (const example of examples) {
    for (const open of [openProject, buildFromInputs]) {
      // Separate offline contexts prevent an earlier import from supplying missing DNA or genes.
      await inBrowser(browser, dist, async page => {
        await open(page, example);
        await verifyView(page, example, screenshots && open === openProject);
      });
      console.log("Verified", example.id, "via", open.name, "at", example.region,
        "including", example.geneId, "and", example.dnaRegion);
    }
  }
} finally {
  await browser.close();
}
