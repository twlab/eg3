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
  const checkView = async strand => {
    await panel.getByText("Active view", { exact: true }).waitFor();
    await button("Back").click();
    await button("Screenshot").click();
    await page.getByAltText("Figure preview").waitFor();
    await panel.getByRole("checkbox", { name: /Include figure record/ }).check();
    const [file] = await Promise.all([page.waitForEvent("download"), button("Download SVG").click()]);
    const zip = unzipSync(readFileSync(await file.path()));
    const name = Object.keys(zip).find(entry => entry.endsWith(".figure.json"));
    assert.ok(name, "Missing figure record");
    const { view } = JSON.parse(strFromU8(zip[name]));
    assert.equal(view.regionSet, true);
    assert.deepEqual(view.intervals, [
      { chromosome: "chr17", start: 10270, end: 10420, strand },
      { chromosome: "chr1", start: 880, end: 1030, strand: "+" },
      { chromosome: "chr1", start: 880, end: 1030, strand: "+" },
    ]);
    await button("Back").click();
  };
  try {
    await page.goto(site + "?genome=hg38&noDefaultTracks=1&hub=" + encodeURIComponent(hub));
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
    await checkView("-");
    console.log("Passed region set input, strand-aware promoters, display direction and exported intervals.");
  } finally {
    await page.unroute(hub);
    await page.unroute(service);
  }
}
