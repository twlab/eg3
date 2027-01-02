import assert from "node:assert/strict";

// Use the bundled hg38 fixture and intercept every request in check-panels.
// Reopen each submenu through its usual entry point to exercise Back as well.
export async function checkSubmenus(page, site) {
  const names = "**/gencode.v50.annotation.refbed.gz.names.tsv.gz";
  const service = "**/genes/queryName?*";
  const queries = [];
  const headers = { "access-control-allow-origin": "*" };
  await page.route(names, route => route.fulfill({
    headers, body: "TP53\t17\t10000\t10300\t-\tGENE1.1\tTX1.2\n",
  }));
  await page.route(service, route => {
    const params = new URL(route.request().url()).searchParams;
    if (params.get("q").startsWith("DEMO")) {
      return route.fulfill({ headers, json: params.has("isExact")
        ? Array.from({ length: 31 }, (_, i) => ({
            name: params.get("q"), id: "TX" + (i + 1), chrom: "chr17", txStart: 30000 + i, txEnd: 30600, strand: "-",
          }))
        : Array.from({ length: 31 }, (_, i) => "DEMO" + (i + 1)) });
    }
    queries.push([params.get("q"), params.get("isExact")]);
    return route.fulfill({ headers, json: [
      { name: "BRCA1", chrom: "chr17", txStart: 30000, txEnd: 30600, strand: "-" },
    ] });
  });
  await page.goto(site + "?genome=hg38&position=chr7:27052000-27340000");
  const panel = page.locator(".eg-menu-anchor .eg-panel");
  const button = name => page.getByRole("button", { name, exact: true });
  const back = () => button("Back").click();
  const fits = async () => {
    await page.waitForFunction(() => {
      const body = document.querySelector(".eg-menu-anchor .eg-panel-content");
      if (!body) return false;
      return [body, ...body.querySelectorAll(".eg-panel-page")].every(el =>
        getComputedStyle(el).visibility === "hidden" || el.scrollWidth <= el.clientWidth + 1);
    });
  };

  // Enter should close the unpinned panel without reactivating its trigger.
  const trigger = page.locator(".region-button");
  await trigger.press("Enter");
  await panel.getByRole("checkbox", { name: "Highlight search" }).check();
  const coords = panel.getByLabel("Region search", { exact: true });
  await panel.getByRole("button", { name: "Go to region" }).waitFor();
  await panel.getByRole("button", { name: "Go to SNP search results" }).waitFor();
  await coords.fill("chrZZZ:1-500");
  await coords.press("Enter");
  const error = panel.getByRole("alert");
  await error.waitFor();
  assert.ok(await coords.evaluate(node => node === document.activeElement));
  assert.equal(await coords.getAttribute("aria-describedby"), await error.getAttribute("id"));
  await coords.fill("chr7:27100000-27250000");
  assert.equal(await coords.getAttribute("aria-describedby"), null);
  await coords.press("Enter");
  await trigger.filter({ hasText: "chr7:27100000-27250000" }).waitFor();
  await panel.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(node => node === document.activeElement));
  await button("Highlight list").click();
  const highlights = page.getByRole("region", { name: "Highlights", exact: true });
  await highlights.getByText("chr7:27100000-27250000", { exact: true }).waitFor();
  await page.keyboard.press("Escape");
  await highlights.waitFor({ state: "hidden" });

  // Drive a long list from the combobox. Tab should skip the suggestions
  // and reach Show more, then Enter continues at the first new result.
  await trigger.press("Enter");
  const genes = panel.getByRole("combobox", { name: /Gene symbol/ });
  await genes.waitFor();
  assert.ok(await genes.evaluate(node => node === document.activeElement));
  await page.keyboard.press("Tab");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const reference = panel.getByRole("tab", { name: "Reference genes", selected: true });
  await reference.waitFor();
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.type("DEMO");
  await panel.getByRole("option", { name: "DEMO30", exact: true }).waitFor();
  assert.match(await panel.ariaSnapshot(), /status: Showing 30 of 31 matches .*Up and Down/);
  await page.keyboard.press("ArrowDown");
  const active = panel.getByRole("option", { selected: true });
  assert.equal(await active.textContent(), "DEMO1");
  assert.equal(await genes.getAttribute("aria-activedescendant"), await active.getAttribute("id"));
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  assert.ok(await panel.getByRole("button", { name: /Show more loci/ })
    .evaluate(node => node === document.activeElement));
  await page.keyboard.press("Enter");
  assert.ok(await genes.evaluate(node => node === document.activeElement));
  assert.equal(await active.textContent(), "DEMO31");
  await page.keyboard.press("Enter");
  await panel.locator('[aria-live="polite"]').filter({ hasText: "31 isoforms for DEMO31" }).waitFor();
  await panel.getByRole("button", { name: /Show more isoforms/ }).press("Enter");
  await panel.locator(".eg-iso-list button:focus").filter({ hasText: "TX31" }).waitFor();
  await genes.focus();
  await page.keyboard.press("Escape");
  assert.ok(await genes.evaluate(node => node === document.activeElement));
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(node => node === document.activeElement));

  await button("Tracks").click();
  await button("Annotation Tracks").click();
  const filter = panel.getByLabel("Search hg38 annotations");
  await filter.fill("gencode");
  const primary = panel.getByRole("button", { name: /hg38 Primary/ });
  await primary.click();
  await filter.waitFor({ state: "hidden" });
  await primary.click();
  assert.equal(await filter.inputValue(), "gencode");
  // Adding keeps focus on the same row. Repeat activation is inert, then
  // Tab skips already selected annotations without leaving the directory.
  await filter.focus();
  await page.keyboard.press("Tab");
  const add = button("Add GENCODE v50");
  assert.ok(await add.evaluate(node => node === document.activeElement));
  const count = await page.locator(".TrackLegend-wrap").count();
  await page.keyboard.press("Enter");
  await panel.getByRole("status").filter({ hasText: "Added GENCODE v50 (hg38)." }).waitFor();
  const added = button("Added GENCODE v50");
  assert.ok(await added.evaluate(node => node === document.activeElement && node.tabIndex === -1));
  assert.equal(await added.getAttribute("aria-disabled"), "true");
  await page.keyboard.press("Space");
  await page.keyboard.press("Tab");
  await panel.locator('.track-action button:focus:not([aria-disabled="true"])').waitFor();
  await page.locator(".TrackLegend-wrap").nth(count).waitFor();
  assert.equal(await page.locator(".TrackLegend-wrap").count(), count + 1);
  await back();

  await button("Track List").click();
  const search = panel.getByLabel("Search track list");
  await search.fill("gencode v50");
  await panel.getByRole("button", { name: "Remove GENCODE v50" }).click();
  await button("Add GENCODE v50").click();
  assert.equal(await search.inputValue(), "gencode v50");
  await button("Remove GENCODE v50").waitFor();
  await back();

  await button("Remote Tracks").click();
  const type = panel.getByRole("combobox", { name: "Track type", exact: true });
  await type.selectOption("longrangecolor");
  await type.selectOption("refBed");
  const url = "https://example.org/genes.refbed.gz";
  await panel.getByLabel("File URL", { exact: true }).fill(url);
  const guide = name => panel.getByRole("link", { name, exact: true }).getAttribute("href");
  assert.equal(await guide("Build a name index"), "https://epgg.github.io/tracks/searchable-refbed#existing");
  await panel.getByText(/Leave blank to display the track without gene search/).waitFor();
  await button("Use default").click();
  await panel.getByText(/name index file must already exist/).waitFor();
  const index = panel.getByLabel(/Gene search index URL/);
  assert.equal(await index.inputValue(), url + ".names.tsv.gz");
  await button("Dock right").click();
  await button("Undock").waitFor();
  await fits();
  await button("Undock").click();
  assert.equal(await index.inputValue(), url + ".names.tsv.gz");
  await button("Add Data Hubs").click();
  assert.equal(await guide("Data hub guide"), "https://epgg.github.io/datahub#load-a-datahub");
  await back();

  await button("Local Tracks").click();
  await type.selectOption("longrangecolor");
  await panel.getByText(/matching .tbi index/).waitFor();
  await type.selectOption("bam");
  await panel.getByText(/matching .bai index/).waitFor();
  const filePicker = page.waitForEvent("filechooser");
  await panel.getByRole("button", { name: /Choose files/ }).press("Enter");
  await (await filePicker).setFiles({ name: "test.bam", mimeType: "application/octet-stream", buffer: Buffer.alloc(0) });
  await panel.getByText("test.bam", { exact: true }).waitFor();
  await button("Add Local Hub").click();
  await fits();
  await back();
  await button("Local Text Tracks").click();
  await type.selectOption("longrangecolor");
  await panel.getByText(/Use six tab-separated columns/).waitFor();
  await fits();

  await button("Apps").click();
  await button("Region Set View").click();
  await button("Add New Set").click();
  const geneSource = panel.getByRole("combobox", { name: "Gene source" });
  assert.equal(await geneSource.locator("option:checked").textContent(), "GENCODE v50");
  await panel.locator("textarea").fill("chrZZZ:1000-2000");
  await button("Add").click();
  await panel.getByRole("alert").filter({ hasText: "outside hg38" }).waitFor();
  await panel.locator("textarea").fill("chr1:1200-1500\nTP53");
  await button("Add").click();
  await panel.getByText("chr17:10001-10300", { exact: true }).first().waitFor();
  assert.deepEqual(queries, []);
  await button("Add Multiple").click();
  const form = panel.locator("form");
  const entries = form.locator("textarea");
  await entries.fill("chr3:7000-7600\nchr1:1200-1500");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await form.getByRole("alert").waitFor();
  assert.equal(await panel.locator("tbody tr").count(), 2);
  await entries.fill("TP35");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await form.getByRole("alert").filter({ hasText: "Could not find" }).waitFor();
  assert.equal(await entries.inputValue(), "TP35");
  assert.deepEqual(queries, []);
  await geneSource.selectOption({ label: "Reference genes" });
  await entries.fill("BRCA1");
  await form.getByRole("button", { name: "Add", exact: true }).click();
  await panel.locator("tbody tr").nth(2).waitFor();
  assert.deepEqual(queries, [["BRCA1", "true"]]);
  await page.unroute(names);
  await page.unroute(service);
  await button("Save changes").click();
  await button("Enter View").waitFor();
  await back();

  // A small local 2bit reference. chr17 is 4096 bases of repeating TCAG.
  const ref = Buffer.alloc(42 + 1024);
  ref.writeUInt32BE(0x1a412743, 0);
  ref.writeUInt32BE(1, 8);
  ref[16] = 5;
  ref.write("chr17", 17);
  ref.writeUInt32BE(26, 22);
  ref.writeUInt32BE(4096, 26);
  ref.fill(0x1b, 42);
  const twoBit = "**/hg38.2bit";
  await page.route(twoBit, route => {
    const range = route.request().headers().range.match(/bytes=(\d+)-(\d+)/);
    const start = +range[1], end = Math.min(+range[2], ref.length - 1);
    return route.fulfill({ status: 206, body: ref.subarray(start, end + 1), headers: {
      "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Range",
      "content-range": "bytes " + start + "-" + end + "/" + ref.length,
    } });
  });
  await button("Fetch Sequence").click();
  const batch = panel.getByLabel("List of regions");
  const fetchBatch = button("Batch fetch");
  await batch.fill("");
  await fetchBatch.click();
  await panel.getByText("Enter at least one region.").waitFor();
  await batch.fill("chr17:1-12\n\nunknown:1-2\nchr17:1-20000\nchr17:2-5");
  await fetchBatch.click();
  await panel.getByText("Skipped 2 regions").waitFor();
  const fasta = panel.locator("pre.FetchSequence-seq");
  assert.equal(await fasta.innerText(), ">chr17:1-12\nTCAGTCAGTCAG\n>chr17:2-5\nCAGT");
  await button("Reset").click();
  assert.equal(await batch.inputValue(), "");
  assert.ok(await fasta.isVisible());
  await button("Close").click();
  await page.unroute(twoBit);

  await button("Share").click();
  await button("Embed").click();
  await panel.getByLabel("Embed code").waitFor();
  await button("URL").click();
  await panel.getByLabel("Full link").waitFor();
  await page.setViewportSize({ width: 390, height: 844 });
  await fits();
  await button("Close").click();
  await page.setViewportSize({ width: 1380, height: 824 });

  // The built-in comparison uses filetype. Both forms must offer the
  // query assembly immediately, without reloading or editing the track.
  await button("Tracks").click();
  await button("Annotation Tracks").click();
  await filter.fill("mm10");
  await button("Add Query mouse mm10 to hg38 blastz").click();
  await back();
  for (const form of ["Remote Tracks", "Local Tracks"]) {
    await button(form).click();
    const assembly = panel.getByRole("combobox", { name: "Assembly", exact: true });
    await assembly.waitFor();
    assert.deepEqual(await assembly.locator("option").allTextContents(), ["hg38", "mm10"]);
    await assembly.selectOption("mm10");
    assert.equal(await assembly.inputValue(), "mm10");
    await back();
  }
  await button("Close").click();
}
