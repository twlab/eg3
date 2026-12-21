import assert from "node:assert/strict";
import { closeSync, mkdtempSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
  const downloadIndex = async () => {
    const pending = page.waitForEvent("download");
    await button("Download .fai").click();
    const download = await pending;
    assert.equal(download.suggestedFilename(), index.name);
    assert.deepEqual(readFileSync(await download.path()), index.buffer);
  };
  const checkDefinition = async () => {
    const pending = page.waitForEvent("download");
    await button("Download JSON").click();
    const definition = readFileSync(await (await pending).path(), "utf8");
    assert.doesNotMatch(definition, privateData);
    assert.doesNotMatch(definition, /twoBitURL/);
    assert.deepEqual(JSON.parse(definition).chromosomes, [{ name: "ctgA", length: 120 }, { name: "ctgB", length: 80 }]);
  };
  const showPanel = async () => {
    await button("Apps").click();
    await button("Fetch Sequence").click();
  };
  const fetchCurrent = async () => {
    await button("Fetch").click();
    await results.first().waitFor();
    assert.equal(await results.first().innerText(), ">ctgA:1-40\n" + expected);
  };
  const waitForBases = async bases => page.waitForFunction(({ letters, bases }) => {
    const sequence = Array.from(document.querySelectorAll(letters), el => el.textContent).join("");
    return bases ? sequence.includes(bases) : sequence === "";
  }, { letters, bases });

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
    await input.setInputFiles([index, fasta]);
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
    console.log("Passed FASTA reads across 2 GiB and on the final contig after 3 GB.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
