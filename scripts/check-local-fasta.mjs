import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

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
  const results = page.locator("pre.FetchSequence-seq");
  const letters = 'svg text[dominant-baseline="middle"]';
  const showPanel = async () => {
    await button("Apps").click();
    await button("Fetch Sequence").click();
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

    const pending = page.waitForEvent("download");
    await button("Download JSON").click();
    const definition = readFileSync(await (await pending).path(), "utf8");
    assert.doesNotMatch(definition, /example\.fa|ACGTGCTAACgtca|twoBitURL/);
    await button("Save and open").click();
    await waitForBases(expected);
    await showPanel();
    await button("Fetch").click();
    await results.first().waitFor();
    assert.equal(await results.first().innerText(), ">ctgA:1-40\n" + expected);
    await field("List of regions").fill("ctgB:1-20\nctgA:20-21");
    await button("Batch fetch").click();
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
    await files.setInputFiles([index, fasta]);
    await waitForBases(expected);
    const saved = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
    assert.doesNotMatch(saved, /example\.fa|ACGTGCTAACgtca/);
    await page.reload();
    await page.locator(".assembly-button").filter({ hasText: "demo" }).waitFor();
    await showPanel();
    await page.getByText("No reference attached").waitFor();
    assert.ok(await button("Batch fetch").isDisabled());
    await files.setInputFiles([fasta, index]);
    await waitForBases(expected);
    assert.deepEqual(errors, []);
    console.log("Passed local FASTA display, fetching, same-name replacement, detach and refresh.");
  } finally {
    await context.close();
  }
}
