// Exercise the shipped WebGL viewer and docking library with a local g3d fixture.
import assert from "node:assert/strict";
import path from "node:path";
import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { deflateSync } from "node:zlib";
import { chromium } from "playwright-core";

const { encode } = createRequire(new URL("../eg-tracks/package.json", import.meta.url))("@msgpack/msgpack");
const block = deflateSync(encode({ sample: { chr17: {
  start: [7400000, 7600000, 7800000, 8000000],
  x: [10, 20, 30, 40], y: [30, 15, 20, 26], z: [12, 16, 14, 18],
} } }));
const header = Buffer.alloc(64000);
header.set(encode({
  resolutions: [200000],
  offsets: { 200000: { offset: header.length, size: block.length } },
  genome: "hg38",
}));

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch({
  ...(chrome ? { executablePath: chrome } : { channel: "chrome" }),
  args: ["--enable-unsafe-swiftshader"],
});

try {
  const page = await browser.newPage({ viewport: { width: 1320, height: 800 }, serviceWorkers: "block" });
  page.setDefaultTimeout(15000);
  const errors = [];
  const reads = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
    if (url.href === site + "test.g3d") {
      const range = route.request().headers().range;
      reads.push(range);
      return route.fulfill({ status: 206, body: range.startsWith("bytes=0-") ? header : block });
    }
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [
        { type: "ruler", name: "Ruler" },
        { type: "g3d", name: "Test cell", url: site + "test.g3d" },
      ];
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });

  const button = name => page.getByRole("button", { name, exact: true });
  const region = page.locator(".region-button");
  const genome = page.locator(".eg-linear-pane");
  const canvas = page.locator(".box1 canvas");
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  await button("Decline").click();
  await canvas.waitFor();
  await page.getByText("200 kb bins").waitFor();
  await page.locator(".eg-3d-message").waitFor({ state: "hidden" });
  const node = await canvas.elementHandle();
  const initial = await region.innerText();
  const initialWidth = (await genome.boundingBox()).width;

  await button("Float 3D").click();
  await page.locator(".flexlayout__float_window .box1 canvas").waitFor();
  assert.ok((await genome.boundingBox()).width > initialWidth);
  await page.setViewportSize({ width: 850, height: 640 });
  await page.waitForFunction(() => {
    const panel = document.querySelector(".flexlayout__float_window").getBoundingClientRect();
    const host = document.querySelector(".eg-linked-views").getBoundingClientRect();
    return panel.right <= host.right + 1 && panel.bottom <= host.bottom + 1;
  });
  await page.setViewportSize({ width: 1320, height: 800 });
  await button("Dock 3D").click();
  await button("Float 3D").waitFor();
  assert.equal((await genome.boundingBox()).width, initialWidth);
  await button("Maximize tabset").last().click();
  await genome.waitFor({ state: "hidden" });
  await button("Restore tabset").click();
  await genome.waitFor();

  // A document pointerup from a 3D control can land after React starts
  // resizing the tracks but before the new scroll scale takes effect.
  // Reproduce that boundary once, independently of machine speed.
  await page.locator("[data-eg-scroll-root]").evaluate(root => {
    const style = root.style;
    Object.defineProperty(style, "width", {
      configurable: true,
      get() { return style.getPropertyValue("width"); },
      set(value) {
        delete style.width;
        style.width = value;
        document.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse", isPrimary: true }));
        window.layoutRelease = true;
      },
    });
  });
  await page.setViewportSize({ width: 650, height: 800 });
  await page.waitForFunction(() => {
    const tracks = document.querySelector(".eg-linear-pane").getBoundingClientRect();
    return document.querySelector(".box1").getBoundingClientRect().top > tracks.bottom;
  });
  await button("Reset layout").click();
  await button("Open menu").click();
  await page.locator(".threed-mol-container .enhanced-drawer").waitFor();
  await button("Close menu").click();
  await page.waitForFunction(() => window.layoutRelease);
  assert.ok(await canvas.evaluate((current, original) => current === original, node));
  assert.equal(await region.innerText(), initial);
  assert.equal(await page.evaluate(() => window.__egScroll.commits), 0);
  assert.deepEqual(reads, ["bytes=0-63999", `bytes=64000-${63999 + block.length}`]);

  const tab = page.locator(".flexlayout__tab_button").filter({ hasText: "Test cell" });
  await tab.locator('[title*="Close"]').click();
  await page.locator(".eg-linked-views").waitFor({ state: "detached" });
  await page.locator(".TrackLegend-wrap").first().waitFor();
  assert.equal(await region.innerText(), initial);
  assert.deepEqual(errors, []);
  console.log("Linked views kept the canvas, model and locus through layout changes.");
} finally {
  await browser.close();
}
