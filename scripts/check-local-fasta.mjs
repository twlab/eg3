import assert from "node:assert/strict";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";

const includeDna = page => page.getByRole("checkbox", { name: "Include local FASTA in the ZIP", exact: true });

// Exercise the exact files offered in the guide, with all external requests blocked.
export async function checkLocalFasta(context, site) {
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  page.setDefaultTimeout(10000);
  const button = name => page.getByRole("button", { name, exact: true });
  const field = name => page.getByLabel(name, { exact: true });
  const file = name => ({ name, mimeType: "text/plain", buffer: readFileSync("docs/static/downloads/local/" + name) });
  const fasta = file("example.fa");
  const index = file("example.fa.fai");
  const wrong = { ...fasta, buffer: Buffer.from(fasta.buffer.toString().replace(">ctgA", ">ctgX")) };
  const replacement = { ...fasta, buffer: Buffer.from(fasta.buffer.toString().replace("ACGTG", "TTTTT")) };
  const expected = "ACGTGCTAACgtcaGTTACAGGCTGATTCGACTGATCGTA";
  // Serialized file name, DNA or first .fai row (escaped once or more).
  const privateData = /example\.fa|ACGTGCTAACgtca|120\\+t24\\+t20\\+t21/;
  const results = page.locator("pre.FetchSequence-seq");
  const letters = 'svg text[dominant-baseline="middle"]';
  const expandDownloads = async () => {
    const closed = page.locator(".ab-downloads:not([open]) summary");
    if (await closed.count()) await closed.click();
  };
  const downloadIndex = async () => {
    // The same action is always visible in the Fetch Sequence panel.
    await button("Download .fai").or(page.locator(".ab-downloads summary")).first().waitFor();
    await expandDownloads();
    const pending = page.waitForEvent("download");
    await button("Download .fai").click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), index.name);
    assert.deepEqual(readFileSync(await download.path()), index.buffer);
  };
  const checkDefinition = async () => {
    await expandDownloads();
    const pending = page.waitForEvent("download");
    await button("Download JSON").click();
    const definition = readFileSync(await (await pending).path(), "utf8");
    assert.doesNotMatch(definition, privateData);
    assert.doesNotMatch(definition, /twoBitURL|refbed|example\.g(tf|ff3)|Assembly genes|DEMO1|DEMO_T/i);
    assert.deepEqual(JSON.parse(definition).chromosomes, [{ name: "ctgA", length: 120 }, { name: "ctgB", length: 80 }]);
  };
  const showPanel = async () => {
    await button("Apps").click();
    await button("Fetch Sequence").click();
  };
  const fetchCurrent = async (region = "ctgA:1-40", bases = expected) => {
    await button("Fetch").click();
    await results.first().waitFor();
    assert.equal(await results.first().innerText(), ">" + region + "\n" + bases);
  };
  const waitForBases = async bases => page.waitForFunction(({ letters, bases }) => {
    const sequence = Array.from(document.querySelectorAll(letters), el => el.textContent).join("");
    return bases ? sequence.includes(bases) : sequence === "";
  }, { letters, bases });

  async function showSaveProject() {
    await button("Tracks").click();
    await button("Save Genome Project").click();
    assert.ok(await includeDna(page).isEnabled());
    assert.ok(!await includeDna(page).isChecked());
  }

  async function downloadProject(referenceFiles = []) {
    if (referenceFiles.length) await includeDna(page).check();
    const pending = page.waitForEvent("download");
    await button("Download project ZIP").click();
    const download = await pending;
    const buffer = readFileSync(await download.path());
    const parts = unzipSync(buffer);
    const text = name => new TextDecoder().decode(parts[name]);
    const info = JSON.parse(text("project.json"));
    const reference = referenceFiles.length === 3 ? "reference.fa.gz" : "reference.fa";
    assert.equal(info.version, referenceFiles.length ? 2 : 1);
    assert.equal(info.reference, referenceFiles.length ? reference : undefined);
    assert.equal(Object.keys(parts).length, 6 + referenceFiles.length);
    assert.doesNotMatch(buffer.toString(), /example(?:-bgzf)?\.(fa|gtf)/);
    assert.doesNotMatch(text("genome.json"), /publicFasta|reference\.fa/);
    if (!referenceFiles.length) assert.doesNotMatch(buffer.toString(), privateData);
    referenceFiles.forEach((file, i) => {
      const name = reference + ["", ".fai", ".gzi"][i];
      assert.deepEqual(Buffer.from(parts[name]), file.buffer);
    });
    return { name: download.suggestedFilename(), mimeType: "application/zip", buffer };
  }

  async function openProject(zip, withDna) {
    await returnToBuilder(page);
    await button("Open project").click();
    const project = page.getByRole("region", { name: "Open genome project" });
    await field("Choose project ZIP").setInputFiles(zip);
    const open = project.getByRole("button", { name: "Open project", exact: true });
    await open.waitFor();
    assert.equal(await project.getByText(/DNA included/).isVisible(), withDna);
    await open.click();
  }

  async function checkAnnotatedAssembly() {
    await returnToBuilder(page);
    const input = field("Choose chromosome sizes or FASTA index");
    const save = button("Save and open");
    const builder = page.locator(".eg-assembly-builder");

    // The offline example uses the same two files as the guide.
    await button("Example FASTA + genes").click();
    await builder.getByText(/2 transcripts/).waitFor();
    await button("Start at DEMO1").waitFor();
    await downloadIndex();
    await button("Change input").click();

    // An unrelated annotation must not silently open an empty track. Keep
    // the generated index and opening region when only the genes change.
    await input.setInputFiles([fasta, file("example-genes.gtf")]);
    await builder.getByText(/No sequence names match/).waitFor();
    assert.ok(await save.isDisabled());
    await downloadIndex();
    await field("End").fill("40");
    const gff = file("example.gff3");
    const chooser = page.waitForEvent("filechooser");
    await button("Change annotation").click();
    await (await chooser).setFiles({ ...gff, name: gff.name + ".gz", buffer: gzipSync(gff.buffer) });
    await builder.getByText(/2 transcripts/).waitFor();
    assert.equal(await field("Track label").inputValue(), "example");
    assert.ok(await save.isEnabled());
    assert.equal(await field("End").inputValue(), "40");
    await button("Start at DEMO1").click();
    assert.equal(await field("Start").inputValue(), "11");
    assert.equal(await field("End").inputValue(), "85");
    await button("Remove annotation").click();
    assert.equal(await field("Track label").count(), 0);
    assert.ok(await save.isEnabled());
    await downloadIndex();
    await button("Change input").click();

    // Select the annotation first so the assembly must come from the FASTA.
    await input.setInputFiles([file("example.gtf"), fasta]);
    await builder.getByText(/2 transcripts/).waitFor();
    assert.equal(await field("Track label").inputValue(), "example");
    await field("Track label").fill(" ");
    assert.ok(await save.isDisabled());
    await field("Track label").fill("Assembly genes");
    await field("Assembly ID").fill("annotated");
    await field("End").fill("40");
    await checkDefinition();
    await save.click();
    await waitForBases(expected);

    async function search(term, ids) {
      const labels = page.locator(".TrackLegend-label");
      await labels.filter({ hasText: "Assembly genes" }).waitFor();
      assert.deepEqual(await labels.allTextContents(), ["Ruler", "Assembly genes"]);
      await page.locator("[data-eg-scroll-root] svg text").filter({ hasText: /^DEMO1$/ }).first().waitFor();
      await page.locator(".region-button").click();
      await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill(term);
      await page.getByRole("option", { name: /DEMO1/ }).click();
      await page.getByText("2 isoforms", { exact: true }).waitFor();
      assert.deepEqual(await page.locator(".eg-iso-list button strong").allTextContents(), ids);
      await page.keyboard.press("Escape");
    }

    await search("DEMO1", ["DEMO_T1", "DEMO_T2"]);
    await showSaveProject();
    const genesOnly = await downloadProject();
    const bundled = await downloadProject([fasta, index]);
    await openProject(genesOnly, false);
    await search("DEMO_T2", ["DEMO_T2", "DEMO_T1"]);
    await showPanel();
    await page.getByText("No reference attached").waitFor();

    // Drop all original file handles. Reopen from the ZIP alone and require
    // a fresh opt-in even when exporting the imported reference unchanged.
    await page.reload();
    await page.locator(".assembly-button").filter({ hasText: "annotated" }).waitFor();
    await showPanel();
    await openProject(bundled, true);
    await waitForBases(expected);
    await search("DEMO_T2", ["DEMO_T2", "DEMO_T1"]);
    await showPanel();
    await fetchCurrent();
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage])), privateData);
    await button("Close").click();
    await showSaveProject();
    await downloadProject([fasta, index]);
    await page.reload();
    await page.locator(".assembly-button").filter({ hasText: "annotated" }).waitFor();
    await showPanel();
    await page.getByText("No reference attached").waitFor();
    console.log("Passed paired annotation import, mismatch recovery, gene search and optional session-only FASTA in projects.");
  }

  async function checkBgzfProject() {
    const name = "example-bgzf.fa.gz";
    const reference = [file(name), file(name + ".fai"), file(name + ".gzi")];
    await returnToBuilder(page);
    await field("Choose chromosome sizes or FASTA index").setInputFiles([...reference, file("example.gtf")]);
    await page.locator(".eg-assembly-builder").getByText(/2 transcripts/).waitFor();
    await field("Assembly ID").fill("paired-bgzf");
    // Exercise both indexes by reading across a compressed block boundary.
    await field("Start").fill("64168");
    await field("End").fill("64207");
    await button("Save and open").click();
    await showSaveProject();
    await openProject(await downloadProject(reference), true);
    const bases = "GTAGCCTTAGCTCATTACGTGCTAACGTCAGTTACAGGCT";
    await waitForBases(bases);
    await showPanel();
    await fetchCurrent("ctgA:64168-64207", bases);
    console.log("Passed BGZF project export and cross-block sequence retrieval after import.");
  }

  try {
    await page.goto(site);
    await button("Decline").click();
    await button("Add custom genome").click();
    await field("Choose chromosome sizes or FASTA index").setInputFiles([wrong, index]);
    await field("End").fill("40");
    await button("Save and open").click();
    await page.getByText(/FASTA and index disagree/).waitFor();
    await field("Choose reference FASTA").setInputFiles(fasta);
    await field("Assembly ID").fill("demo");

    await checkDefinition();
    await button("Save and open").click();
    await waitForBases(expected);
    await showPanel();
    await fetchCurrent();
    await field("List of regions").fill("ctgB:1-20\nctgA:20-21\nctgB:0-5\nctgB:75-85");
    await button("Batch fetch").click();
    await page.getByText("Skipped 2 regions").waitFor();
    await results.nth(1).waitFor();
    assert.equal(await results.nth(1).innerText(), ">ctgB:1-20\nATGCGTCGTANNNNTATTAG\n>ctgA:20-21\nAG");

    // Failed replacements preserve the old source. Same-name swaps must
    // clear both results and redraw the ruler without a navigation event.
    const files = field("Local FASTA and index");
    await files.setInputFiles([index, wrong]);
    await page.getByText(/FASTA and index disagree/).waitFor();
    assert.equal(await results.count(), 2);
    await files.setInputFiles([index, replacement]);
    await waitForBases("TTTTT" + expected.slice(5));
    assert.equal(await results.count(), 0);
    await button("Detach").click();
    await waitForBases("");
    assert.ok(await button("Fetch").isDisabled());

    // A local FASTA can supply its own index for an existing assembly.
    // A different chromosome set must leave both the reader and download intact.
    await files.setInputFiles(fasta);
    await waitForBases(expected);
    await downloadIndex();
    await files.setInputFiles(wrong);
    await page.getByRole("alert").filter({ hasText: /must match this assembly/ }).waitFor();
    await downloadIndex();
    await fetchCurrent();
    const saved = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
    assert.doesNotMatch(saved, privateData);
    await page.reload();
    await page.locator(".assembly-button").filter({ hasText: "demo" }).waitFor();
    await showPanel();
    await page.getByText("No reference attached").waitFor();
    assert.ok(await button("Batch fetch").isDisabled());
    await files.setInputFiles([fasta, index]);
    await waitForBases(expected);

    // Build the assembly and display DNA from one file, without an existing .fai.
    await returnToBuilder(page);
    await field("Choose chromosome sizes or FASTA index").setInputFiles(fasta);
    await downloadIndex();
    await field("Assembly ID").fill("generated");
    await field("End").fill("40");
    await checkDefinition();
    await button("Save and open").click();
    await waitForBases(expected);
    await showPanel();
    await fetchCurrent();
    console.log("Passed automatic local FASTA indexing, .fai downloads, assembly checks and private JSON export.");
    await checkLargeReference(page);
    await checkAnnotatedAssembly();
    await checkBgzfProject();
    assert.deepEqual(errors, []);
    console.log("Passed local FASTA display, fetching, same-name replacement, detach and refresh.");
  } finally {
    await context.close();
  }
}

