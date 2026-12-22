import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { strFromU8, unzipSync } from "fflate";

// Run inside check-panels' offline site. A ruler is enough to capture the
// actual displayed intervals without requests for annotation track data.
export async function checkRegionSets(page, site) {
  const hub = site + "region-test.json";
  const service = "**/genes/queryName?*";
  const queries = [];
  await page.route(hub, route => route.fulfill({
    json: [{ type: "ruler", name: "Ruler", showOnHubLoad: true }],
  }));
  await page.route(service, route => {
    queries.push(new URL(route.request().url()).searchParams.get("q"));
    return route.fulfill({
      headers: { "access-control-allow-origin": "*" },
      json: [{ name: "NEG", chrom: "chr17", txStart: 10000, txEnd: 10300, strand: "-" }],
    });
  });

  const panel = page.locator(".eg-menu-anchor .eg-panel");
  const button = name => page.getByRole("button", { name, exact: true });
  const save = button("Save changes");
  const flip = panel.locator("#flip");
  const checkView = async (strand, marked = false) => {
    await panel.getByText("Active view", { exact: true }).waitFor();
    await button("Back").click();
    await button("Screenshot").click();
    await page.getByAltText("Figure preview").waitFor();
    await panel.getByRole("checkbox", { name: /Include figure record/ }).check();
    const [file] = await Promise.all([page.waitForEvent("download"), button("Download SVG").click()]);
    const zip = unzipSync(readFileSync(await file.path()));
    const name = Object.keys(zip).find(entry => entry.endsWith(".figure.json"));
    assert.ok(name, "Missing figure record");
    const svg = strFromU8(zip[Object.keys(zip).find(entry => entry.endsWith(".svg"))]);
    assert.deepEqual(svg.match(/chr\d+ [←→]/g), [
      strand === "-" ? "chr17 ←" : "chr17 →", "chr1 →", "chr1 →",
    ], "SVG must retain each window and its displayed direction");
    const { view, layout } = JSON.parse(strFromU8(zip[name]));
    assert.equal(view.regionSet, true);
    assert.equal(layout.highlights.length, marked ? 1 : 0);
    if (marked) assert.ok(layout.highlights[0].x > layout.plotWidth * 2 / 3);
    assert.deepEqual(view.intervals, [
      { chromosome: "chr17", start: 10270, end: 10420, strand },
      { chromosome: "chr1", start: 880, end: 1030, strand: "+" },
      { chromosome: "chr1", start: 880, end: 1030, strand: "+" },
    ]);
    await button("Back").click();
  };
  try {
    const position = "chr7:420001-450000";
    await page.goto(site + "?genome=hg38&position=" + position + "&noDefaultTracks=1&hub=" + encodeURIComponent(hub));
    await page.locator(".TrackLegend-label").filter({ hasText: "Ruler" }).waitFor();
    await button("Apps").click();
    await button("Region Set View").click();
    await button("Add New Set").click();
    await panel.getByRole("combobox", { name: "Gene source" }).selectOption({ label: "Reference genes" });
    const entries = panel.locator("form textarea");
    for (const bad of ["chr17:10001-invalid", "chr17\tunknown\t10300"]) {
      await entries.fill("NEG\n" + bad);
      await button("Add").click();
      await panel.getByRole("alert").waitFor();
      assert.deepEqual(queries, [], "Malformed positions must not reach Reference genes");
    }

    // The same positive-strand locus entered two ways must appear twice.
    const positive = "chr1:1001-1300";
    await entries.fill("NEG\n" + positive);
    await button("Add").click();
    await panel.getByPlaceholder("Set name").fill("Promoters");
    assert.deepEqual(queries, ["NEG"]);
    await panel.getByRole("textbox", { name: "Name", exact: true }).fill("Twin");
    await panel.getByRole("textbox", { name: "Locus", exact: true }).fill(positive);
    await button("Add").click();
    const rows = panel.locator("tbody tr");
    await rows.nth(2).waitFor();
    const column = n => rows.locator("td:nth-child(" + n + ")").allTextContents();
    assert.deepEqual(await column(2), ["chr17:10001-10300", positive, positive]);

    await panel.getByLabel("Surrounding").selectOption({ label: "Region start" });
    assert.ok(await save.isDisabled(), "Zero-width promoters must not be saved");
    await panel.getByLabel("Downstream bases").fill("30");
    const upstream = panel.getByLabel("Upstream bases");
    for (const invalid of ["", "-1", "0.5"]) {
      await upstream.fill(invalid);
      assert.ok(await save.isDisabled(), "Missing, negative or fractional flanks must not be saved");
    }
    await upstream.fill("120");

    // No flip controls direction only. It must not change which end of NEG
    // defines its transcription start or replace its biological strand.
    const checkEditor = async () => {
      assert.deepEqual(await column(3), ["-", "+", "+"]);
      assert.deepEqual(await column(4), ["chr17:10271-10420", "chr1:881-1030", "chr1:881-1030"]);
    };
    await checkEditor();
    await flip.check();
    await checkEditor();
    await save.click();
    await button("Enter View").click();
    await checkView("+");

    await button("Region Set View").click();
    await panel.getByTitle("Edit set").click();
    assert.ok(await flip.isChecked());
    await flip.uncheck();
    await checkEditor();
    await save.click();
    await panel.getByText("Active view", { exact: true }).waitFor();
    const close = async () => {
      await panel.getByRole("button", { name: "Close", exact: true }).click();
      await panel.waitFor({ state: "hidden" });
    };
    const open = async () => {
      await button("Apps").click();
      await button("Region Set View").click();
    };
    await close();

    // Drag over the last occurrence of the repeated locus. The list must
    // show genome coordinates, while Jump must keep that same occurrence.
    await button("Highlight").click();
    const area = page.locator("[data-eg-selection-area]");
    await area.waitFor();
    const frame = await area.boundingBox();
    const legend = await page.locator(".TrackLegend-wrap").first().boundingBox();
    const x = fraction => legend.x + legend.width + fraction * (frame.width - legend.width);
    // The overview starts at the plot, after the user-sized legend.
    const windows = page.locator(".eg-set-window");
    const exit = button("Exit current region set");
    await page.locator(".eg-set-info strong").filter({ hasText: "Promoters" }).waitFor();
    assert.deepEqual(await windows.locator("strong").allTextContents(), ["NEG", "chr1 1001 1300", "Twin"]);
    assert.match(await windows.first().getAttribute("title"), /chr17:10271-10420 · Reverse/);
    for (let i = 0; i < 3; i++) {
      const box = await windows.nth(i).boundingBox();
      assert.ok(Math.abs(box.x - x(i / 3)) < 1, "Misaligned region window");
      assert.ok(Math.abs(box.x + box.width - x((i + 1) / 3)) < 1);
    }
    await page.mouse.move(x(0.75), frame.y + 8);
    await page.mouse.down();
    await page.mouse.move(x(0.88), frame.y + 8, { steps: 8 });
    await page.mouse.up();
    const marks = page.getByRole("region", { name: "Highlights", exact: true });
    await button("Highlight list").click();
    const label = await marks.getByText(/^chr1:\d+-\d+$/).innerText();
    await marks.getByRole("button", { name: "Jump" }).click();
    const location = page.locator(".region-button");
    await location.filter({ hasText: label.replace("chr1:", "Twin:") }).waitFor();
    await page.keyboard.press("Escape");
    await button("Undo").click();
    await location.filter({ hasText: "NEG:" }).waitFor();
    await open();
    await checkView("-", true);

    // An active deletion and its history entry must include both the saved
    // list and the visible set. The original position survives a set switch.
    await button("Region Set View").click();
    await button("Add New Set").click();
    await entries.fill("chr2:201-400");
    await button("Add").click();
    await save.click();
    await button("Enter View").click();
    await close();
    await button("Highlight list").click();
    await marks.getByText("No highlights", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    await open();
    await button("Enter View").click();
    await panel.locator(".eg-set-row[aria-current=true]").getByTitle("Delete set").click();
    await location.filter({ hasText: position }).waitFor();
    await close();
    await button("Undo").click();
    await open();
    await panel.locator(".eg-set-row[aria-current=true]").getByText("Promoters").waitFor();
    await checkView("-", true);
    await close();
    await exit.click();
    await location.filter({ hasText: position }).waitFor();
    await exit.waitFor({ state: "hidden" });
    await button("Undo").click();
    await exit.waitFor();
    await button("Apps").click();
    await button("Region Set View").click();
    await button("Exit region set view").click();
    await location.filter({ hasText: position }).waitFor();

    // Find an off-page row, sort and remove it without changing its neighbors.
    await button("Add New Set").click();
    const bed = Array.from({ length: 123 }, (_, i) =>
      [i >= 120 ? "chr12" : "chr1", i * 200, i * 200 + 100, "Peak-" + i].join("\t"));
    await entries.fill(bed.join("\n"));
    await button("Add").click();
    const filter = panel.getByRole("searchbox", { name: "Filter by name or chromosome" });
    await filter.waitFor();
    assert.equal(await rows.count(), 50);
    await button("Next page").click();
    assert.equal((await column(1))[0], "Peak-50");
    await filter.fill("CHR12");
    const sort = panel.locator(".eg-set-table th button").first();
    await sort.click();
    await sort.click();
    assert.deepEqual(await column(1), ["Peak-122", "Peak-121", "Peak-120"]);
    await rows.first().getByRole("button", { name: "Delete" }).click();
    await filter.fill("peak-122");
    await panel.getByText("No matching regions").waitFor();
    await save.click();
    await panel.locator(".eg-set-row", { hasText: "122 regions" }).getByTitle("Edit set").click();
    await button("Next page").click();
    await button("Next page").click();
    assert.deepEqual(await column(1), Array.from({ length: 22 }, (_, i) => "Peak-" + (100 + i)));
    await close();
    console.log("Passed region set input, alignment, paging, filtering, direction, jump, undo, exit and exports.");
  } finally {
    await page.unroute(hub);
    await page.unroute(service);
  }
}
