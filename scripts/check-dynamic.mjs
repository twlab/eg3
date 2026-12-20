// Exercise the built-in file picker, selection, undo and animation without network requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch({
  ...(chrome ? { executablePath: chrome } : { channel: "chrome" }),
  args: ["--enable-unsafe-swiftshader"],
});
try {
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  const button = name => page.getByRole("button", { name, exact: true });
  await button("Decline").click();
  await button("Tracks").click();
  await button("Local Text Tracks").click();
  await page.getByLabel("Track type", { exact: true }).selectOption("bedGraph");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose text files/ }).click();
  await (await chooser).setFiles(["Before", "After"].map((name, i) => ({
    name, mimeType: "text/plain", buffer: Buffer.from("chr17\t7665000\t7675000\t" + (i ? -3 : 6) + "\n"),
  })));
  await button("Add Track").click();
  await page.keyboard.press("Escape");

  const label = name => page.locator(".TrackLegend-label").filter({ hasText: name }).first();
  await label("After").click({ modifiers: ["Shift"] });
  await label("Before").click({ modifiers: ["Shift"] });
  await label("Before").click({ button: "right" });
  await button("Apply matplot").waitFor();
  await page.getByRole("button", { name: /Create dynamic plot/ }).click();
  const animation = label("Dynamic plot");
  await animation.waitFor();
  assert.deepEqual(await page.locator(".TrackLegend-subLabels > div").allTextContents(), ["Before", "After"]);
  const canvas = page.locator("canvas[aria-label]");
  const frame = name => page.locator('canvas[aria-label="' + name + '"]').waitFor();
  await frame("Before");
  await frame("After");
  // Compare both signed samples at the same locus and test the right edge.
  const bubble = page.locator(".eg-track-hover");
  const hover = async (legend, x) => {
    const bounds = await legend.boundingBox();
    await page.mouse.move(x, bounds.y + 8);
    await bubble.waitFor();
  };
  await hover(label("Before"), 410);
  assert.match(await bubble.innerText(), /Before[\s\S]*6\.00[\s\S]*chr17:/);
  await hover(animation, 410);
  assert.deepEqual(await bubble.locator(".eg-signal-row strong").allTextContents(), ["6.00", "-3.00"]);
  await hover(animation, 1220);
  const bounds = await bubble.boundingBox();
  assert.ok(bounds.x + bounds.width < 1220);
  await page.mouse.move(2, 2);
  await bubble.waitFor({ state: "hidden" });
  await button("Undo").click();
  await animation.waitFor({ state: "hidden" });
  await label("Before").waitFor();
  await label("After").waitFor();
  await button("Redo").click();
  await frame("After");

  await animation.click({ button: "right" });
  const play = page.getByRole("checkbox", { name: "Play", exact: true });
  await play.uncheck();
  const paused = await canvas.getAttribute("aria-label");
  await play.check();
  await frame(paused === "Before" ? "After" : "Before");
  assert.deepEqual(errors, []);
  console.log("Dynamic plot creation, frame order, undo, redo and playback passed.");
} finally {
  await browser.close();
}