async function returnToBuilder(page) {
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await page.getByTitle("Back to genome selection").click();
  const tab = page.getByRole("button", { name: "Add custom genome", exact: true });
  if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
}

// A sparse file gives Chrome real offsets beyond 2 GiB without committing or
// writing gigabytes of data in CI. Populate only the headers, validation
// windows and selected regions. Never use it as a complete reference.
async function checkLargeReference(page) {
  const dir = mkdtempSync(join(tmpdir(), "eg3-fasta-"));
  const fasta = join(dir, "large.fa");
  const index = fasta + ".fai";
  const header = ">first\n";
  const line = "ACgt".repeat(15) + "\n";
  const lines = 50_000_000;
  const crossing = Math.floor((2 ** 31 - header.length) / line.length);
  const last = "GATTACA".repeat(5) + "NNCTG";
  const tail = ">last\n";
  const tailStart = header.length + lines * line.length;
  try {
    const fd = openSync(fasta, "wx");
    try {
      writeSync(fd, header + line.repeat(2));
      writeSync(fd, line.repeat(3), header.length + (crossing - 1) * line.length);
      writeSync(fd, line.repeat(100) + tail + last + "\n", tailStart - 100 * line.length);
    } finally {
      closeSync(fd);
    }
    writeFileSync(index, [
      ["first", lines * 60, header.length, 60, 61],
      ["last", last.length, tailStart + tail.length, last.length, last.length + 1],
    ].map(row => row.join("\t")).join("\n") + "\n");

    const button = name => page.getByRole("button", { name, exact: true });
    await returnToBuilder(page);
    const input = page.getByLabel("Choose chromosome sizes or FASTA index", { exact: true });
    const gtf = join(dir, "large.gtf");
    writeFileSync(gtf, 'last\tTest\texon\t1\t10\t.\t+\t.\tgene_id "A"; transcript_id "B";\n');
    await input.setInputFiles([index, fasta, gtf]);
    await page.locator(".eg-assembly-builder").getByText(/1 transcript/).waitFor();
    await page.getByRole("combobox", { name: "Chromosome", exact: true }).selectOption("last");
    await button("Save and open").click();
    await page.locator(".region-button").filter({ hasText: "last:1-40" }).waitFor();
    await button("Apps").click();
    await button("Fetch Sequence").click();
    const start = crossing * 60;
    const query = "first:" + (start - 3) + "-" + (start + 64);
    await page.getByLabel("List of regions").fill(query + "\nlast:1-40");
    await button("Batch fetch").click();
    const output = page.locator("pre.FetchSequence-seq");
    await output.waitFor();
    assert.equal(await output.innerText(), ">" + query + "\n" + "ACgt".repeat(17) + "\n>last:1-40\n" + last);
    await button("Close").click();
    await button("Tracks").click();
    await button("Save Genome Project").click();
    assert.ok(await includeDna(page).isDisabled());
    assert.ok(!await includeDna(page).isChecked());
    await page.getByText(/reconnect the FASTA separately/).waitFor();
    const pending = page.waitForEvent("download");
    await button("Download project ZIP").click();
    const zip = unzipSync(readFileSync(await (await pending).path()));
    assert.equal(JSON.parse(new TextDecoder().decode(zip["project.json"])).version, 1);
    assert.ok(!Object.keys(zip).some(name => name.startsWith("reference.")));
    console.log("Passed reads across 2 GiB, the final contig after 3 GB and the project DNA size limit.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
