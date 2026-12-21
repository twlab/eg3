import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { inflateSync } from "node:zlib";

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
  const capture = async format => {
    const pending = page.waitForEvent("download");
    await button("Download " + format).click();
    const file = await pending;
    assert.equal(file.suggestedFilename(), "Sample-1." + format.toLowerCase());
    return readFileSync(await file.path());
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
      { type: "ruler", name: "First", showOnHubLoad: true },
      { type: "ruler", name: "Second", showOnHubLoad: true },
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
    // An outstanding request must not leave a stale selection in a ready row.
    const selected = page.locator(".Track-selected-border");
    await page.locator(".TrackLegend-label").filter({ hasText: "First" }).click({ modifiers: ["Shift"] });
    await selected.waitFor();
    await page.keyboard.press("Escape");
    await selected.waitFor({ state: "detached" });
    await page.locator(".TrackLegend-label").filter({ hasText: "Second" }).click({ modifiers: ["Shift"] });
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
    const svg = (await capture("SVG")).toString();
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
    assert.equal(pdfRequests.length, 0);
    const pdf = (await capture("PDF")).toString("latin1");
    assert.ok(pdf.startsWith("%PDF-"));
    assert.match(pdf, /\/Count 1\b/);
    assert.doesNotMatch(pdf, /\/Subtype \/Image/);
    assert.ok(pdfRequests.length > 0);
    await addInlineTile(page);
    await button("Retake Screenshot").click();
    await preview.waitFor();
    assert.equal(await title.inputValue(), "Sample 1");
    assert.equal(await panel.getByLabel("PNG scale").inputValue(), "3");
    checkMixedPdf(await capture("PDF"));
    await button("100%").click();
    await page.setViewportSize({ width: 360, height: 780 });
    await page.waitForFunction(() => {
      const form = document.querySelector(".eg-figure");
      return form && form.scrollWidth <= form.clientWidth + 1 && form.clientWidth < 360;
    });
    console.log("Passed screenshot selection, retake, SVG, PNG, vector and mixed PDF, font and narrow layout checks.");
  } finally {
    release();
    await page.setViewportSize({ width: 1380, height: 824 });
  }
}
