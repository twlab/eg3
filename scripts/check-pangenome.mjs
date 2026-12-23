import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";

// Exercise the actual SQLite module worker, the bundled example, local file
// picker and viewport together. Every request is handled inside the test.
export async function checkPangenome(browser, dist, site) {
  const page = await browser.newPage({ viewport: { width: 1280, height: 820 }, serviceWorkers: "block" });
  const errors = [], requests = [];
  page.setDefaultTimeout(12000);
  page.on("pageerror", e => errors.push(e.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
    const file = path.resolve(dist, url.pathname.slice(new URL(site).pathname.length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/genomes\/(hg38|t2t-chm13-v2.0)-/.test(file)) {
      const data = JSON.parse(readFileSync(file));
      data.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: data });
    }
    return route.fulfill({ path: file });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const pane = page.getByRole("region", { name: "Pangenome" });
  const labels = pane.locator(".eg-pg-name");
  const visible = text => labels.getByText(text, { exact: true }).first().waitFor();
  try {
    await page.goto(site + "?genome=hg38&position=chr7:27080000-27105000");
    await button("Decline").click();
    await button("Apps").click();
    await button("Pangenome").waitFor();
    assert.ok(!requests.some(name => /PangenomePanel|sqlite3-|\.gbz-/.test(name)));
    await button("Pangenome").click();
    await button("MICB").waitFor();
    assert.ok(!requests.some(name => /sqlite3-|\.gbz-/.test(name)));
    await button("MICB").click();
    await visible("24787096–24790294");
    await visible("24915964–24919165");
    assert.equal(await labels.count(), 3);
    assert.ok(requests.some(name => name.endsWith(".wasm")));
    const axis = await pane.locator(".eg-pg-axis").boundingBox();
    const tracks = await page.locator("[data-eg-scroll-root]").first().boundingBox();
    const width = Number(await page.locator("[data-eg-legend-width]").first().getAttribute("data-eg-legend-width"));
    assert.ok(Math.abs(axis.x - tracks.x - width) <= 1);
    assert.ok(Math.abs(axis.width + width - tracks.width) <= 1);
    await button("Zoom in 1").click();
    await visible("31502801–31504400");
    await button("Pan right").click();
    await visible("31504401–31506000");
    await button("Tube").click();
    await pane.locator(".eg-pg-tube").waitFor();
    await button("Variants").click();
    await pane.locator(".eg-pg-signal circle").first().waitFor();
    await button("KIR3DL1").click();
    await visible("888542–891741");
    await button("Collapse pangenome").click();
    await button("Expand pangenome").click();
    await visible("891070–894269");
    await pane.getByLabel("Haplotype 2").selectOption("HG00621#1");
    await visible("HG00621#1");
    await button("Change graph").click();
    const file = pane.getByLabel("Local graph database");
    await file.setInputFiles({ name: "broken.db", mimeType: "application/octet-stream", buffer: Buffer.from("bad") });
    await pane.getByRole("alert").filter({ hasText: "GBZ-base" }).waitFor();
    await file.setInputFiles({
      name: "private-test.gbz.db", mimeType: "application/octet-stream",
      buffer: readFileSync("eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db"),
    });
    await pane.getByLabel("Graph reference").selectOption("GRCh38#0");
    await button("Link to hg38").click();
    await visible("888542–891741");
    await button("Close pangenome").click();
    await pane.waitFor({ state: "detached" });
    assert.ok(!requests.some(name => name.includes("private-test")));
    assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage).includes("private-test")), false);
    await page.goto(site + "?genome=t2t-chm13-v2.0&position=chr6:31355501-31358700");
    await button("Apps").click();
    await button("Pangenome").click();
    await button("MICB").click();
    await visible("24786323–24789512");
    await visible("24915191–24918383");
    assert.deepEqual(errors, []);
    console.log("Pangenome passed assembly selection, worker, coordinates, zoom, pan, display, local files and close.");
  } finally {
    await page.close();
  }
}
