// Exercise both workers and SVG export offline, including 4DN links without contacting providers.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";
import { browserBuilds } from "./browser-builds.mjs";

const builds = browserBuilds();
const site = "https://epigenomegateway.wustl.edu/browser/";
const examples = path.resolve("docs/static/downloads/segments");
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });
const temp = mkdtempSync(path.join(tmpdir(), "eg-indexed-"));

try {
  // Same pysam dependency as the refBed checks. Four items require a second page.
  execFileSync(process.env.PYTHON || "python3", ["-c", `
import json, pysam, sys
images = [{"imageId": n, "details": {"accession": f"4DNFI{n:07}", "dataset": f"Example {n}"}} for n in range(1, 5)]
with pysam.BGZFile(sys.argv[1], "wb") as output:
    output.write(("chr17\\t7661000\\t7681000\\t" + json.dumps(images) + "\\n").encode())
pysam.tabix_index(sys.argv[1], preset="bed")
`, path.join(temp, "images.gz")]);

  for (const build of builds) {
    const dist = path.resolve("eg-browser", build);
    const page = await browser.newPage({ viewport: { width: 1280, height: 800 }, serviceWorkers: "block" });
    page.setDefaultTimeout(12000);
    const errors = [];
    page.on("pageerror", error => errors.push(error.message));
    await page.route("**/*", route => {
      const url = new URL(route.request().url());
      if (!url.href.startsWith(site)) return route.abort();
      const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
      if (!file.startsWith(dist + path.sep)) return route.abort();
      return route.fulfill({ path: file });
    });
    await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000&noDefaultTracks=1");
    const button = name => page.getByRole("button", { name, exact: true });
    const type = page.getByRole("combobox", { name: "Track type", exact: true });
    await button("Decline").click();
    await button("Tracks").click();
    await button("Remote Tracks").click();
    for (const name of ["snv", "pairwise", "snv2", "omero4dn"]) {
      await type.selectOption(name);
      await page.getByLabel("Index URL", { exact: true }).waitFor();
    }
    await button("Back").click();
    await button("Local Tracks").click();

    async function load(name, file) {
      await type.selectOption(name);
      const chooser = page.waitForEvent("filechooser");
      await page.getByRole("button", { name: /Choose files/ }).click();
      await (await chooser).setFiles([file, file + ".tbi"]);
      await button("Add Track").click();
      await page.getByText("Track added successfully").waitFor();
    }
    await load("snv", path.join(examples, "pairwise.bed.gz"));
    await load("snv2", path.join(examples, "snv2.bed.gz"));
    await load("omero4dn", path.join(temp, "images.gz"));
    await page.keyboard.press("Escape");
    const segments = page.locator(".eg-segment");
    await segments.nth(6).waitFor();
    assert.equal(await segments.first().locator("rect").getAttribute("fill"), "#e05144");
    assert.equal(await segments.nth(2).locator("rect").getAttribute("width"), "2");
    await segments.first().click();
    const card = page.locator(".eg-gene-detail");
    await card.getByText("chr17:7661201-7662550", { exact: true }).waitFor();
    await card.getByText("C", { exact: true }).waitFor();
    await page.keyboard.press("Escape");

    await segments.nth(12).waitFor();
    await segments.nth(8).click();
    await card.getByText("Manually reviewed").waitFor();
    await page.keyboard.press("Escape");
    await page.locator(".TrackLegend-label").filter({ hasText: "snv2.bed.gz" }).click({ button: "right" });
    const mode = page.locator('select:has(option[value="density"])');
    await mode.selectOption("density");
    await segments.nth(7).waitFor({ state: "detached" });
    await page.locator("[data-eg-scroll-root] canvas").first().waitFor();
    await mode.selectOption("full");
    await segments.nth(12).waitFor();
    await button("Close track settings").click();

    await page.locator(".eg-4dn-region").click();
    await button("Next").click();
    await card.getByText("4–4 of 4").waitFor();
    await card.getByRole("searchbox").fill("example 2");
    await card.getByText("1–1 of 1").waitFor();
    assert.equal(await card.getByText(/4DNFI0000002/).getAttribute("href"),
      "https://data.4dnucleome.org/files-microscopy/4DNFI0000002/");
    assert.equal(await card.getByText("View image", { exact: false }).getAttribute("href"),
      "https://omero.hms.harvard.edu/pathviewer/viewer/untiled/2/");
    await page.keyboard.press("Escape");
    await page.locator(".TrackLegend-label").filter({ hasText: "images.gz" }).click({ button: "right" });
    await mode.selectOption("density");
    await page.locator("[data-eg-scroll-root]").getByText(/^4(?:\.0+)?$/).first().waitFor();
    await mode.selectOption("full");
    await page.locator(".eg-4dn-region").waitFor();
    await button("Close track settings").click();
    await button("Apps").click();
    await button("Screenshot").click();
    const download = page.waitForEvent("download");
    await button("Download SVG").click();
    const svg = readFileSync(await (await download).path(), "utf8");
    assert.equal(svg.match(/class="eg-segment"/g)?.length, 13);
    assert.match(svg, /4 images/);
    assert.deepEqual(errors, []);
    await page.close();
    console.log(build + " passed segment and 4DN import, details, density, filtering and SVG checks.");
  }
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
