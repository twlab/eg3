import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";
import { strFromU8, unzipSync } from "fflate";

// Supply a synthetic microscopy tile when the ruler remounts for Retake.
// This exercises the normal capture and conversion with no image server.
async function addInlineTile(page) {
  await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 9;
    canvas.height = 5;
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#ab3456";
    ctx.fillRect(0, 0, 9, 5);
    const observer = new MutationObserver(() => {
      const plots = document.querySelectorAll(".eg-figure-measure .Track svg");
      if (!plots.length) return;
      observer.disconnect();
      for (const plot of plots) {
        const x = plot.clientWidth / 2;
        plot.insertAdjacentHTML("beforeend", `
          <image x="${x}" width="45" height="25" xlink:href="${canvas.toDataURL()}"/>
          <text x="${x}" y="14">Tile</text>`);
      }
    });
    observer.observe(document.querySelector(".eg-figure"), { childList: true, subtree: true });
  });
}

function checkMixedPdf(file) {
  // jsPDF compresses the page operators and RGB pixels in separate streams.
  const pdf = file.toString("latin1");
  assert.match(pdf, /\/Subtype\s+\/Image\s+\/Width\s+9\s+\/Height\s+5\b/);
  const streams = Array.from(pdf.matchAll(/\nstream\r?\n([\s\S]*?)\r?\nendstream/g),
    ([, data]) => inflateSync(Buffer.from(data, "latin1")));
  assert.ok(streams.some(data => data.includes(Buffer.from([0xab, 0x34, 0x56]))), "Missing tile color");
  // The page must draw the tile, then paint its text as selectable type.
  assert.ok(streams.some(data => /\/I\d+ Do\b[\s\S]*\(Tile\) Tj/.test(data.toString("latin1"))),
    "Missing image drawing or vector label");
}

