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
    await checkRemoteGraph(page, pane);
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

// Serve a real indexed graph across origins. Padding the SQLite file with
// unused pages makes an accidental full download observable in this test.
async function checkRemoteGraph(page, pane) {
  const { execFileSync } = await import("node:child_process");
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "eg-remote-graph-"));
  let bytes;
  try {
    const target = path.join(dir, "indexed.db");
    execFileSync(process.execPath, ["scripts/index-pangenome.mjs",
      "eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db", target]);
    const db = new DatabaseSync(target);
    try {
      db.exec("CREATE TABLE padding (value BLOB); INSERT INTO padding VALUES(zeroblob(9437184)); DROP TABLE padding;");
    } finally {
      db.close();
    }
    bytes = readFileSync(target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const button = name => pane.getByRole("button", { name, exact: true });
  const address = "https://graphs.example.test/region.gbz.db";
  const ranges = [];
  let behavior = "ignore";
  await page.route(address, route => {
    const range = route.request().headers().range;
    ranges.push(range);
    const [, a, b] = range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
    const headers = {
      "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Range, ETag",
      "content-range": "bytes " + a + "-" + b + "/" + bytes.length,
      "etag": behavior === "replace" && a > 0 ? '"two"' : '"one"',
    };
    if (behavior === "ignore") return route.fulfill({ status: 200, headers, body: "not a range" });
    return route.fulfill({ status: 206, headers, body: bytes.subarray(a, b + 1) });
  });
  const connect = async value => {
    await pane.getByLabel("Public graph URL").fill(value);
    await button("Connect").click();
  };
  await button("Change graph").click();
  await button("Open URL").click();
  await connect(address + "?key=private");
  await pane.getByRole("alert").filter({ hasText: "public HTTPS" }).waitFor();
  assert.equal(ranges.length, 0);
  await connect(address);
  await pane.getByRole("alert").filter({ hasText: "ignored the byte range" }).waitFor();
  assert.deepEqual(ranges, ["bytes=0-65535"]);
  behavior = "replace";
  await connect(address);
  await pane.getByRole("alert").filter({ hasText: "graph changed" }).waitFor();
  behavior = "valid";
  ranges.length = 0;
  await connect(address);
  await pane.getByLabel("Graph reference").selectOption("GRCh38#0");
  await button("Link to hg38").click();
  await pane.getByText("888542–891741", { exact: true }).waitFor();
  const count = ranges.length;
  await button("Tube").click();
  await pane.locator(".eg-pg-tube").waitFor();
  assert.equal(ranges.length, count);
  assert.ok(count > 1 && count * 65536 < bytes.length / 2);
  assert.equal(new Set(ranges).size, count);
  const stored = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
  assert.doesNotMatch(stored, /graphs\.example\.test|key=private/);
  console.log("Remote indexed graph passed with", count, "ranges for", bytes.length, "bytes.");
}
