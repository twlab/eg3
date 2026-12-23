// Load the documented bigBed through the file picker, including its real worker.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";
import { browserBuilds } from "./browser-builds.mjs";

const builds = browserBuilds();
const site = "https://epigenomegateway.wustl.edu/browser/";
const example = path.resolve("docs/static/downloads/rgbpeak/example.bb");
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  for (const build of builds) {
    const dist = path.resolve("eg-browser", build);
    const page = await browser.newPage({ viewport: { width: 1280, height: 720 }, serviceWorkers: "block" });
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
    await button("Decline").click();
    await button("Tracks").click();
    await button("Local Tracks").click();
    await page.getByRole("combobox", { name: "Track type", exact: true }).selectOption("rgbpeak");
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: /Choose files/ }).click();
    await (await chooser).setFiles(example);
    await button("Add Track").click();
    await page.keyboard.press("Escape");

    const peaks = page.locator(".eg-rgbpeak");
    await peaks.nth(7).waitFor();
    const bars = await peaks.locator("rect").evaluateAll(nodes =>
      nodes.map(node => [node.getAttribute("fill"), Number(node.getAttribute("height"))]));
    assert.equal(bars.length, 8);
    assert.equal(new Set(bars.map(([color]) => color)).size, 4);
    assert.equal(bars[0][0], "rgb(0,127,131)");
    assert.equal(bars[0][1] * 2, bars[3][1]);
    assert.ok(bars[0][1] > 0);
    await peaks.nth(1).click();
    const popup = page.getByRole("dialog", { name: "Peak_B details" });
    await popup.getByText("780", { exact: true }).waitFor();
    await popup.getByText("chr17:7664101-7667100", { exact: true }).waitFor();
    await popup.getByText(/Reverse strand/).waitFor();
    await page.keyboard.press("Escape");
    await popup.waitFor({ state: "hidden" });

    await page.locator(".TrackLegend-label").filter({ hasText: "example.bb" }).click({ button: "right" });
    const mode = page.locator('select:has(option[value="density"])');
    await mode.selectOption("density");
    await peaks.first().waitFor({ state: "detached" });
    // Eight disjoint peaks give an overlap count of one regardless of score.
    const trackArea = page.locator("[data-eg-scroll-root]");
    await trackArea.locator("canvas").first().waitFor();
    await trackArea.getByText(/^1(?:\.0+)?$/).first().waitFor();
    await mode.selectOption("full");
    await peaks.nth(7).waitFor();
    await page.getByLabel("Flip vertically").check();
    await page.locator("[data-track-flipped] .eg-rgbpeak").first().waitFor();
    await button("Close track settings").click();
    await button("Apps").click();
    await button("Screenshot").click();
    const download = page.waitForEvent("download");
    await button("Download SVG").click();
    const svg = readFileSync(await (await download).path(), "utf8");
    const exported = await page.evaluate(source => {
      const doc = new DOMParser().parseFromString(source, "image/svg+xml");
      const peaks = Array.from(doc.querySelectorAll(".eg-rgbpeak rect"));
      return {
        flipped: !!peaks[0]?.closest('g[transform*="scale(1 -1)"]'),
        bars: peaks.map(node => [node.getAttribute("fill"), Number(node.getAttribute("height"))]),
      };
    }, svg);
    assert.deepEqual(exported, { flipped: true, bars });
    assert.deepEqual(errors, []);
    await page.close();
    console.log(build + " passed RGB peak file import, score, strand, coordinates, flip and SVG checks.");
  }
} finally {
  await browser.close();
}
