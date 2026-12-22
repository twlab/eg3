import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { unzipSync } from "fflate";

const fasta = readFileSync("docs/static/downloads/local/example.fa", "utf8");
const bases = fasta.split(">ctgB")[0].split("\n").slice(1).join("").slice(10, 85);

// Use the browser's own native file handle and permission checks. Only the
// picker UI is replaced, so CI doesn't open an operating system dialog.
async function provideHandle(page, file) {
  await page.evaluate(() => {
    let handle;
    window.showOpenFilePicker = async () => {
      if (!handle || !navigator.userActivation.isActive) throw new Error("Expected an explicit file selection.");
      return [await handle];
    };
    window.addEventListener("dragover", e => e.preventDefault(), { capture: true });
    window.addEventListener("drop", e => {
      e.preventDefault();
      e.stopImmediatePropagation();
      handle = e.dataTransfer.items[0].getAsFileSystemHandle();
    }, { capture: true, once: true });
  });
  const cdp = await page.context().newCDPSession(page);
  try {
    for (const type of ["dragEnter", "dragOver", "drop"]) {
      await cdp.send("Input.dispatchDragEvent", {
        type, x: 35, y: 25, data: { items: [], files: [file], dragOperationsMask: 1 },
      });
    }
  } finally {
    await cdp.detach();
  }
}

async function requestReadAccess(page) {
  const button = name => page.getByRole("button", { name, exact: true });
  // Simulate the browser asking again after a restart. No request is
  // permitted on startup, and the retry must retain user activation.
  await page.addInitScript(() => {
    if (sessionStorage.getItem("reauthorized")) return;
    let granted = false;
    FileSystemHandle.prototype.queryPermission = async () => granted ? "granted" : "prompt";
    FileSystemHandle.prototype.requestPermission = async ({ mode }) => {
      sessionStorage.setItem("reauthorized", String(navigator.userActivation.isActive && mode === "read"));
      granted = true;
      return "granted";
    };
  });
  await page.reload();
  await button("Reconnect").waitFor();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("reauthorized")), null);
  await button("Reconnect").click();
  assert.equal(await page.evaluate(() => sessionStorage.getItem("reauthorized")), "true");
}