// Run with the same offline site and intercepted requests as check-panels.
export async function checkFigures(page, site) {
  const hub = "https://figures.example.org/";
  const button = name => page.getByRole("button", { name, exact: true });
  const preview = page.getByAltText("Figure preview");
  // Older headless Chrome stops after ten rapid downloads. Compare each
  // archived SVG directly to the preview instead of downloading it twice.
  const previewSvg = () => preview.evaluate(async img => (await fetch(img.src)).text());
  const capture = async (format, archive = false) => {
    const pending = page.waitForEvent("download");
    await button("Download " + format).click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), "Sample-1." + (archive ? "zip" : format.toLowerCase()));
    return readFileSync(await file.path());
  };
  const bundle = async format => {
    const zip = unzipSync(await capture(format, true));
    const name = "Sample-1." + format.toLowerCase();
    assert.deepEqual(Object.keys(zip).sort(), ["Sample-1.figure.json", name].sort());
    const json = strFromU8(zip["Sample-1.figure.json"]);
    assert.doesNotMatch(json, /private|Pending|slow\.bw|First|lung/);
    const record = JSON.parse(json);
    assert.equal(record.figure.file, name);
    return { record, data: Buffer.from(zip[name]) };
  };
  const pdfRequests = [];
  page.on("request", request => {
    if (/\/(jspdf|svg2pdf)\..*\.js$/.test(request.url())) pdfRequests.push(request.url());
  });
  let release;
  const hold = new Promise(resolve => { release = resolve; });
  await page.route(hub + "data.json", route => route.fulfill({
    headers: { "access-control-allow-origin": "*" },
    json: [
      { type: "ruler", name: "First", metadata: { sample: "lung" }, showOnHubLoad: true },
      { type: "ruler", name: "Second", showOnHubLoad: true, url: hub + "second.bw",
        indexUrl: hub + "second.idx?token=private",
        metadata: { sample: { name: "bone", color: "#368991" }, assay: ["signal", "MeDIP"], hidden: "private" } },
      { type: "bigwig", name: "Pending", url: "slow.bw", showOnHubLoad: true },
    ],
  }));
  await page.route(hub + "slow.bw*", async route => {
    await hold;
    await route.abort();
  });
  try {
    const slow = page.waitForRequest(hub + "slow.bw*");
    await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000&noDefaultTracks=1&hub=" +
      encodeURIComponent(hub + "data.json"));
    await slow;
    await button("Metadata").click();
    await button('Add "sample"').click();
    await button('Add "assay"').click();
    await button("Metadata").click();
    const visible = await page.locator('[data-metadata-term="assay"]').nth(1)
      .evaluate(cell => getComputedStyle(cell).backgroundColor);
    // An outstanding request must not leave a stale selection in a ready row.
    const selected = page.locator(".Track-selected-border");
    await page.locator(".TrackLegend-label").filter({ hasText: "First" }).click({ modifiers: ["Shift"] });
    await selected.waitFor();
    await page.keyboard.press("Escape");
    await selected.waitFor({ state: "detached" });
    const bone = page.locator('[data-metadata-value="bone"]');
    await bone.hover();
    await page.getByRole("tooltip").getByText("bone", { exact: true }).waitFor();
    await bone.click();
    await selected.waitFor();
    await bone.click();
    await selected.waitFor({ state: "detached" });
    await page.locator(".eg-metadata-heading").filter({ hasText: "sample" }).click();
    await page.locator(".eg-metadata-values").getByRole("button", { name: "bone" }).click();
    await selected.waitFor();
    await button("Apps").click();
    await button("Screenshot").click();
    await preview.waitFor();
    const panel = page.locator(".eg-menu-anchor");
    await panel.getByText(/Omitted.*Pending/).first().waitFor();
    const title = panel.getByLabel("Figure title");
    await title.fill("基因 β-cell");
    await panel.getByText(/PDF font/).waitFor();
    assert.ok(await button("Download PDF").isDisabled());
    assert.ok(await button("Download SVG").isEnabled());
    await title.fill("Sample 1");
    await panel.getByRole("combobox", { name: "Background" }).selectOption("Transparent");
    await panel.getByLabel("PNG scale").selectOption("3");
    await panel.locator("summary").click();
    await button("None").click();
    await preview.waitFor({ state: "hidden" });
    await button("Use browser selection").click();
    await preview.waitFor();
    const metadata = panel.getByRole("checkbox", { name: "Metadata" });
    const key = panel.getByRole("checkbox", { name: "Color key" });
    assert.ok(await metadata.isChecked());
    assert.ok(!await key.isChecked());
    const boxes = (await capture("SVG")).toString();
    assert.match(boxes, /<title>sample: bone<\/title>/);
    assert.doesNotMatch(boxes, /metadata-key|private|lung/);
    await key.check();
    await metadata.uncheck();
    const withRecord = panel.getByRole("checkbox", { name: /Include figure record/ });
    const urls = panel.getByRole("checkbox", { name: /Include public file URLs/ });
    assert.ok(!await withRecord.isChecked());
    await withRecord.check();
    assert.ok(!await urls.isChecked());
    const initial = await bundle("SVG");
    const plain = initial.data.toString();
    assert.doesNotMatch(plain, /metadata-key|sample:|bone|MeDIP/);
    assert.equal(plain, await previewSvg());
    assert.doesNotMatch(JSON.stringify(initial.record), /https:|bone|MeDIP/);
    assert.equal(initial.record.view.browserRegion, "chr17:7660000-7690000");
    assert.equal(initial.record.view.intervalCoordinateSystem, "0-based, half-open");
    assert.deepEqual(initial.record.tracks.map(t => t.label), ["Second"]);
    assert.deepEqual(initial.record.view.intervals,
      [{ chromosome: "chr17", start: 7659999, end: 7690000, strand: "+" }]);
    await urls.check();
    await button("All").click();
    assert.ok(!await urls.isChecked());
    await button("Use browser selection").click();
    await withRecord.uncheck();
    await metadata.check();
    const svg = (await capture("SVG")).toString();
    assert.match(svg, /id="metadata-key".*>bone<\/text>.*>MeDIP<\/text>/s);
    assert.doesNotMatch(svg, /private|lung|no value/);
    const sample = await page.evaluate(({ svg, plain, visible }) => {
      const parse = data => new DOMParser().parseFromString(data, "image/svg+xml");
      const doc = parse(svg);
      const cells = [...doc.querySelectorAll("#track-1 > rect")];
      const edge = data => Number(data.querySelector("svg").getAttribute("width"));
      if (cells.length !== 2 || Number(cells[0].getAttribute("x")) < edge(parse(plain)) ||
          cells[1].getAttribute("fill") !== visible || edge(doc) !== edge(parse(plain)) + 30)
        throw Error("Metadata changed plot geometry, order or colors");
      return ["x", "y"].map(attr => Number(cells[0].getAttribute(attr)) + 5);
    }, { svg, plain, visible });
    const size = await preview.evaluate(async (img, svg) => {
      await img.decode();
      const actual = await (await fetch(img.src)).text();
      if (actual !== svg) throw Error("Preview and downloaded SVG differ");
      const doc = new DOMParser().parseFromString(svg, "image/svg+xml");
      if (doc.querySelector("parsererror, foreignObject")) throw Error("Invalid or HTML-dependent SVG");
      return [img.naturalWidth, img.naturalHeight];
    }, svg);
    assert.match(svg, />Sample 1<\/text>/);
    assert.match(svg, /hg38.*chr17:7660000-7690000/);
    assert.match(svg, />Second<\/text>/);
    assert.doesNotMatch(svg, /First|Pending|NaN|var\(--/);
    const png = await capture("PNG");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], size.map(n => n * 3));
    const pixel = await page.evaluate(async ({ data, sample }) => {
      const image = new Image();
      image.src = data;
      await image.decode();
      const ctx = document.createElement("canvas").getContext("2d");
      ctx.drawImage(image, sample[0] * 3, sample[1] * 3, 1, 1, 0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    }, { data: "data:image/png;base64," + png.toString("base64"), sample });
    assert.deepEqual(pixel, [0x36, 0x89, 0x91, 255]);
    assert.equal(pdfRequests.length, 0);
    const pdf = (await capture("PDF")).toString("latin1");
    assert.ok(pdf.startsWith("%PDF-"));
    assert.match(pdf, /\/Count 1\b/);
    assert.doesNotMatch(pdf, /\/Subtype \/Image/);
    assert.ok(pdfRequests.length > 0);
    const streams = Array.from(pdf.matchAll(/\nstream\r?\n([\s\S]*?)\r?\nendstream/g),
      ([, data]) => inflateSync(Buffer.from(data, "latin1")).toString("latin1"));
    assert.ok(streams.some(text => text.includes("(bone) Tj") && text.includes("(assay) Tj")),
      "PDF should preserve metadata labels and key as selectable text");
    await withRecord.check();
    await urls.check();
    assert.deepEqual(await panel.locator(".eg-figure-note li").allTextContents(), [hub + "second.bw"]);
    const { record, data } = await bundle("PNG");
    assert.equal(record.capturedAt, initial.record.capturedAt);
    assert.equal(record.figure.scale, 3);
    assert.deepEqual([record.figure.widthPx, record.figure.heightPx],
      [data.readUInt32BE(16), data.readUInt32BE(20)]);
    assert.equal(record.tracks[0].source.url, hub + "second.bw");
    assert.deepEqual(record.tracks[0].metadata.map(cell => cell.value), ["bone", "MeDIP"]);
    assert.equal(record.layout.colorKey, true);
    const vector = await bundle("PDF");
    assert.equal(vector.record.figure.scale, 1);
    assert.equal(vector.data.toString("ascii", 0, 5), "%PDF-");
    await addInlineTile(page);
    await button("Retake Screenshot").click();
    await preview.waitFor();
    assert.ok(!await urls.isChecked());
    await withRecord.uncheck();
    assert.equal(await title.inputValue(), "Sample 1");
    assert.equal(await panel.getByLabel("PNG scale").inputValue(), "3");
    checkMixedPdf(await capture("PDF"));
    // Editing the live columns must not change the saved snapshot until Retake.
    await button("Keep open").click();
    const bar = await panel.locator(".eg-panel-bar").boundingBox();
    await page.mouse.move(bar.x + bar.width / 2, bar.y + bar.height / 2);
    await page.mouse.down();
    await page.mouse.move(bar.width / 2 + 20, bar.y + bar.height / 2, { steps: 6 });
    await page.mouse.up();
    await button("Metadata").click();
    await button('Remove "sample"').click();
    await button("Metadata").click();
    assert.match((await capture("SVG")).toString(), /sample: bone/);
    await button("Retake Screenshot").click();
    await preview.waitFor();
    await withRecord.check();
    const updated = await bundle("SVG");
    const retaken = updated.data.toString();
    assert.match(retaken, /assay: MeDIP/);
    assert.doesNotMatch(retaken, /sample: bone|>sample<|>bone</);
    assert.equal(retaken, await previewSvg());
    assert.notEqual(updated.record.capturedAt, record.capturedAt);
    assert.doesNotMatch(JSON.stringify(updated.record), /bone|second\.bw/);
    await withRecord.uncheck();
    await button("Metadata").click();
    await button('Remove "assay"').click();
    await button("Metadata").click();
    await button("Retake Screenshot").click();
    await preview.waitFor();
    assert.equal(await metadata.count(), 0);
    assert.equal(await key.count(), 0);
    await button("Keep open").click();
    await button("100%").click();
    await withRecord.check();
    await urls.check();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForFunction(() => {
      const form = document.querySelector(".eg-figure");
      return form && form.scrollWidth <= form.clientWidth + 1 && form.clientWidth < 360;
    });
    console.log("Passed screenshot selection, metadata, retake, figure records, URLs, SVG, PNG, vector and mixed PDF, font and narrow layout checks.");
  } finally {
    release();
    await page.setViewportSize({ width: 1380, height: 824 });
  }
}
