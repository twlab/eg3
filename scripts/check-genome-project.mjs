import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { unzipSync, zipSync } from "fflate";

const button = (root, name) => root.getByRole("button", { name, exact: true });

async function createProject(page) {
  await button(page, "Add custom genome").click();
  await button(page, "Try an example").click();
  await button(page, "Save and open").click();
  await page.locator(".assembly-button").filter({ hasText: "example" }).waitFor();
  await button(page, "Tracks").click();
  await button(page, "Build Gene Track").click();
  const builder = page.locator(".eg-gene-builder");
  async function add(label) {
    await builder.getByLabel("Track label", { exact: true }).fill(label);
    await button(builder, "Build track").click();
    await button(builder, "Add to browser").click();
    await builder.getByText(/Track added/).waitFor();
  }
  await button(builder, "Try an example").click();
  await add("Curated genes");

  // The two source files deliberately produce the same three filenames.
  // Their labels, loci and name indexes must remain independent.
  await button(builder, "Change file").click();
  await builder.locator('input[type="file"]').setInputFiles({
    name: "Example genes.gtf", mimeType: "text/plain",
    buffer: Buffer.from('chr2\tProject\texon\t12001\t18000\t.\t+\t.\tgene_id "ALT_G"; transcript_id "ALT_T"; gene_name "ALT1";\n'),
  });
  await add("Second release");
  await button(page, "Back").click();
  await button(page, "Save Genome Project").click();
  await button(page, "Clear all").click();
  assert.ok(await button(page, "Download project ZIP").isDisabled());
  await button(page, "Select all").click();
  const pending = page.waitForEvent("download");
  await button(page, "Download project ZIP").click();
  const download = await pending;
  const name = download.suggestedFilename();
  assert.equal(name, "example.eg3.zip");
  return { name, mimeType: "application/zip", buffer: readFileSync(await download.path()) };
}

async function openProject(page, zip) {
  await button(page, "Open project").click();
  const project = page.getByRole("region", { name: "Open genome project" });
  await project.getByLabel("Choose project ZIP", { exact: true }).setInputFiles(zip);
  await button(project, "Open project").click();
  await page.locator(".assembly-button").filter({ hasText: "example" }).waitFor();
  const labels = page.locator(".TrackLegend-label");
  await labels.filter({ hasText: "Second release" }).waitFor();
  assert.deepEqual(await labels.allTextContents(), ["Ruler", "Curated genes", "Second release"]);
  const region = page.locator(".region-button");
  assert.equal(await region.innerText(), "chr1:1-100000");
  await region.click();
  const tabs = page.getByRole("tablist", { name: "Gene annotations" });
  const search = page.getByRole("combobox", { name: "Gene symbol or ID" });
  const transcripts = page.locator(".eg-iso-list button strong");
  await tabs.getByRole("tab", { name: "Curated genes", exact: true }).click();
  await search.fill("DEMO1");
  await page.getByRole("option", { name: /DEMO1/ }).click();
  await page.getByText("2 isoforms", { exact: true }).waitFor();
  assert.deepEqual(await transcripts.allTextContents(), ["DEMO_T1", "DEMO_T2"]);
  await tabs.getByRole("tab", { name: "Second release", exact: true }).click();
  await search.fill("ALT_T");
  await page.getByRole("option", { name: /ALT1/ }).click();
  await transcripts.filter({ hasText: "ALT_T" }).click();
  await region.filter({ hasText: /^chr2:\d+-\d+$/ }).waitFor();
  await page.keyboard.press("Escape");
}

export async function checkGenomeProject(offlineContext, site) {
  // Nothing except the downloaded bytes can carry over to the recipient.
  async function onDevice(run) {
    const context = await offlineContext();
    try {
      const page = await context.newPage();
      page.setDefaultTimeout(12000);
      const errors = [];
      page.on("pageerror", error => errors.push(error.message));
      await page.goto(site);
      await button(page, "Decline").click();
      const result = await run(page);
      assert.deepEqual(errors, []);
      return result;
    } finally {
      await context.close();
    }
  }
  const zip = await onDevice(createProject);
  await onDevice(async page => {
    await button(page, "Add custom genome").click();
    await openProject(page, zip);
    await page.reload();
    await page.getByTitle("Back to genome selection").click();
    const tab = button(page, "Add custom genome");
    if ((await tab.getAttribute("aria-pressed")) !== "true") await tab.click();
    await openProject(page, zip);
    await page.getByTitle("Back to genome selection").click();
    if ((await tab.getAttribute("aria-pressed")) !== "true") await tab.click();
    await button(page, "My genomes").waitFor();
    assert.equal(await page.getByTitle("View genomes in this collection").innerText(), "1");
    // A second project uses the same ID for a different chromosome map.
    // Review must require a new ID, including when the display name differs.
    await button(page, "Open project").click();
    const panel = page.getByRole("region", { name: "Open genome project" });
    const input = panel.getByLabel("Choose project ZIP", { exact: true });
    await input.setInputFiles({ ...zip, buffer: zip.buffer.subarray(0, -8) });
    await panel.getByRole("alert").waitFor();
    const files = unzipSync(zip.buffer);
    const genome = JSON.parse(new TextDecoder().decode(files["genome.json"]));
    genome.name = "My strain";
    genome.chromosomes[0].length++;
    files["genome.json"] = Buffer.from(JSON.stringify(genome));
    await input.setInputFiles({ ...zip, buffer: Buffer.from(zipSync(files, { level: 0 })) });
    await panel.getByText(/different assembly/).waitFor();
    assert.ok(await button(panel, "Open project").isDisabled());
    await panel.getByLabel("Assembly ID").fill("strain.v1");
    await button(panel, "Open project").click();
    await page.locator(".TrackLegend-label").filter({ hasText: "Curated genes" }).waitFor();
    await page.locator(".region-button").click();
    await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill("DEMO1");
    await page.getByRole("option", { name: /DEMO1/ }).click();
    await page.getByText("2 isoforms", { exact: true }).waitFor();
    await page.keyboard.press("Escape");
    assert.equal(await page.getByText(/genomealign track with query genome/).count(), 0);
    await button(page, "Tracks").click();
    await button(page, "Save Genome Project").click();
    await page.getByRole("checkbox", { name: /Second release/ }).uncheck();
    const pending = page.waitForEvent("download");
    await button(page, "Download project ZIP").click();
    const copy = await pending;
    assert.equal(copy.suggestedFilename(), "strain.v1.eg3.zip");
    const contents = unzipSync(readFileSync(await copy.path()));
    assert.equal(Object.keys(contents).length, 6);
    assert.equal(JSON.parse(new TextDecoder().decode(contents["hub.config.json"]))[0].label, "Curated genes");
  });
  console.log("Passed offline genome project transfer, same-name tracks, isoforms, jump, reopen, ID conflict and selection.");
}
