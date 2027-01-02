// Exercise a standalone basic mirror. Intercept worker requests too so a
// filtered hub track cannot silently download data before being hidden.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { unzipSync } from "fflate";
import { checkGenomeBuilder } from "./check-genome-builder.mjs";
import { checkFigures } from "./check-figures.mjs";

const dist = path.resolve("eg-browser/dist-basic");
const site = "https://mirror.example.test/browser/";
const hub = site + "test-hub.json";
const files = "https://tracks.example.test/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  await checkGenomeBuilder(browser, dist, "https://epigenomegateway.wustl.edu/browser/");
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [], requests = [];
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(files)) requests.push(url.href);
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === hub) {
      return route.fulfill({ json: [
        {
          type: "dynamic", name: "Time course", showOnHubLoad: true,
          tracks: ["Before", "After"].map(name => ({ name, type: "bigwig", url: files + name + ".bw" })),
        },
        { type: "dbedgraph", name: "Series", url: files + "series.gz", showOnHubLoad: true },
        { type: "g3d", name: "Structure", url: files + "structure.g3d", showOnHubLoad: true },
      ] });
    }
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });

  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000&hub=" + encodeURIComponent(hub));
  const { version } = JSON.parse(readFileSync("eg-browser/package.json", "utf8"));
  await page.locator(".browser-header").getByText("v" + version, { exact: true }).waitFor();
  const button = name => page.getByRole("button", { name, exact: true });
  await page.getByText(/full browser/i).first().waitFor();
  const ruler = page.locator("[data-eg-scroll-root] svg:has(line.svg-line-bg)");
  await ruler.waitFor();
  assert.match(await page.locator(".region-button").innerText(), /chr17/);
  await button("Apps").click();
  await button("Screenshot").waitFor();
  assert.equal(await button("Export Movie").count(), 0);
  assert.equal(await button("Pangenome").count(), 0);
  await page.keyboard.press("Escape");

  // A mixed hub should still leave the ordinary browser usable.
  const previous = await ruler.elementHandle();
  await button("Zoom in 1").click();
  await page.waitForFunction(node => !node.isConnected, previous);
  await ruler.waitFor();
  await page.locator(".eg-view-scale strong").filter({ hasText: /\b15(?:\.0)?\s*kb\b/i }).waitFor();
  await checkFigures(page, site);
  assert.deepEqual(requests, [], "Unavailable tracks should not fetch source data");
  assert.deepEqual(errors, []);
  console.log("Basic mirror loaded hg38, skipped dynamic and 3D files, hid Export Movie and zoomed the ruler.");

  // The reference interval stays usable on a mirror without the graph module.
  await page.goto(site + "?genome=hg38&position=chr6:31502001-31505200#pangenome=1.example");
  await page.getByText(/Use the Full browser to see it/).waitFor();
  assert.equal(new URL(page.url()).hash, "");
  assert.equal(await page.locator(".region-button").first().innerText(), "chr6:31502001-31505200");
  assert.equal(await page.getByRole("region", { name: "Pangenome" }).count(), 0);

  const snapshot = site + "comparison.json";
  await page.route(snapshot, route => route.fulfill({ json: {
    genomeId: "hg38", viewRegion: "chr6:31502001-31505200", tracks: [{ type: "ruler", name: "Ruler" }],
    pangenome: { graph: "example-1", assembly: "hg38", position: "chr6:31502001-31505200",
      mode: "tube", lanes: ["HG00621#1"], layers: [] },
  } }));
  await page.goto(site + "?sessionFile=" + encodeURIComponent(snapshot));
  await page.getByText(/This session includes a pangenome comparison/).waitFor();
  await ruler.waitFor();
  assert.equal(await page.getByRole("region", { name: "Pangenome" }).count(), 0);

  // Serve the actual standalone module to a host with the same mixed hub.
  const zip = unzipSync(readFileSync("dist/eg3-embed-basic.zip"));
  for (const name of ["embed.js", "embed.d.ts", "api.d.ts", "index.html", "gencode-v50-hg38.json",
    "README.md", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]) assert.ok(zip[name]?.length, name);
  await page.route(site + "host.html", route => route.fulfill({ contentType: "text/html", body: "<main></main>" }));
  await page.route(site + "embed.js", route => route.fulfill({
    contentType: "text/javascript", body: Buffer.from(zip["embed.js"]),
  }));
  await page.route("**/genes/features/queryRegion**", route => route.fulfill({
    headers: { "access-control-allow-origin": "*" },
    json: [{ name: "Marker", id: "TX", chrom: "chr1", strand: "+", txStart: 400, txEnd: 650,
      cdsStart: 450, cdsEnd: 620, exonStarts: "400", exonEnds: "650" }],
  }));
  await page.goto(site + "host.html");
  await page.evaluate(async dataHub => {
    const { createBrowser } = await import("./embed.js");
    window.viewer = await createBrowser(document.querySelector("main"), {
      genomeName: "tiny", dataHub,
      customGenome: { id: "tiny", chromosomes: [{ name: "chr1", length: 9000 }], defaultRegion: "chr1:11-3500" },
      tracks: [{ type: "ruler", name: "Ruler" }, { type: "geneAnnotation", name: "features" }],
    });
  }, hub);
  await page.locator("svg text.svg-text-bg").first().waitFor();
  await page.getByText(/this track needs the full browser/i).nth(2).waitFor();
  await page.getByText("Marker", { exact: true }).first().click();
  await page.getByRole("dialog", { name: "Marker details" }).getByText("chr1:401-650", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await button("Zoom in").click();
  assert.equal(await page.evaluate(() => window.viewer.getView().viewRegion), "chr1:884-2628");
  await page.evaluate(() => window.viewer.destroy());
  assert.equal(await page.locator(".wuepgg-viewer").count(), 0);
  assert.deepEqual(requests, [], "The embed fetched an unavailable track");
  assert.deepEqual(errors, []);
  console.log("Basic embed ZIP passed gene details, ruler, zoom, unsupported tracks and teardown.");
} finally {
  await browser.close();
}
