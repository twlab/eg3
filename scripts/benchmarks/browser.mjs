import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { unzipSync } from "fflate";
import { expectedBases, geneSymbol } from "./inputs.mjs";
import { download } from "./example.mjs";

const site = "https://eg3.example.test/browser/";
const button = (root, name) => root.getByRole("button", { name, exact: true });
const field = (root, name) => root.getByLabel(name, { exact: true });
const picker = page => field(page, "Choose chromosome sizes or FASTA index");
const save = page => button(page, "Save and open");

export async function inBrowser(browser, dist, task) {
  const context = await browser.newContext({
    viewport: { width: 1280, height: 860 }, locale: "en-US", serviceWorkers: "block",
  });
  const errors = [];
  try {
    // Only serve local build artifacts. No web server, accounts or remote data.
    await context.route("**/*", route => {
      const request = route.request();
      const url = new URL(request.url());
      // The picker references species logos before any file selection.
      // Block these too, but only unexpected requests invalidate the trial.
      if (request.resourceType() === "image" && url.href.startsWith("https://vizhub.wustl.edu/public/")) return route.abort();
      if (request.method() !== "GET" || !url.href.startsWith(site)) {
        errors.push("Blocked request outside the local build: " + request.resourceType() + " " + url.pathname);
        return route.abort();
      }
      if (url.href === site + "config.json") return route.fulfill({ json: {} });
      const file = path.resolve(dist, url.pathname.slice(new URL(site).pathname.length) || "index.html");
      if (!file.startsWith(dist + path.sep)) return route.abort();
      return route.fulfill({ path: file });
    });
    const page = await context.newPage();
    page.setDefaultTimeout(30_000);
    page.on("pageerror", error => errors.push(error.message));
    await page.goto(site);
    await button(page, "Add custom genome").click();
    await picker(page).waitFor({ state: "attached" });
    const result = await task(page);
    assert.deepEqual(errors, []);
    return result;
  } finally {
    await context.close();
  }
}

// Time inside Chrome. Start on the DOM event, before React handles it. Stop
// when the requested state reaches the DOM, independent of Playwright polling.
async function measure(control, event, action, selector, count = 1) {
  const page = control.page();
  await control.evaluate((target, { event, selector, count }) => {
    if (document.querySelectorAll(selector).length >= count) throw Error("Stale result for " + selector);
    window.egElapsed = undefined;
    target.addEventListener(event, () => {
      const start = performance.now();
      const observer = new MutationObserver(() => {
        if (document.querySelectorAll(selector).length < count) return;
        window.egElapsed = performance.now() - start;
        observer.disconnect();
      });
      observer.observe(document.body, { subtree: true, childList: true, attributes: true, characterData: true });
    }, { once: true, capture: true });
  }, { event, selector, count });
  await action(control);
  await page.waitForFunction(() => window.egElapsed !== undefined ||
    !!document.querySelector(".ab-error, .eg-genes-error"), undefined, { timeout: 180_000 });
  const ms = await page.evaluate(() => window.egElapsed);
  if (!Number.isFinite(ms)) throw Error("Missing " + selector + " " + await page.locator("body").innerText());
  return Number(ms.toFixed(3));
}

async function search(page, symbol, locus, ids) {
  await page.locator(".region-button").click();
  const search = field(page, "Gene symbol or ID");
  const suggest = await measure(search, "input", box => box.fill(symbol), ".eg-genes-hits [role=option] strong");
  const option = page.locator(".eg-genes-hits [role=option]");
  assert.equal(await option.locator("strong").textContent(), symbol);
  assert.equal(await option.locator(".eg-genes-hit-meta").textContent(), locus + " (+)");
  const isoforms = await measure(option, "click", el => el.click(), ".eg-iso-list button strong", 2);
  assert.deepEqual((await page.locator(".eg-iso-list button strong").allTextContents()).sort(), ids);
  return { suggest, isoforms };
}

async function sequencePanel(page) {
  await button(page, "Apps").click();
  await button(page, "Fetch Sequence").click();
}