async function exercise(page, linkedFile, dir) {
  const button = name => page.getByRole("button", { name, exact: true });
  const checkbox = name => page.getByRole("checkbox", { name, exact: true });
  const region = page.locator(".region-button");
  const settings = async () => {
    await button("Tracks").click();
    await button("Remember Local Files").click();
  };
  const checkDna = async () => {
    await button("Apps").click();
    await button("Fetch Sequence").click();
    await button("Fetch").click();
    assert.equal(await page.locator("pre.FetchSequence-seq").innerText(), ">ctgA:11-85\n" + bases);
    await button("Close").click();
  };
  const checkGenes = async () => {
    await page.locator("[data-eg-scroll-root] svg text").filter({ hasText: /^DEMO1$/ }).first().waitFor();
    await region.click();
    await page.getByRole("combobox", { name: "Gene symbol or ID" }).fill("DEMO1");
    await page.getByRole("option", { name: /DEMO1/ }).click();
    await page.getByText("2 isoforms", { exact: true }).waitFor();
    assert.deepEqual(await page.locator(".eg-iso-list button strong").allTextContents(), ["DEMO_T1", "DEMO_T2"]);
    await page.keyboard.press("Escape");
  };

  await button("Add custom genome").click();
  if (linkedFile) {
    await page.getByLabel("Choose chromosome sizes or FASTA index").setInputFiles(linkedFile);
    await page.getByLabel("Start", { exact: true }).fill("11");
    await page.getByLabel("End", { exact: true }).fill("85");
    await provideHandle(page, linkedFile);
  } else {
    await button("Example FASTA + genes").click();
    await button("Start at DEMO1").click();
  }
  await button("Save and open").click();
  await settings();
  const dna = checkbox("Reference DNA");
  const genes = checkbox("example");
  assert.ok(!await dna.isChecked());
  assert.ok(await button("Remember selected").isDisabled());
  await dna.check();
  if (linkedFile) {
    await button("Link original").first().click();
    await button("Use copy").waitFor();
  } else {
    assert.ok(!await genes.isChecked());
    await genes.check();
  }
  await button("Remember selected").click();
  await page.getByText("Saved on this device.", { exact: true }).waitFor();
  await page.reload();
  await region.filter({ hasText: "ctgA:11-85" }).waitFor();
  await checkDna();
  assert.doesNotMatch(await page.evaluate(() => JSON.stringify([sessionStorage, localStorage])),
    /example\.fa|ACGTGCTAACgtca|120\\+t24\\+t20\\+t21/);

  if (linkedFile) {
    await requestReadAccess(page);
    await checkDna();
    // A file replaced on disk must never open with the old saved index.
    writeFileSync(linkedFile, fasta + ">extra\nACGT\n");
    await page.reload();
    await page.getByRole("alert").filter({ hasText: /Could not restore.*modification date differs/ }).waitFor();
  } else {
    await checkGenes();
    // A new display name and opening region must not change the keys of
    // remembered files or reset an existing session to its new defaults.
    await page.getByTitle("Back to genome selection").click();
    const tab = button("Add custom genome");
    if (await tab.getAttribute("aria-pressed") !== "true") await tab.click();
    await button("Manage genomes").click();
    await page.getByRole("dialog").getByRole("button", { name: /^Edit / }).click();
    await page.getByLabel("Display name", { exact: true }).fill("Renamed example");
    await page.getByLabel("Opening region", { exact: true }).fill("ctgB:1-50");
    await button("Save changes").click();
    await page.getByText(/Saved Renamed example/).waitFor();
    await page.keyboard.press("Escape");
    await page.reload();
    await page.getByRole("button", { name: /Previous sessions/ }).click();
    const previous = page.locator(".eg-session-row").filter({ hasText: "Renamed example" });
    await previous.getByRole("button", { name: /^Open / }).first().click();
    await region.filter({ hasText: "ctgA:11-85" }).waitFor();
    await checkDna();
    await checkGenes();
    await settings();
    await button("Forget all").click();
    await page.getByText("Forgot the saved files.", { exact: true }).waitFor();
    await button("Close").click();
    await checkDna();
    await checkGenes();

    // Save the generated refBed and its matching indexes to reselect by hand.
    await button("Tracks").click();
    await button("Save Genome Project").click();
    const pending = page.waitForEvent("download");
    await button("Download project ZIP").click();
    const entries = unzipSync(readFileSync(await (await pending).path()));
    await page.reload();
    const choose = button("Choose files");
    const disconnected = page.getByRole("alert").filter({ hasText: /Local file disconnected/ });
    await disconnected.filter({ hasText: ".gz.names.tsv.gz" }).waitFor();
    await region.click();
    await page.getByText(/Gene search is unavailable/).waitFor();
    await page.keyboard.press("Escape");
    const reselect = async files => {
      const chooser = page.waitForEvent("filechooser");
      await choose.click();
      await (await chooser).setFiles(files);
    };
    const files = [".names.tsv.gz", ".tbi", ""].map(suffix => ({
      name: "renamed.refbed.gz" + suffix, mimeType: "application/octet-stream",
      buffer: Buffer.from(entries["track-001.refbed.gz" + suffix]),
    }));
    await reselect([{ ...files[0], name: "other.gz.names.tsv.gz" }, files[1], files[2]]);
    await disconnected.filter({ hasText: /Each index name/ }).waitFor();
    await reselect(files);
    await checkGenes();
    assert.deepEqual(await page.locator(".TrackLegend-label").allTextContents(), ["Ruler", "example"]);
    assert.equal(await choose.count(), 0);
    await page.reload();
    await choose.waitFor();

    // A linked track prompts in the old row. Its smaller indexes are
    // independent copies, even if the original indexes disappear.
    const paths = files.map(({ name, buffer }) => {
      const path = join(dir, name);
      writeFileSync(path, buffer);
      return path;
    });
    await reselect(paths);
    await checkGenes();
    await provideHandle(page, paths[2]);
    await settings();
    await genes.check();
    await button("Link original").first().click();
    await button("Remember selected").click();
    await page.getByText("Saved on this device.", { exact: true }).waitFor();
    rmSync(paths[0]);
    rmSync(paths[1]);
    await requestReadAccess(page);
    await checkGenes();
    writeFileSync(paths[2], "changed");
    await page.reload();
    await page.getByRole("alert").filter({ hasText: /modification date differs/ }).waitFor();
    await reselect(files);
    await checkGenes();
    await page.reload();
    await disconnected.waitFor();
  }
  await button("Apps").click();
  await button("Fetch Sequence").click();
  await page.getByText("No reference attached", { exact: true }).waitFor();
}

export async function checkRememberedFiles(offlineContext, site) {
  const dir = mkdtempSync(join(tmpdir(), "eg3-remember-"));
  const file = join(dir, "example.fa");
  try {
    writeFileSync(file, fasta);
    for (const linkedFile of [null, file]) {
      const context = await offlineContext();
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        const errors = [];
        page.on("pageerror", e => errors.push(e.message));
        await page.goto(site);
        await page.getByRole("button", { name: "Decline", exact: true }).click();
        await exercise(page, linkedFile, dir);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    }
    console.log("Passed opt-in DNA and gene search, forgetting, manual reconnection, linked FASTA and changed-file checks.");
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}
