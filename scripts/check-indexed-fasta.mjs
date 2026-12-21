import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

// Use the guide's files directly and intercept worker requests at the context level.
export async function checkIndexedFasta(context, site) {
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  const bgzf = "example-bgzf.fa.gz";
  const local = [bgzf, bgzf + ".gzi", bgzf + ".fai"];
  const file = name => "docs/static/downloads/local/" + name;
  const files = new Map([...local, "example.fa", "example.fa.fai"].map(name => [name, readFileSync(file(name))]));
  const requests = [];
  const headers = {
    "access-control-allow-origin": "*", "access-control-allow-headers": "*",
    "access-control-expose-headers": "Content-Range", "accept-ranges": "bytes",
  };
  let ignoreRange = false;
  await context.route(/^https:\/\/(reference\.example|eg3-reference-test\.s3\.amazonaws\.com)\//, route => {
    const request = route.request();
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const url = new URL(request.url());
    const name = url.pathname.slice(1);
    const body = files.get(name);
    if (!body) return route.abort();
    requests.push(name + url.search);
    if (/\.(fai|gzi)$/.test(name)) return route.fulfill({ headers, body });
    const range = /^bytes=(\d+)-(\d+)$/.exec(request.headers().range);
    if (!range || ignoreRange) return route.fulfill({ status: 200, headers, body });
    const start = Number(range[1]), end = Math.min(Number(range[2]), body.length - 1);
    return route.fulfill({
      status: 206, body: body.subarray(start, end + 1),
      headers: { ...headers, "content-range": "bytes " + start + "-" + end + "/" + body.length },
    });
  });

  const click = name => page.getByRole("button", { name, exact: true }).click();
  const field = name => page.getByLabel(name, { exact: true });
  const results = page.locator("pre.FetchSequence-seq");
  const waitRuler = bases => page.waitForFunction(sequence => {
    const letters = document.querySelectorAll('svg text[dominant-baseline="middle"]');
    return Array.from(letters, el => el.textContent).join("").includes(sequence);
  }, bases);
  async function openPanel() {
    await click("Apps");
    await click("Fetch Sequence");
  }
  async function fetchCurrent(region, bases) {
    await click("Fetch");
    await results.first().waitFor();
    assert.equal(await results.first().innerText(), ">" + region + "\n" + bases);
  }
  const interval = "ctgA:64168-64207";
  // This 40-base interval straddles the first BGZF block boundary.
  const bases = "GTAGCCTTAGCTCATTACGTGCTAACGTCAGTTACAGGCT";
  const signed = "https://reference.example/" + bgzf + "?token=private-marker";
  try {
    await page.goto(site);
    await click("Decline");
    await click("Add custom genome");
    await field("Choose chromosome sizes or FASTA index").setInputFiles(local.map(file));
    assert.equal(await field("Assembly ID").inputValue(), "example-bgzf");
    await field("Start").fill("64168");
    await field("End").fill("64207");
    await click("Save and open");
    await waitRuler(bases);
    await openPanel();
    await fetchCurrent(interval, bases);
    await field("List of regions").fill("ctgB:1-40\n" + interval);
    await click("Batch fetch");
    await results.nth(1).waitFor();
    assert.equal(await results.nth(1).innerText(), ">ctgB:1-40\nATGCGTcgtaNNNNtattAGCGAAGCtacgAATCGTGAGT\n>" + interval + "\n" + bases);
    assert.deepEqual(requests, []);

    await click("Detach");
    assert.equal(await results.count(), 0);
    await click("Use URL");
    await field("FASTA URL").fill(signed);
    assert.equal(await field("Remember this public FASTA").count(), 0);
    await click("Connect reference");
    await waitRuler(bases);
    await fetchCurrent(interval, bases);
    assert.deepEqual(new Set(requests), new Set([bgzf + "?token=private-marker", bgzf + ".fai", bgzf + ".gzi"]));

    // Ignoring Range must fail even if the server returns a valid full FASTA.
    // The prior reader remains usable, including after clearing its last result.
    ignoreRange = true;
    await click("Use URL");
    await field("FASTA URL").fill(signed);
    await click("Connect reference");
    await page.getByRole("alert").filter({ hasText: /must support byte ranges/ }).waitFor();
    ignoreRange = false;
    assert.doesNotMatch(await page.locator("body").innerText(), /private-marker/);
    await click("Clear");
    await fetchCurrent(interval, bases);
    const stored = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
    assert.doesNotMatch(stored, /private-marker|reference\.example/);

    // Build a second assembly via an S3 URL. Replacing bytes at the exact
    // same address should refresh the ruler and clear previous fetch results.
    await click("Close");
    await page.getByTitle("Back to genome selection").click();
    const tab = page.getByRole("button", { name: "Add custom genome", exact: true });
    if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
    const plain = "s3://eg3-reference-test/example.fa";
    await click("From URL");
    await field("FASTA URL").fill(plain);
    await click("Read index");
    await field("Assembly ID").fill("remote-test");
    await field("End").fill("40");
    const remember = field("Remember this public FASTA");
    assert.equal(await remember.isChecked(), false);
    const download = page.waitForEvent("download");
    await click("Download JSON");
    assert.doesNotMatch(readFileSync(await (await download).path(), "utf8"), /eg3-reference-test|example\.fa/);
    await remember.check();
    const publicDownload = page.waitForEvent("download");
    await click("Download JSON");
    const definition = JSON.parse(readFileSync(await (await publicDownload).path(), "utf8"));
    assert.deepEqual(definition.publicFasta, { url: plain });
    await click("Save and open");
    const sequence = "ACGTGCTAACgtcaGTTACAGGCTGATTCGACTGATCGTA";
    await waitRuler(sequence);
    await openPanel();
    await fetchCurrent("ctgA:1-40", sequence);
    files.set("example.fa", Buffer.from(files.get("example.fa").toString().replace("ACGTG", "TTTTT")));
    await click("Use URL");
    await field("FASTA URL").fill(plain);
    await click("Connect reference");
    const changed = "TTTTT" + sequence.slice(5);
    await waitRuler(changed);
    assert.equal(await results.count(), 0);
    await fetchCurrent("ctgA:1-40", changed);

    // Reconnect on refresh, but only for the active assembly. A failed
    // connection leaves the browser usable and can be retried in place.
    ignoreRange = true;
    await page.reload();
    const warning = page.getByRole("alert").filter({ hasText: /reconnect the saved FASTA/ });
    await warning.waitFor();
    ignoreRange = false;
    await warning.getByText("Retry").click();
    await waitRuler(changed);
    await openPanel();
    await click("Detach");
    await click("Reconnect");
    await waitRuler(changed);
    const savedJson = page.waitForEvent("download");
    await click("Download genome JSON");
    const downloaded = JSON.parse(readFileSync(await (await savedJson).path(), "utf8"));
    assert.deepEqual(downloaded, definition);
    await click("Forget saved link");
    await page.getByText("No reference attached").waitFor();
    const before = requests.length;
    await page.reload();
    await openPanel();
    await page.getByText("No reference attached").waitFor();
    assert.equal(requests.length, before);
    await click("Use URL");
    await field("FASTA URL").fill(plain);
    await remember.check();
    await field("FASTA URL").fill(plain + "?private=1");
    assert.equal(await remember.count(), 0);
    await field("FASTA URL").fill(plain);
    assert.equal(await remember.isChecked(), false);
    await remember.check();
    await click("Connect reference");
    await waitRuler(changed);
    await page.reload();
    await waitRuler(changed);

    // A JSON recipient chooses the reference separately for each assembly.
    await page.getByTitle("Back to genome selection").click();
    if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
    await click("Import JSON");
    const initial = requests.length;
    await page.locator('input[type="file"][accept=".json"]').setInputFiles({
      name: "assembly.json", mimeType: "application/json",
      buffer: Buffer.from(JSON.stringify(["include", "offline"].map(id => ({ ...definition, id, name: id })))),
    });
    const choice = field("Remember public FASTA for include");
    assert.equal(await choice.isChecked(), false);
    await choice.check();
    assert.equal(await field("Remember public FASTA for offline").isChecked(), false);
    await click("Import genomes");
    await click("View");
    assert.equal(requests.length, initial);
    await click("offline");
    await openPanel();
    await page.getByText("No reference attached").waitFor();
    assert.equal(requests.length, initial);
    await click("Close");
    await page.getByTitle("Back to genome selection").click();
    await click("include");
    await waitRuler(changed);
    assert.deepEqual(errors, []);
    console.log("Passed local and remote BGZF, byte-range refusal, S3 FASTA and same-URL replacement.");
    console.log("Passed saved public FASTA, consent, JSON round trip, reconnect, retry and forgetting.");
  } finally {
    await context.close();
  }
}
