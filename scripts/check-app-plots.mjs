// Run the plot tools and track calculations offline with a real region set and indexed bedGraph tracks.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { csvParse, tsvParse, tsvParseRows } from "d3";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";

const dist = path.resolve(process.argv.includes("--basic") ? "eg-browser/dist-basic" : "eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const starts = [7661000, 7662000, 7663000];
const tracks = { Alpha: [1, 2, 3], Beta: [3, 1, 2], Sparse: [] };
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });
const temp = mkdtempSync(path.join(tmpdir(), "eg-plots-"));

try {
  // Alpha and Beta have one record per default Gene Plot bin. Their means give Pearson r = -0.5.
  execFileSync(process.env.PYTHON || "python3", ["-c", `
import json, os, pysam, sys
starts, tracks = json.loads(sys.argv[2])
for name, means in tracks.items():
    path = os.path.join(sys.argv[1], name + ".gz")
    with pysam.BGZFile(path, "wb") as output:
        if name == "Sparse":
            # Left overhang across two bins, a gap, a half-bin zero, a whole zero region, then no data.
            a, b, _ = starts
            output.write(f"chr17\\t{a-4}\\t{a+8}\\t5\\nchr17\\t{a+12}\\t{a+14}\\t0\\nchr17\\t{b}\\t{b+200}\\t0\\n".encode())
        for start, mean in zip(starts, means):
            for i in range(50):
                x = start + i * 4
                value = mean + (0.5 if i % 2 else -0.5)
                output.write(f"chr17\\t{x}\\t{x+4}\\t{value}\\n".encode())
    pysam.tabix_index(path, preset="bed")
`, temp, JSON.stringify([starts, tracks])]);

  const context = await browser.newContext({ viewport: { width: 1360, height: 960 }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  let trackReads = 0;
  page.on("pageerror", error => { errors.push(error.message); console.error(error.message); });
  const serve = route => {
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
    if (/^(Alpha|Beta|Sparse)\.gz(\.tbi)?$/.test(name)) {
      trackReads++;
      return route.fulfill({ body: readFileSync(path.join(temp, name)) });
    }
    const file = path.resolve(dist, name);
    if (!file.startsWith(dist + path.sep)) return route.abort();
    return route.fulfill({ path: file });
  };
  await page.route("**/*", serve);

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
  assert.equal(await panel.getByLabel("Average").inputValue(), "bases");
  await select("Numerical track", "Alpha");
  await button("Plot").click();
  const svg = kind => panel.locator('.eg-region-plot[data-kind="' + kind + '"] svg.eg-plot-svg');
  const tool = name => panel.getByRole("button", { name, exact: true });
  const download = async format => {
    if (await tool("Export").getAttribute("aria-expanded") !== "true") await tool("Export").click();
    const [file] = await Promise.all([page.waitForEvent("download"), tool("Download " + format).click()]);
    assert.ok(file.suggestedFilename().endsWith("." + format.toLowerCase()));
    return readFileSync(await file.path());
  };
  const openAnalysis = async buffer => {
    const chooser = page.waitForEvent("filechooser");
    await tool("Open analysis").click();
    await (await chooser).setFiles({ name: "analysis.json", mimeType: "application/json", buffer });
  };
  const checkPng = (bytes, scale) => {
    const png = Buffer.from(bytes);
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], [900 * scale, 600 * scale]);
  };

  const boxes = svg("box").locator(".eg-plot-box");
  await boxes.first().waitFor();
  assert.equal(await boxes.count(), 50);
  const tooltip = panel.locator(".eg-plot-tooltip");
  await boxes.first().hover();
  await tooltip.filter({ hasText: /Bin 1 · n = 3/ }).waitFor();
  assert.match(await tooltip.innerText(), /Median\s+1\.5/);
  // Capture the picker's first-use chunk and fail only that asset twice.
  // Each retry must request the same file with a fresh query string.
  const scripts = site + "assets/*.js*";
  const pickerRequests = [];
  await page.route(scripts, route => {
    const url = new URL(route.request().url());
    if (pickerRequests.length && url.pathname !== pickerRequests[0].pathname) return route.fallback();
    pickerRequests.push(url);
    return pickerRequests.length <= 2 ? route.abort() : route.fallback();
  });
  const swatch = tool("Box color");
  const retry = tool("Retry color picker");
  const picker = panel.locator(".TrackContextMenu-picker .sketch-picker");
  await swatch.click();
  for (let attempt = 1; attempt <= 2; attempt++) {
    await retry.waitFor();
    assert.equal(pickerRequests.length, attempt);
    assert.equal(await swatch.getAttribute("aria-expanded"), "true");
    assert.equal(await boxes.count(), 50);
    await Promise.all([
      page.waitForRequest(request => new URL(request.url()).pathname === pickerRequests[0].pathname),
      retry.click(),
    ]);
  }
  await picker.waitFor();
  assert.ok(pickerRequests.every(url => !url.hash));
  assert.equal(new Set(pickerRequests.map(url => url.search)).size, 3);
  await swatch.click();
  await picker.waitFor({ state: "hidden" });
  await swatch.click();
  await picker.waitFor();
  assert.equal(pickerRequests.length, 3);
  assert.equal(await boxes.count(), 50);
  await page.unroute(scripts);
  await swatch.click();
  const position = await boxes.first().getAttribute("transform");
  await tool("Zoom in").click();
  assert.notEqual(await boxes.first().getAttribute("transform"), position);
  await tool("Reset axes").click();
  assert.equal(await boxes.first().getAttribute("transform"), position);

  // A bundle captures the chart, the source matrix and the actual box statistics.
  const zip = unzipSync(await download("ZIP"));
  const text = name => Buffer.from(zip[name]).toString("utf8");
  assert.match(text("README.txt"), /Method: covered-bases/);
  assert.match(text("figure.svg"), /<svg\b/);
  checkPng(zip["figure.png"], 3);
  assert.equal(text("values.tsv"), (await download("TSV")).toString());
  const values = tsvParse(text("values.tsv"));
  assert.equal(values.length, 150);
  assert.deepEqual(values.slice(0, 2).map(v => [v.track, +v.bin, +v.bin_start, +v.bin_end, +v.value]), [
    ["Alpha", 1, starts[0], starts[0] + 4, 0.5],
    ["Alpha", 2, starts[0] + 4, starts[0] + 8, 1.5],
  ]);
  const summary = tsvParse(text("summary.tsv"));
  assert.equal(summary.length, 50);
  assert.deepEqual([+summary[0].count, +summary[0].median], [3, 1.5]);
  const box = JSON.parse(text("analysis.json"));
  assert.deepEqual([box.version, box.method], [2, "covered-bases"]);
  assert.ok(values.every(row => row.method === box.method && row.covered_bp === "4"));
  assert.deepEqual([box.kind, box.genome, box.setName, box.dataPoints], ["box", "hg38", "Example", 50]);
  assert.deepEqual(box.regions.map(r => r.start), starts);
  assert.deepEqual(box.values.flat(), values.map(row => +row.value));

  await select("Plot type", "Line");
  const lines = svg("line").locator("path.eg-plot-line");
  const legend = svg("line").locator(".eg-plot-legend [role=button]");
  await legend.first().waitFor();
  assert.equal(await lines.count(), 3);
  await legend.first().click();
  assert.equal(await lines.count(), 2);
  await tool("Zoom in").click();
  const lineFile = await download("JSON");
  const line = JSON.parse(lineFile);
  assert.deepEqual(line.hidden, [0]);
  assert.ok(line.view);
  await legend.first().click();
  assert.equal(await lines.count(), 3);
  await select("Data points", "60");
  await svg("line").waitFor({ state: "detached" });
  await openAnalysis(Buffer.from(JSON.stringify({ ...line, genome: "mm10" })));
  await panel.getByRole("alert").waitFor();
  assert.equal(await svg("line").count(), 0);
  const beforeRestore = trackReads;
  await openAnalysis(lineFile);
  await legend.first().waitFor();
  assert.equal(await lines.count(), 2);
  assert.equal(await panel.getByLabel("Data points").inputValue(), "50");
  const restored = JSON.parse(await download("JSON"));
  assert.deepEqual(restored.view, line.view);
  assert.deepEqual(restored.values, box.values);
  assert.deepEqual(restored.coveredBases, box.coveredBases);
  assert.equal(trackReads, beforeRestore);

  await select("Plot type", "Heatmap");
  await svg("heatmap").locator("image").waitFor();
  const matrix = (await download("SVG")).toString();
  const encoded = matrix.match(/<image\b[^>]*href="data:image\/png;base64,([^"]+)"/);
  assert.ok(encoded, "The SVG must embed the heatmap");
  const raster = Buffer.from(encoded[1], "base64");
  assert.deepEqual([raster.readUInt32BE(16), raster.readUInt32BE(20)], [50, 3]);

  // Sort the first signal once and keep companion tracks aligned, including
  // uncovered rows. The second panel's tooltip must use its own coordinates.
  await select("Numerical track", "Alpha");
  await tool("Compare track").click();
  await select("Comparison 1", "Beta");
  await tool("Compare track").click();
  await select("Comparison 2", "Sparse");
  await tool("Plot").click();
  const heat = svg("heatmap");
  await heat.locator("image").nth(2).waitFor();
  const beforeOrdering = trackReads;
  await select("Rows", "Highest mean first");
  await heat.getByText("Highest mean first", { exact: true }).waitFor();
  const sorted = JSON.parse(await download("JSON"));
  assert.deepEqual(sorted.layout.indices, [2, 1, 0]);
  assert.equal(sorted.comparisons.length, 2);
  assert.equal(sorted.comparisons[1].values[2][0], null);
  const firstPair = await heat.locator(".eg-plot-area").nth(1).locator("rect[fill=transparent]").boundingBox();
  await page.mouse.move(firstPair.x + firstPair.width / 100, firstPair.y + firstPair.height / 6);
  await tooltip.filter({ hasText: /Sparse\s+No coverage/ }).waitFor();
  assert.match(await tooltip.innerText(), /Alpha\s+2\.5.+[\s\S]*Beta\s+1\.5/);
  await page.mouse.move(firstPair.x + 8, firstPair.y + 18);
  await page.mouse.down();
  await page.mouse.move(firstPair.x + firstPair.width / 2, firstPair.y + firstPair.height / 2, { steps: 4 });
  await page.mouse.up();
  const widths = await heat.locator("image").evaluateAll(nodes => nodes.map(n => Number(n.getAttribute("width"))));
  assert.ok(widths[0] > 1.9 * firstPair.width * 900 / (await heat.boundingBox()).width);
  assert.equal(new Set(widths).size, 1);
  await tool("Reset axes").click();
  const orderedTable = csvParse((await download("CSV")).toString());
  assert.equal(orderedTable.length, 450);
  assert.deepEqual([0, 50, 100].map(i => [orderedTable[i].display_row, orderedTable[i].region_id,
    orderedTable[i].track_id, orderedTable[i].value]), [["1", "3", "1", "2.5"], ["1", "3", "2", "1.5"], ["1", "3", "3", ""]]);
  await select("Rows", "Cluster by signal");
  await panel.getByText(/K-means uses/).waitFor();
  await panel.getByLabel("Shared scale").check();
  const composite = unzipSync(await download("ZIP"));
  const grouped = JSON.parse(Buffer.from(composite["analysis.json"]));
  assert.equal(grouped.layout.shared, true);
  assert.deepEqual(grouped.layout.groups, [3, 2, 1]);
  assert.equal(Buffer.from(composite["figure.svg"]).toString().match(/<image /g).length, 3);
  checkPng(composite["figure.png"], 3);
  await select("Rows", "Lowest mean first");
  await heat.getByText("Lowest mean first", { exact: true }).waitFor();
  await openAnalysis(Buffer.from(composite["analysis.json"]));
  await panel.getByText(/K-means uses/).waitFor();
  assert.deepEqual(JSON.parse(await download("JSON")), grouped);
  assert.equal(trackReads, beforeOrdering);
  await tool("Create region set").click();
  await panel.getByRole("combobox", { name: "Save rows" }).selectOption("1");
  await panel.getByLabel("New set name").fill("High signal");
  await tool("Save set").click();
  await panel.getByText(/Saved “High signal”/).waitFor();
  await tool("Remove comparison 2").click();
  await tool("Remove comparison 1").click();
  await select("Region set", "High signal");
  await tool("Plot").click();
  await heat.locator("image").waitFor();
  assert.deepEqual(JSON.parse(await download("JSON")).regions, [sorted.regions[2]]);
  await select("Region set", "Example");

  // The weighted heatmap and its exports must distinguish a gap from a measured zero.
  await select("Numerical track", "Sparse");
  await tool("Plot").click();
  await svg("heatmap").getByText("No data", { exact: true }).waitFor();
  await panel.getByText(/1 partial · 1 without data of 3/).waitFor();
  const sparseFile = await download("JSON");
  const sparse = JSON.parse(sparseFile);
  assert.deepEqual(sparse.values[0].slice(0, 4), [5, 5, null, 0]);
  assert.deepEqual(sparse.coveredBases[0].slice(0, 4), [4, 4, 0, 2]);
  assert.ok(sparse.values[1].every(v => v === 0));
  assert.ok(sparse.values[2].every(v => v === null));
  const cells = csvParse((await download("CSV")).toString());
  assert.deepEqual(cells.slice(0, 4).map(c => [c.value, c.covered_bp]), [
    ["5", "4"], ["5", "4"], ["", "0"], ["0", "2"],
  ]);
  await select("Average", "Record ends (legacy)");
  await svg("heatmap").waitFor({ state: "detached" });
  await tool("Plot").click();
  await svg("heatmap").locator("image").waitFor();
  const legacy = JSON.parse(await download("JSON"));
  assert.equal(legacy.version, 1);
  assert.deepEqual(legacy.values[0].slice(0, 4), [0, 15, 0, 0]);
  await openAnalysis(sparseFile);
  await svg("heatmap").getByText("No data", { exact: true }).waitFor();
  assert.equal(await panel.getByLabel("Average").inputValue(), "bases");
  assert.deepEqual(JSON.parse(await download("JSON")).coveredBases, sparse.coveredBases);

  await button("Back").click();
  await button("Scatter Plot").click();
  await openAnalysis(lineFile);
  await panel.getByRole("alert").waitFor();
  assert.equal(await panel.locator(".eg-region-plot").count(), 0);
  await select("Region set", "Example");
  assert.equal(await panel.getByLabel("Average").inputValue(), "bases");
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
  assert.match(await tooltip.innerText(), /200 bp per track/);
  await tool("Box select").click();
  const mark = await points.first().boundingBox();
  await page.mouse.move(mark.x - 2, mark.y - 2);
  await page.mouse.down();
  await page.mouse.move(mark.x + mark.width + 2, mark.y + mark.height + 2, { steps: 3 });
  await page.mouse.up();
  await panel.locator(".eg-plot-tools").getByText(/1 selected/).waitFor();
  assert.deepEqual(await points.evaluateAll(marks => marks.map(p => getComputedStyle(p).opacity === "1")),
    [true, false, false]);
  const pairs = csvParse((await download("CSV")).toString());
  assert.deepEqual(pairs.map(p => [+p.x, +p.y, p.paired, p.selected]), [
    [1, 3, "true", "true"], [2, 1, "true", "false"], [3, 2, "true", "false"],
  ]);
  assert.match((await download("SVG")).toString(), /R = -0\.5000/);
  const scatterFile = await download("JSON");
  const scatter = JSON.parse(scatterFile);
  assert.deepEqual(scatter.selected, [0]);
  assert.deepEqual(scatter.tracks.map(t => t.label), ["Alpha", "Beta"]);
  assert.deepEqual(scatter.means.map(p => [p.x, p.y]), [[1, 3], [2, 1], [3, 2]]);
  await tool("Reset axes").click();
  assert.equal(await points.nth(1).getAttribute("opacity"), "1");
  checkPng(await download("PNG"), 3);
  await panel.getByLabel("PNG scale").selectOption("2");
  checkPng(await download("PNG"), 2);

  // Opening a snapshot restores the selected point without reading the tracks.
  // An explicit Plot must run the original comparison, not the edited Y track.
  await select("Numerical track (Y-axis)", "Alpha");
  await svg("scatter").waitFor({ state: "detached" });
  const beforeScatter = trackReads;
  await openAnalysis(scatterFile);
  await panel.locator(".eg-plot-tools").getByText(/1 selected/).waitFor();
  assert.equal(trackReads, beforeScatter);
  await tool("Create region set").click();
  await panel.getByLabel("New set name").fill("Example");
  await tool("Save set").click();
  await panel.getByText(/name is in use/).waitFor();
  await panel.getByLabel("New set name").fill("Selected point");
  await tool("Save set").click();
  await panel.getByText(/Saved “Selected point”/).waitFor();
  await tool("Clear selection").click();
  assert.equal(await tool("Create region set").count(), 0);
  await tool("Plot").click();
  await points.first().waitFor();
  const rerun = JSON.parse(await download("JSON"));
  assert.deepEqual(rerun.means, scatter.means);
  assert.deepEqual(rerun.regions, scatter.regions);

  await select("Region set", "Selected point");
  await tool("Plot").click();
  await points.first().waitFor();
  assert.deepEqual(JSON.parse(await download("JSON")).regions, [scatter.regions[0]]);
  await select("Region set", "Example");

  // Independent coverage on the two axes. Only complete pairs enter the correlation.
  await select("Numerical track (X-axis)", "Sparse");
  await tool("Plot").click();
  await panel.getByText(/1 partial · 1 unpaired of 3/).waitFor();
  assert.equal(await points.count(), 2);
  assert.match(await svg("scatter").textContent(), /R = 1\.0000/);
  const sparsePairs = csvParse((await download("CSV")).toString());
  assert.deepEqual(sparsePairs.map(p => [p.x, p.y, p.x_covered_bp, p.y_covered_bp, p.paired]), [
    ["4", "3", "10", "200", "true"], ["0", "1", "200", "200", "true"], ["", "2", "0", "200", "false"],
  ]);
  await select("Average", "Records (legacy)");
  await tool("Plot").click();
  await points.first().waitFor();
  const recordFile = await download("JSON");
  const records = JSON.parse(recordFile);
  assert.equal(records.version, 1);
  assert.deepEqual(records.means.map(p => p.x), [2.5, 0, null]);
  await select("Average", "Covered bases");
  await openAnalysis(recordFile);
  await points.first().waitFor();
  assert.equal(await panel.getByLabel("Average").inputValue(), "legacy");
  await tool("Plot").click();
  await points.first().waitFor();
  assert.deepEqual(JSON.parse(await download("JSON")).means, records.means);

  await page.setViewportSize({ width: 390, height: 844 });
  await page.waitForFunction(() => {
    const preview = document.querySelector(".eg-menu-anchor .eg-app-preview");
    const svg = preview?.querySelector("svg.eg-plot-svg");
    return svg && svg.clientWidth > 0 && svg.clientWidth <= window.innerWidth &&
      preview.scrollWidth <= preview.clientWidth + 1;
  });
  assert.equal(await page.locator(".js-plotly-plot").count(), 0);
  // The guide downloads should work for a new visitor without any tracks or sets.
  const fresh = await context.newPage();
  await fresh.route("**/*", serve);
  fresh.setDefaultTimeout(12000);
  fresh.on("pageerror", error => errors.push(error.message));
  const freshButton = name => fresh.getByRole("button", { name, exact: true });
  await fresh.goto(site + "?genome=hg38&noDefaultTracks=1&position=chr17:7660000-7690000");
  await freshButton("Apps").click();
  const openExample = async (app, kind) => {
    await freshButton(app).click();
    const chooser = fresh.waitForEvent("filechooser");
    await freshButton("Open analysis").click();
    await (await chooser).setFiles("docs/static/downloads/plots/hg38-promoters-" + kind + ".json");
    await fresh.getByText(/Showing saved values/).waitFor();
    assert.equal(await fresh.getByLabel("Average").inputValue(), "legacy");
  };
  await openExample("Gene Plot", "gene");
  assert.equal(await fresh.locator(".eg-plot-box").count(), 50);
  const chooser = fresh.waitForEvent("filechooser");
  await freshButton("Open analysis").click();
  await (await chooser).setFiles("docs/static/downloads/plots/hg38-promoters-comparison.json");
  await fresh.getByText(/K-means uses/).waitFor();
  assert.equal(await fresh.locator(".eg-plot-svg image").count(), 2);
  const regions = fresh.locator(".eg-plot-regions");
  await freshButton("Create region set").click();
  await regions.getByRole("combobox", { name: "Save rows" }).selectOption("2");
  await regions.getByText(/MYC, TP53/).waitFor();
  await fresh.setViewportSize({ width: 390, height: 844 });
  await freshButton("Save set").scrollIntoViewIfNeeded();
  assert.ok(await regions.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await freshButton("Save set").click();
  await freshButton("Enter View").click();
  await fresh.locator(".eg-set-window").nth(1).waitFor();
  const titles = await fresh.locator(".eg-set-window").evaluateAll(nodes => nodes.map(n => n.title));
  assert.equal(titles.length, 2);
  assert.match(titles[0], /^MYC /);
  assert.match(titles[1], /^TP53 /);
  await fresh.setViewportSize({ width: 1360, height: 960 });
  await freshButton("Back").click();
  await openExample("Scatter Plot", "scatter");
  await fresh.getByText("R = 0.7825", { exact: true }).waitFor();
  assert.equal(await fresh.locator("circle.eg-plot-point").count(), 12);
  await fresh.close();

  // Compute from the indexed signals, then use the added local track as an input.
  await page.setViewportSize({ width: 1360, height: 960 });
  await button("Back").click();
  await button("Track Calculations").click();
  const operation = panel.getByRole("combobox", { name: "Operation", exact: true });
  const calculate = async () => {
    await tool("Calculate").click();
    const [file] = await Promise.all([page.waitForEvent("download"), tool("Download bedGraph").click()]);
    assert.match(file.suggestedFilename(), /\.bedgraph$/i);
    return tsvParseRows(readFileSync(await file.path(), "utf8"), row => {
      assert.equal(row.length, 4);
      assert.ok(row[3].trim() && Number.isFinite(+row[3]));
      return [row[0], +row[1], +row[2], +row[3]];
    });
  };

  assert.equal(await operation.inputValue(), "subtract");
  await select("Track A", "Alpha");
  await select("Track B", "Beta");
  const inputs = name => panel.getByRole("combobox", { name, exact: true });
  const beta = await inputs("Track B").inputValue();
  await tool("Swap inputs").click();
  assert.equal(await inputs("Track A").inputValue(), beta);
  await select("Track A", "Alpha");
  const beforeDuplicate = trackReads;
  await tool("Calculate").click();
  assert.match(await panel.getByRole("alert").innerText(), /different tracks/);
  assert.equal(trackReads, beforeDuplicate);
  await select("Track B", "Beta");

  // Hold the first file request open so cancellation also works on a slow host.
  let release;
  const waiting = new Promise(resolve => { release = resolve; });
  await page.route(site + "Alpha.gz.tbi", async route => {
    await waiting;
    await route.abort();
  }, { times: 1 });
  await Promise.all([page.waitForRequest(site + "Alpha.gz.tbi"), tool("Calculate").click()]);
  await tool("Cancel").click();
  release();
  assert.equal(await tool("Download bedGraph").count(), 0);
  const difference = "Alpha minus Beta";
  await panel.getByLabel("Track name").fill(difference);
  assert.deepEqual(await calculate(), starts.map((start, i) => ["chr17", start, start + 200, i ? 1 : -2]));
  assert.equal(await panel.locator(".eg-calc-preview tbody tr").count(), 3);
  await page.setViewportSize({ width: 390, height: 844 });
  await tool("Add track").scrollIntoViewIfNeeded();
  assert.ok(await panel.evaluate(el => el.scrollWidth <= el.clientWidth + 1));
  await tool("Add track").click();
  await page.setViewportSize({ width: 1360, height: 960 });
  await page.locator(".TrackLegend-label").filter({ hasText: difference }).waitFor();

  // A zero denominator and absent coverage must both be gaps, never infinities or invented zeros.
  const [a, b] = starts;
  await operation.selectOption("ratio");
  await select("Track A", difference);
  await select("Track B", "Sparse");
  await panel.getByLabel("Pseudocount").fill("0");
  assert.deepEqual(await calculate(), [["chr17", a, a + 8, -0.4]]);

  await operation.selectOption("log2");
  await select("Track A", "Alpha");
  await select("Track B", "Beta");
  await panel.getByLabel("Pseudocount").fill("1.5");
  assert.deepEqual((await calculate())[0], ["chr17", a, a + 4, -1]);

  await operation.selectOption("mean");
  await select("Track A", "Alpha");
  await select("Track B", "Beta");
  await tool("Add replicate").click();
  await select("Track C", "Sparse");
  const mean = await calculate();
  assert.ok(Math.abs(mean[0][3] - 8 / 3) < 1e-10);
  assert.equal(mean.reduce((n, [, start, end]) => n + end - start, 0), 210);

  await operation.selectOption("normalize");
  await select("Track A", difference);
  const normalized = await calculate();
  assert.equal(normalized.length, 3);
  assert.ok(Math.abs(normalized[0][3] + Math.SQRT2) < 1e-10);

  // A region set clips the overhang at a, preserves both measured zeros and leaves the gap intact.
  await operation.selectOption("smooth");
  await select("Scope", "Example");
  await select("Track A", "Sparse");
  await panel.getByLabel("Bin size (bp)").fill("200");
  assert.deepEqual(await calculate(), [
    ["chr17", a, a + 8, 5], ["chr17", a + 12, a + 14, 0], ["chr17", b, b + 200, 0],
  ]);
  assert.deepEqual(errors, []);
  console.log("Passed aligned heatmaps, clustering, selected region sets, plot exports and track calculations.");
} finally {
  await browser.close();
  rmSync(temp, { recursive: true, force: true });
}
