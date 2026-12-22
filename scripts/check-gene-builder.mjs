import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import { unzipSync } from "fflate";

// Same offline session as the chromosome sizes example. Neither its genome
// nor its local tracks have a remote search endpoint to fall back to.
export async function checkGeneBuilder(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  const region = page.locator(".region-button");
  const builder = page.locator(".eg-gene-builder");
  const transcripts = page.locator(".eg-iso-list button strong");
  async function lookup(term) {
    await region.click();
    await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill(term);
    await page.getByRole("option", { name: /DEMO1/ }).click();
    await page.getByText("2 isoforms", { exact: true }).waitFor();
    const ids = ["DEMO_T1", "DEMO_T2"];
    assert.deepEqual(await transcripts.allTextContents(), term === "DEMO_T2" ? ids.reverse() : ids);
  }
  await button("Build Gene Track").click();
  const file = builder.locator('input[type="file"]');
  await file.setInputFiles({
    name: "outside.gtf", mimeType: "text/plain",
    buffer: Buffer.from('unrelated\ttest\texon\t1\t10\t.\t+\t.\tgene_id "A"; transcript_id "B";'),
  });
  await button("Build track").click();
  await builder.getByText(/No sequence names match/).waitFor();
  assert.ok(await button("Add to browser").isDisabled());
  assert.ok(await button("Download ZIP").isEnabled());
  await button("Change file").click();

  await button("Try an example").click();
  await button("Build track").click();
  await builder.getByText("2 transcripts", { exact: true }).waitFor();
  const pending = page.waitForEvent("download");
  await button("Download ZIP").click();
  const files = unzipSync(readFileSync(await (await pending).path()));
  const base = "Example_genes.refbed.gz";
  assert.deepEqual(Object.keys(files), [base, base + ".tbi", base + ".names.tsv.gz"]);
  assert.equal(gunzipSync(files[base + ".names.tsv.gz"]).toString(),
    "DEMO1\tchr1\t10000\t85000\t+\tDEMO_G1\tDEMO_T1,DEMO_T2\n");

  await button("Add to browser").click();
  await builder.getByText(/Track added/).waitFor();
  assert.ok(await button("Added").isDisabled());
  await page.keyboard.press("Escape");
  await page.locator(".TrackLegend-label").filter({ hasText: "Example genes" }).waitFor();
  await lookup("DEMO1");
  await transcripts.last().click();
  await region.filter({ hasNotText: "chr1:1-100000" }).waitFor();
  assert.match(await region.innerText(), /^chr1:\d+-\d+$/);
  await page.keyboard.press("Escape");

  // Replace all three files in one edit, including a same-name gene index.
  const legends = page.locator(".TrackLegend-label");
  const initial = await legends.allTextContents();
  await button("Tracks").click();
  await button("Build Gene Track").click();
  await file.setInputFiles({
    name: "Example genes.gtf", mimeType: "text/plain",
    buffer: Buffer.from('chr1\tExample\texon\t10001\t85000\t.\t+\t.\tgene_id "NEW_G"; transcript_id "NEW_T"; gene_name "NEW1";\n'),
  });
  await button("Build track").click();
  const destination = builder.getByLabel("Track destination");
  assert.equal(await destination.inputValue(), "");
  await destination.selectOption({ index: 1 });
  const label = builder.getByLabel("Track label");
  assert.equal(await label.inputValue(), "Example genes");
  await label.fill("Revised genes");
  await button("Replace track").click();
  await builder.getByText(/Track replaced/).waitFor();
  await page.keyboard.press("Escape");
  const changed = legends.filter({ hasText: "Revised genes" });
  await changed.waitFor();
  assert.deepEqual(await legends.allTextContents(), initial.map(t => t === "Example genes" ? "Revised genes" : t));
  await button("Undo").click();
  await legends.filter({ hasText: "Example genes" }).waitFor();
  assert.deepEqual(await legends.allTextContents(), initial);
  await button("Redo").click();
  await changed.waitFor();
  await region.click();
  await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill("NEW1");
  await page.getByRole("option", { name: /NEW1/ }).click();
  await transcripts.filter({ hasText: "NEW_T" }).waitFor();

  // Fresh document, new File objects. A restored track cannot still offer
  // its old search cache or a competing tab.
  await page.reload();
  await button("Tracks").click();
  await button("Local Tracks").click();
  await page.getByRole("combobox", { name: "Track type", exact: true }).selectOption("refBed");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose files or drop them here/ }).click();
  await (await chooser).setFiles(Object.entries(files).reverse().map(([name, bytes]) => ({
    name, mimeType: "application/octet-stream", buffer: Buffer.from(bytes),
  })));
  await button("Add Track").click();
  await page.locator(".TrackLegend-label").filter({ hasText: base }).waitFor();
  await page.keyboard.press("Escape");
  await lookup("DEMO_T2");
  await page.getByText(/Example_genes\.refbed\.gz · chr1:10001-85000/).first().waitFor();
  console.log("Passed local gene build, mismatch guard, ZIP, isoform jump, replacement, undo, redo and offline re-import.");
  return files;
}
