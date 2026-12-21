// Run both plot tools offline with a real region set and two indexed bedGraph tracks.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { chromium } from "playwright-core";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const starts = [7661000, 7662000, 7663000];
const tracks = { Alpha: [1, 2, 3], Beta: [3, 1, 2] };
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });
const temp = mkdtempSync(path.join(tmpdir(), "eg-plots-"));

try {
  // One record per default Gene Plot bin. Region means give Pearson r = -0.5.
  execFileSync(process.env.PYTHON || "python3", ["-c", `
import json, os, pysam, sys
starts, tracks = json.loads(sys.argv[2])
for name, means in tracks.items():
    path = os.path.join(sys.argv[1], name + ".gz")
    with pysam.BGZFile(path, "wb") as output:
        for start, mean in zip(starts, means):
            for i in range(50):
                x = start + i * 4
                value = mean + (0.5 if i % 2 else -0.5)
                output.write(f"chr17\\t{x}\\t{x+4}\\t{value}\\n".encode())
    pysam.tabix_index(path, preset="bed")
`, temp, JSON.stringify([starts, tracks])]);

  const page = await browser.newPage({ viewport: { width: 1360, height: 960 }, serviceWorkers: "block" });
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => { errors.push(error.message); console.error(error.message); });
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    const name = url.pathname.slice("/browser/".length) || "index.html";
    if (/plotly/i.test(name)) errors.push("Requested " + name);
    if (name === "signals.json") {
      const json = Object.keys(tracks).map(name => ({
        type: "bedgraph", name, url: site + name + ".gz", showOnHubLoad: true,
      }));
      return route.fulfill({ json });
    }
    if (/^(Alpha|Beta)\.gz(\.tbi)?$/.test(name)) {
      return route.fulfill({ body: readFileSync(path.join(temp, name)) });
    }
    const file = path.resolve(dist, name);
    if (!file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  });

  const panel = page.locator(".eg-menu-anchor .eg-panel");
  const button = name => page.getByRole("button", { name, exact: true });
  const select = (name, label) => panel.getByRole("combobox", { name, exact: true }).selectOption({ label });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000&noDefaultTracks=1&hub=" +
    encodeURIComponent(site + "signals.json"));
  await button("Decline").click();
  await page.locator(".TrackLegend-label").filter({ hasText: "Beta" }).waitFor();
  await button("Apps").click();
  await button("Region Set View").click();
  await button("Add New Set").click();
  await panel.locator("form textarea").fill(starts.map(x => "chr17:" + (x + 1) + "-" + (x + 200)).join("\n"));
  await button("Add").click();
  await panel.getByPlaceholder("Set name").fill("Example");
  await button("Save changes").click();
  await button("Enter View").waitFor();
  await button("Back").click();

  await button("Gene Plot").click();
  await select("Region set", "Example");
  await select("Numerical track", "Alpha");
  await button("Plot").click();
  const svg = kind => panel.locator('.eg-region-plot[data-kind="' + kind + '"] svg.eg-plot-svg');
  const tool = name => panel.getByRole("button", { name, exact: true });
  const download = async format => {
    const [file] = await Promise.all([page.waitForEvent("download"), tool("Download " + format).click()]);
    assert.ok(file.suggestedFilename().endsWith("." + format.toLowerCase()));
    return readFileSync(await file.path());
  };

  const boxes = svg("box").locator(".eg-plot-box");
  await boxes.first().waitFor();
  assert.equal(await boxes.count(), 50);
  const tooltip = panel.locator(".eg-plot-tooltip");
  await boxes.first().hover();
  await tooltip.filter({ hasText: /Bin 1 · n = 3/ }).waitFor();
  assert.match(await tooltip.innerText(), /Median\s+1\.5/);
  // The color picker is requested only on first use. Retry a transient
  // download failure without losing the plot or dismissing its panel.
  await page.route(site + "assets/*.js", route => route.abort(), { times: 1 });
  await tool("Box color").click();
  await tool("Retry color picker").click();
  await page.locator(".TrackContextMenu-picker .sketch-picker").first().waitFor();
  await tool("Box color").click();
  const position = await boxes.first().getAttribute("transform");
  await tool("Zoom in").click();
  assert.notEqual(await boxes.first().getAttribute("transform"), position);
  await tool("Reset axes").click();
  assert.equal(await boxes.first().getAttribute("transform"), position);

  await select("Plot type", "Line");
  const lines = svg("line").locator("path.eg-plot-line");
  const legend = svg("line").locator(".eg-plot-legend [role=button]");
  await legend.first().waitFor();
  assert.equal(await lines.count(), 3);
  await legend.first().click();
  assert.equal(await lines.count(), 2);
  await legend.first().click();
  assert.equal(await lines.count(), 3);

  await select("Plot type", "Heatmap");
  await svg("heatmap").locator("image").waitFor();
  const matrix = (await download("SVG")).toString();
  const encoded = matrix.match(/<image\b[^>]*href="data:image\/png;base64,([^"]+)"/);
  assert.ok(encoded, "The SVG must embed the heatmap");
  const raster = Buffer.from(encoded[1], "base64");
  assert.deepEqual([raster.readUInt32BE(16), raster.readUInt32BE(20)], [50, 3]);

  await button("Back").click();
  await button("Scatter Plot").click();
  await select("Region set", "Example");
  await select("Numerical track (X-axis)", "Alpha");
  await select("Numerical track (Y-axis)", "Beta");
  await panel.getByLabel("Marker size").fill("12");
  await button("Plot").click();
  const points = svg("scatter").locator("circle.eg-plot-point");
  await points.first().waitFor();
  assert.equal(await points.count(), 3);
  assert.equal(await points.first().getAttribute("r"), "6");
  assert.match(await svg("scatter").textContent(), /R = -0\.5000/);
  await points.first().hover();
  await tooltip.filter({ hasText: "chr17 7661001 7661200" }).waitFor();
  assert.match(await tooltip.innerText(), /X\s+1\s+Y\s+3/);
  await tool("Box select").click();
  const mark = await points.first().boundingBox();
  await page.mouse.move(mark.x - 2, mark.y - 2);
  await page.mouse.down();
  await page.mouse.move(mark.x + mark.width + 2, mark.y + mark.height + 2, { steps: 3 });
  await page.mouse.up();
  await panel.locator(".eg-plot-tools").getByText(/1 selected/).waitFor();
  assert.deepEqual(await points.evaluateAll(marks => marks.map(p => getComputedStyle(p).opacity === "1")),
    [true, false, false]);
  await tool("Reset axes").click();
  assert.equal(await points.nth(1).getAttribute("opacity"), "1");
  const png = await download("PNG");
  assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const preview = document.querySelector(".eg-menu-anchor .eg-app-preview");
    const svg = preview?.querySelector("svg.eg-plot-svg");
    return svg && svg.clientWidth > 0 && svg.clientWidth <= window.innerWidth &&
      preview.scrollWidth <= preview.clientWidth + 1;
  });
  assert.equal(await page.locator(".js-plotly-plot").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Passed Gene Plot and Scatter Plot checks for interactions, resizing and SVG/PNG exports.");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
