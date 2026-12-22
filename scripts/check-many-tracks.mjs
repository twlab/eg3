// Offline, built-site regression. Optional --measure accepts a build directory
// and signal count, including an older build without the rendering fixes.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const measure = process.argv[2] === "--measure";
const dist = path.resolve(process.argv[3] || "eg-browser/dist");
const count = measure ? Number(process.argv[4] || 240) : 48;
assert.ok(Number.isInteger(count) && count >= 24);
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 805 }, serviceWorkers: "block" });
  page.setDefaultTimeout(20000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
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
  const root = page.locator("[data-eg-scroll-root]");
  const labels = root.locator(".TrackLegend-label");
  const signals = Array.from({ length: count }, (_, i) => ({
    name: "Signal " + i, mimeType: "text/plain",
    buffer: Buffer.from(Array.from({ length: 60 }, (_, j) =>
      ["chr17", 7660000 + j * 500, 7660500 + j * 500, 1 + (i + j) % 9].join("\t") + "\n"
    ).join("")),
  }));
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  await button("Decline").click();
  await button("Tracks").click();
  await button("Local Text Tracks").click();
  await page.getByLabel("Track type", { exact: true }).selectOption("bedGraph");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose text files/ }).click();
  await (await chooser).setFiles(signals);
  await button("Add Track").click();
  await page.keyboard.press("Escape");
  await labels.nth(count).waitFor({ state: "attached" });
  await root.locator('[data-eg-track-row][aria-busy="true"]').first().waitFor({ state: "detached" });
  assert.equal(await root.locator("canvas").count(), count);
  if (await button("Drag").getAttribute("aria-pressed") !== "true") await button("Drag").click();

  const loaders = await root.locator(".eg-track-spinner").count();
  const cdp = await page.context().newCDPSession(page);
  await cdp.send("Performance.enable");
  const taskTime = async () => (await cdp.send("Performance.getMetrics")).metrics
    .find(metric => metric.name === "TaskDuration").value * 1000;
  // Flush setup work before measuring. The test gates on DOM behavior, never timing.
  await page.waitForTimeout(350);
  const start = await taskTime();
  const pan = await root.evaluate(async el => {
    const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
    const origin = el.scrollLeft;
    let writes = 0;
    const observer = new MutationObserver(records => {
      writes += records.filter(record => record.target.matches(".Track-border-container")).length;
    });
    observer.observe(el, { attributes: true, attributeFilter: ["style"], subtree: true });
    for (let i = 0; i < 48; i++) {
      await frame();
      el.scrollLeft += i < 28 ? 6 : -6;
    }
    await frame();
    await frame();
    observer.disconnect();
    return { displacement: el.scrollLeft - origin, writes };
  });
  const work = Math.round(await taskTime() - start);
  console.log(count + " bedGraphs + ruler, 48 frames", { mainThreadMs: work, loaders, ...pan });
  assert.equal(pan.displacement, 48);
  if (!measure) {
    assert.equal(loaders, 0);
    assert.equal(pan.writes, 0);
  }

  // Compare both ends of the stack, including a row below the viewport.
  const aligned = async () => assert.ok(await root.evaluate((el, measure) => {
    const bounds = el.getBoundingClientRect();
    const rows = el.querySelectorAll("[data-eg-track-row]");
    const edges = el.querySelectorAll(".Track-border-container");
    if (rows.length !== edges.length) return false;
    return [0, rows.length - 1].every(i => {
      const edge = edges[i].getBoundingClientRect();
      const row = rows[i].getBoundingClientRect();
      const label = rows[i].querySelector(".TrackLegend-label");
      const text = document.createRange();
      text.selectNodeContents(label);
      const inset = text.getBoundingClientRect().left - bounds.left;
      return Math.abs(edge.left - bounds.left) < 1 && Math.abs(edge.right - bounds.right) < 1
        && Math.abs(edge.height - row.height) < 1 && Math.abs(label.getBoundingClientRect().left - bounds.left) < 1
        && (measure || Math.abs(inset - 2) < 0.5);
    });
  }, measure), "Row borders should align with the viewport and label text should be inset 2px");
  await aligned();
  if (!measure) {
    // Earlier builds can lose the legend offset on a forced reset.
    await page.evaluate(() => window.__egScroll.forceRecenter());
    await aligned();
    // After a pan, a resize must preserve navigation and the plotted signals.
    const width = await root.evaluate(el => el.clientWidth);
    await page.setViewportSize({ width: 1035, height: 830 });
    await page.waitForFunction(({ width, count }) => {
      const el = document.querySelector("[data-eg-scroll-root]");
      return el && el.clientWidth < width && el.querySelectorAll("canvas").length === count
        && el.querySelector(".Track-border-container").getBoundingClientRect().width === el.clientWidth;
    }, { width, count });
    await aligned();
  }
  await labels.nth(1).click({ modifiers: ["Shift"] });
  await button("Tracks").click();
  await button("Track List").click();
  if (!measure) {
    await page.evaluate(() => {
      window.trackFetches = 0;
      const post = Worker.prototype.postMessage;
      Worker.prototype.postMessage = function (message, ...args) {
        if (message.kind === "tracks") window.trackFetches++;
        return post.call(this, message, ...args);
      };
    });
  }
  await button("Move to bottom").click();
  await page.waitForFunction(() => [...document.querySelectorAll(".TrackLegend-label")].at(-1).textContent === "Signal 0");
  await button("Close").click();
  await page.locator(".eg-menu-anchor").waitFor({ state: "detached" });
  await aligned();
  assert.equal(await root.locator(".Track-selected-border").count(), 1);
  assert.ok((await labels.last().boundingBox()).y > page.viewportSize().height);

  if (!measure) {
    await button("Undo").click();
    await page.waitForFunction(() => document.querySelectorAll(".TrackLegend-label")[1].textContent === "Signal 0");
    await button("Redo").click();
    await page.waitForFunction(() => [...document.querySelectorAll(".TrackLegend-label")].at(-1).textContent === "Signal 0");
    assert.equal(await page.evaluate(() => window.trackFetches), 0, "Reordering should reuse loaded data");
  }
  await button("Apps").click();
  await button("Screenshot").click();
  const preview = page.getByAltText("Figure preview");
  await preview.waitFor();
  await page.locator(".eg-menu-anchor summary").click();
  await button("Use browser selection").click();
  const [download] = await Promise.all([page.waitForEvent("download"), button("Download SVG").click()]);
  const svg = readFileSync(await download.path(), "utf8");
  assert.match(svg, />Signal 0<\/text>/);
  assert.doesNotMatch(svg, />Signal 1<\/text>|NaN/);
  assert.deepEqual(errors, []);
  console.log("Passed pan, reorder and offscreen signal export checks.");
} finally {
  await browser.close();
}
