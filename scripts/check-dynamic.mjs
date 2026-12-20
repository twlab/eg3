// Exercise the built-in file picker, selection, undo and animation without network requests.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { BufferSource, Input, MP4 } from "mediabunny";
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
  const errors = [], scripts = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (file.endsWith(".js")) scripts.push(path.basename(file));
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
  assert.ok(!scripts.some(file => file.startsWith("DynamicRenderers-")));
  await page.getByRole("button", { name: /Create dynamic plot/ }).click();
  const animation = label("Dynamic plot");
  await animation.waitFor();
  assert.deepEqual(await page.locator(".TrackLegend-subLabels > div").allTextContents(), ["Before", "After"]);
  const canvas = page.locator("[data-eg-scroll-root] canvas[aria-label]");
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

  // Preview and export must not advance the paused source or include its
  // offscreen buffer. Disable the header to check just the visible plot.
  await play.uncheck();
  await button("Close track settings").click();
  const sourceFrame = await canvas.getAttribute("aria-label");
  await button("Apps").click();
  assert.equal(scripts.filter(file => file.startsWith("DynamicRenderers-")).length, 1);
  assert.ok(!scripts.some(file => /DynamicRecord-|gifenc/.test(file)));
  await button("Export Movie").click();
  await button("GIF").click();
  const panel = page.locator(".eg-menu-anchor .eg-panel");
  await panel.getByText(/Before/).first().waitFor();
  await button("Next frame").click();
  await panel.getByText(/After/).first().waitFor();
  assert.equal(await canvas.getAttribute("aria-label"), sourceFrame);
  const labels = panel.getByRole("checkbox", { name: "Include labels" });
  assert.equal(await labels.isChecked(), true);
  await labels.uncheck();
  const size = await canvas.evaluate(source => {
    const viewport = source.closest("[data-eg-scroll-root]");
    const row = source.closest("[data-eg-track-row]");
    return [viewport.clientWidth - Number(row.dataset.egLegendWidth), source.height];
  });
  const [download] = await Promise.all([
    page.waitForEvent("download"),
    button("Download GIF").click(),
  ]);
  assert.match(download.suggestedFilename(), /\.gif$/i);
  const gif = readFileSync(await download.path());
  assert.equal(gif.subarray(0, 3).toString(), "GIF");
  assert.deepEqual([gif.readUInt16LE(6), gif.readUInt16LE(8)], size.map(n => n + n % 2));

  // Decode the actual download with a browser codec independent of the writer.
  // The interval spans 1/6 to 1/2 of the viewport. The +6 bar is above zero
  // in the first frame, the -3 bar below it in the second.
  const pixels = await page.evaluate(async bytes => {
    const decoder = new ImageDecoder({ type: "image/gif", data: new Uint8Array(bytes) });
    await decoder.tracks.ready;
    const result = [];
    for (let frameIndex = 0; frameIndex < decoder.tracks.selectedTrack.frameCount; frameIndex++) {
      const { image } = await decoder.decode({ frameIndex });
      const { displayWidth: w, displayHeight: h } = image;
      const ctx = new OffscreenCanvas(w, h).getContext("2d", { willReadFrequently: true });
      ctx.drawImage(image, 0, 0);
      image.close();
      const ink = (x, y) => ctx.getImageData(w * x, h * y, 1, 1).data[0] < 180;
      result.push([ink(0.3, 0.25), ink(0.3, 0.85), ink(0.8, 0.25), ink(0.8, 0.85)]);
    }
    decoder.close();
    return result;
  }, Array.from(gif));
  assert.deepEqual(pixels, [[true, false, false, false], [false, true, false, false]]);
  assert.equal(await canvas.getAttribute("aria-label"), sourceFrame);

  // Use the app's AVC probe for the actual frame dimensions. Some headless
  // browsers provide VideoEncoder without an H.264 encoder. Only the explicit
  // unsupported-format message is an acceptable alternative to a download.
  await button("MP4").click();
  await panel.getByLabel("Cycles").selectOption("2");
  await panel.getByText("4 frames", { exact: true }).waitFor();
  const alert = panel.getByRole("alert");
  const result = Promise.race([
    page.waitForEvent("download"),
    alert.waitFor().then(() => null),
  ]);
  await button("Download MP4").click();
  const movie = await result;
  if (movie) {
    assert.match(movie.suggestedFilename(), /\.mp4$/i);
    const input = new Input({ formats: [MP4], source: new BufferSource(readFileSync(await movie.path())) });
    try {
      const track = await input.getPrimaryVideoTrack();
      assert.ok(track, "Expected an MP4 video track");
      assert.equal(await track.getCodec(), "avc");
      assert.deepEqual([await track.getDisplayWidth(), await track.getDisplayHeight()], size.map(n => n + n % 2));
      assert.equal((await track.computePacketStats()).packetCount, 4);
    } finally {
      input.dispose();
    }
    console.log("MP4 export passed with four AVC frames across two cycles.");
  } else {
    assert.match(await alert.innerText(), /^This browser cannot encode MP4 at this size\. Choose GIF/);
    await button("GIF").click();
    await alert.waitFor({ state: "hidden" });
    await button("Download GIF").waitFor();
    console.log("AVC encoding unavailable. Verified the GIF fallback.");
  }
  assert.equal(await canvas.getAttribute("aria-label"), sourceFrame);
  await page.keyboard.press("Escape");
  await animation.click({ button: "right" });
  assert.equal(await play.isChecked(), false);
  assert.deepEqual(errors, []);
  console.log("Dynamic plot creation, undo, redo, playback, preview and decoded GIF frames passed.");
} finally {
  await browser.close();
}
