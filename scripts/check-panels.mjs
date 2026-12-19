// Exercise the compiled site at the WashU origin. Every request is intercepted.
import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright-core";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  const page = await browser.newPage({ viewport: { width: 1380, height: 824 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const errors = [];
  let analytics = 0;
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(site)) {
      const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
      if (file.startsWith(dist + path.sep)) return route.fulfill({ path: file });
    }
    if (url.hostname === "www.googletagmanager.com") analytics++;
    // No analytics, genome files or other third-party content is needed.
    return route.abort();
  });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  const button = name => page.getByRole("button", { name, exact: true });
  const panel = page.locator(".eg-menu-anchor .eg-panel");
  const main = page.locator(".eg-main");
  const focused = locator => locator.evaluate(el => document.activeElement === el);
  const tracks = button("Tracks");
  const remote = button("Remote Tracks");

  await tracks.press("Enter");
  await remote.waitFor();
  assert.equal(await focused(button("Annotation Tracks")), true);
  await remote.press("Enter");
  await button("Dock right").waitFor();
  assert.equal(await focused(button("Back")), true);
  await page.keyboard.press("Enter");
  await remote.waitFor();
  assert.equal(await focused(remote), true);
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.equal(await focused(tracks), true);

  await tracks.click();
  assert.equal(await button("Dock right").count(), 0);
  await button("Keep open").click();
  await main.click({ position: { x: 5, y: 20 } });
  assert.equal(await button("Keep open").getAttribute("aria-pressed"), "true");
  await remote.click();
  const url = page.getByLabel("File URL", { exact: true });
  const draft = "https://example.org/sample.bigWig";
  await url.fill(draft);
  const fullWidth = (await main.boundingBox()).width;
  await button("Dock right").click();
  await button("Undock").waitFor();
  const dock = await panel.boundingBox();
  const view = await main.boundingBox();
  assert.ok(view.width < fullWidth && Math.abs(view.x + view.width - dock.x) < 1);
  assert.equal(analytics, 0);
  await button("Decline").click();
  await page.locator(".consent-bar").waitFor({ state: "hidden" });
  assert.ok((await panel.boundingBox()).height > dock.height);
  await button("Undock").click();
  assert.equal(await url.inputValue(), draft);
  assert.equal((await main.boundingBox()).width, fullWidth);
  await button("Settings").click();
  assert.equal(await button("Keep open").getAttribute("aria-pressed"), "false");
  await main.click({ position: { x: 5, y: 20 } });
  await panel.waitFor({ state: "hidden" });

  await page.locator(".region-button").click();
  await button("Dock right").click();
  const region = page.getByLabel("Region search", { exact: true });
  await region.fill("chr7:55000000-55220000");
  await region.press("Enter");
  await page.locator(".region-button").filter({ hasText: "chr7" }).waitFor();
  await button("Undock").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await button("Keep open").waitFor();
  assert.equal(await button("Dock right").count(), 0);
  assert.equal((await panel.boundingBox()).width, 390);
  assert.equal((await main.boundingBox()).width, 390);
  assert.equal(analytics, 0);
  assert.deepEqual(errors, []);
  console.log("Passed panel navigation, docking, search, consent and mobile checks.");
} finally {
  await browser.close();
}