async function batch(page, bases) {
  await sequencePanel(page);
  // For 3 Gb the first interval crosses byte offset 2^31, including line breaks.
  const middle = bases > 2 ** 31 ? Math.floor((2 ** 31 - 9) * 80 / 81) : bases / 2;
  const starts = [middle - 59, bases - 119];
  const loci = starts.map(start => "chrDemo:" + start + "-" + (start + 119));
  await field(page, "List of regions").fill(loci.join("\n"));
  const elapsed = await measure(button(page, "Batch fetch"), "click", el => el.click(), "pre.FetchSequence-seq");
  const expected = starts.map((start, i) => ">" + loci[i] + "\n" + expectedBases(start, 120));
  assert.equal(await page.locator("pre.FetchSequence-seq").innerText(), expected.join("\n"));
  return elapsed;
}

export async function trial(page, { reference, mode, annotation }) {
  const { fasta, fai, bases } = reference;
  const scan = mode === "scan";
  const prep = await measure(picker(page), "change", el => el.setInputFiles(scan ? fasta : [fasta, fai]),
    ".eg-assembly-builder:has(.ab-summary) button.ab-primary:enabled");
  const summary = await page.locator(".ab-summary p").textContent();
  assert.ok(summary.startsWith(scan ? "FASTA indexed ·" : "FASTA index ·"), summary);
  if (scan) {
    await page.locator(".ab-downloads summary").click();
    const download = page.waitForEvent("download");
    await button(page, "Download .fai").click();
    assert.deepEqual(readFileSync(await (await download).path()), readFileSync(fai));
  }
  await field(page, "End").fill("2000");
  if (annotation) {
    const { gtf, genes, transcripts } = annotation;
    const build = await measure(field(page, "Choose gene annotation"), "change", el => el.setInputFiles(gtf),
      ".eg-assembly-builder:has(.ab-genes-row input) button.ab-primary:enabled");
    const count = n => n.toLocaleString("en-US");
    assert.equal(await page.locator(".ab-genes [role=status] p").textContent(),
      "GTF · " + count(transcripts) + " transcripts · " + count(genes) + " loci");
    await save(page).click();
    await page.locator("[data-eg-scroll-root] svg text").filter({ hasText: /^DEMO000001$/ }).first().waitFor();
    const symbol = geneSymbol(genes);
    const start = (genes - 1) * 1000 + 101;
    const times = await search(page, symbol, "chrDemo:" + start + "-" + (start + 799), [symbol + "_T1", symbol + "_T2"]);
    return { build, ...times };
  }
  const open = await measure(save(page), "click", el => el.click(),
    "[data-eg-scroll-root] svg line.svg-line-bg");
  assert.equal(await page.locator(".region-button").innerText(), "chrDemo:1-2000");
  const fetch = await batch(page, bases);
  return { prep, open, fetch };
}

// Verify all three routes using the actual public download, independent of
// the generated benchmark data. Keep the tiny teaching fixture out of timings.
export async function checkExample(browser, dist) {
  const files = unzipSync(readFileSync(download));
  const file = name => ({ name, mimeType: "application/octet-stream", buffer: Buffer.from(files[name]) });
  const bases = "gtcaGTTACAGGCTGATTCGACTGATCGTAACGTGCTAACgtcaGTTACAGGCTGATTCGACTGATCGTAACGTG";
  for (const source of ["gtf", "gff3", "project"]) {
    await inBrowser(browser, dist, async page => {
      if (source === "project") {
        await button(page, "Open project").click();
        const panel = page.getByRole("region", { name: "Open genome project" });
        await field(panel, "Choose project ZIP").setInputFiles(file("demo-genes.eg3.zip"));
        await button(panel, "Open project").click();
      } else {
        const inputs = source === "gtf" ? ["example.fa", "example.gtf"]
          : ["example.fa", "example.fa.fai", "example.gff3"];
        await picker(page).setInputFiles(inputs.map(file));
        await button(page, "Start at DEMO1").click();
        await save(page).click();
      }
      assert.equal(await page.locator(".region-button").innerText(), "ctgA:11-85");
      await sequencePanel(page);
      await button(page, "Fetch").click();
      assert.equal(await page.locator("pre.FetchSequence-seq").innerText(), ">ctgA:11-85\n" + bases);
      await button(page, "Close").click();
      await search(page, "DEMO1", "ctgA:11-85", ["DEMO_T1", "DEMO_T2"]);
    });
    console.log("Verified example DNA and isoforms via " + source);
  }
}
