// Exercise the built Hi-C reader, file picker and renderer entirely offline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { deflateSync } from "node:zlib";
import { chromium } from "playwright-core";

// Juicer v9, one chr17 matrix, one sparse contact, no normalization vectors.
// Write real byte offsets so both HTTP ranges and the File reader exercise hic-straw.
function hicFile(bin) {
  const file = Buffer.alloc(256);
  let pos = 0;
  const int = n => { pos = file.writeInt32LE(n, pos); };
  const long = n => { pos = file.writeBigInt64LE(BigInt(n), pos); };
  const string = s => { pos += file.write(s + "\0", pos); };
  const reserveOffset = () => {
    const at = pos;
    long(0);
    return () => file.writeBigInt64LE(BigInt(pos), at);
  };

  string("HIC"); int(9);
  const footer = reserveOffset();
  string("hg38");
  const normIndex = reserveOffset();
  long(4); int(0); // Normalization index length, attribute count
  int(2); string("All"); long(83257); string("chr17"); long(83257441);
  int(1); int(1000); int(0); // One 1 kb resolution, no fragment resolutions

  const matrix = pos;
  int(1); int(1); int(1); // chr17 × chr17, one zoom
  string("BP"); int(0);
  // Sum, occupied cells, standard deviation and 95th percentile
  for (const n of [24, 1, 0, 24]) pos = file.writeFloatLE(n, pos);
  int(1000); int(83258); int(1); // Resolution, bins per block, block columns
  int(1); int(0); // One block, numbered zero
  const block = reserveOffset();

  const sparse = Buffer.alloc(26);
  sparse.writeInt32LE(1); // One contact with 16-bit counts and offsets
  sparse.writeInt32LE(bin, 4);
  sparse.writeInt32LE(bin + 4, 8);
  sparse[15] = 1; // Sparse rows
  sparse.writeInt16LE(1, 16); // One row at offset 0
  sparse.writeInt16LE(1, 20); // One column at offset 0
  sparse.writeInt16LE(24, 24);
  const compressed = deflateSync(sparse);
  int(compressed.length);
  const matrixSize = pos - matrix;
  block();
  pos += compressed.copy(file, pos);
  footer();
  long(24); int(1); string("1_1"); long(matrix); int(matrixSize); int(0);
  int(0); // No normalized expected values
  normIndex();
  int(0);
  return file.subarray(0, pos);
}

// The 30 kb view puts contacts at 1/4 and 3/4 of the plot width. The centers
// are four 1 kb bins apart, so the diamonds sit 2 kb below the top edge.
function visibleContacts(canvas) {
  return canvas.evaluate(el => {
    // Static canvases include the offscreen buffer. The movie preview is cropped.
    const row = el.closest("[data-eg-track-row]");
    const viewport = row?.closest("[data-eg-scroll-root]").getBoundingClientRect();
    const legend = Number(row?.dataset.egLegendWidth);
    const width = row ? viewport.width - legend : el.width;
    const left = row ? viewport.left + legend - el.getBoundingClientRect().left : 0;
    const ctx = el.getContext("2d");
    return [0.25, 0.75].map(fraction => {
      const [, green, , alpha] = ctx.getImageData(left + fraction * width, width * 2 / 30, 1, 1).data;
      return alpha > 180 && green < 180; // Magenta contact on a clear or white background
    });
  });
}

const basic = process.argv.includes("--basic");
const dist = path.resolve(basic ? "eg-browser/dist-basic" : "eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const remote = site + "left.hic";
const data = hicFile(7665);
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch({
  ...(chrome ? { executablePath: chrome } : { channel: "chrome" }),
  args: ["--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 940 }, serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  const errors = [], ranges = [], readers = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    if (url.pathname === "/browser/left.hic") {
      const range = route.request().headers().range;
      const match = /^bytes=(\d+)-(\d+)$/.exec(range);
      if (!match || +match[1] >= data.length) return route.fulfill({ status: 416 });
      ranges.push(range);
      const start = Number(match[1]), end = Math.min(Number(match[2]), data.length - 1);
      return route.fulfill({
        status: 206,
        headers: { "Content-Range": `bytes ${start}-${end}/${data.length}` },
        contentType: "application/octet-stream",
        body: data.subarray(start, end + 1),
      });
    }
    if (/\/hicSource-[^/]+\.js$/.test(url.pathname)) readers.push(url.href);
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });

  const button = name => page.getByRole("button", { name, exact: true });
  const type = page.getByRole("combobox", { name: "Track type", exact: true });
  const label = name => page.locator(".TrackLegend-label").filter({ hasText: name }).first();
  const plot = name => page.locator('[data-eg-track-row]:not([aria-busy="true"])')
    .filter({ hasText: name }).locator("canvas");
  await page.goto(site + "?genome=hg38&position=chr17:7660001-7690000");
  await button("Decline").click();
  await label("Ruler").waitFor();
  await button("Tracks").click();
  await button("Remote Tracks").click();
  await type.selectOption("hic");
  await page.getByLabel("File URL", { exact: true }).fill(remote);
  await page.getByPlaceholder("My track").fill("Left");
  assert.equal(readers.length, 0, "Opening a genome or filling the form should not fetch the Hi-C reader");
  await button("Add Track").click();
  await page.getByText("Track added", { exact: true }).waitFor();
  assert.deepEqual(await visibleContacts(plot("Left")), [true, false]);
  assert.equal(readers.length, 1, "Load the reader on the first Hi-C track");
  assert.ok(ranges.length > 1, "Expected byte-range reads of the header and contact data");

  await button("Back").click();
  await button("Local Tracks").click();
  await type.selectOption("hic");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose files/ }).click();
  await (await chooser).setFiles({ name: "Right.hic", mimeType: "application/octet-stream", buffer: hicFile(7680) });
  await button("Add Track").click();
  await page.keyboard.press("Escape");
  assert.deepEqual(await visibleContacts(plot("Right.hic")), [false, true]);

  if (!basic) {
    await label("Left").click({ modifiers: ["Shift"] });
    await label("Right.hic").click({ modifiers: ["Shift"] });
    await label("Left").click({ button: "right" });
    await page.getByRole("button", { name: /Create dynamic Hi-C/ }).click();
    await label("Dynamic Hi-C").waitFor();
    // Step through both frames without racing the WebGL animation.
    await button("Apps").click();
    await button("Export Movie").click();
    const panel = page.locator(".eg-menu-anchor .eg-panel");
    const preview = panel.locator('canvas[aria-label="Movie preview"]');
    await panel.getByText("Left", { exact: true }).waitFor();
    await panel.getByRole("checkbox", { name: "Include labels" }).uncheck();
    assert.deepEqual(await visibleContacts(preview), [true, false]);
    await button("Next frame").click();
    await panel.getByText("Right.hic", { exact: true }).waitFor();
    assert.deepEqual(await visibleContacts(preview), [false, true]);
  }
  assert.equal(readers.length, 1, "Reuse the reader across Hi-C tracks");
  assert.deepEqual(errors, []);
  console.log(basic ? "Basic remote and local" : "Full remote, local and dynamic", "Hi-C rendering and lazy loading passed.");
} finally {
  await browser.close();
}
