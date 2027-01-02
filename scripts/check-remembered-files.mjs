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

function fileControls(page) {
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

  return { button, checkbox, region, settings, checkGenes, checkDna };
}

async function checkTrackPreview(page, included, checkTabs = false) {
  const preview = page.locator(".eg-share-preview");
  const toggle = preview.getByRole("button", { name: /Track preview/i });
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
  assert.match(await toggle.innerText(), new RegExp(included + " included", "i"));
  assert.match(await toggle.innerText(), /1 omitted/i);
  await toggle.press("Enter");
  await preview.locator('li[data-status="included"]').filter({ hasText: "Ruler" }).waitFor();
  await preview.locator('li[data-status="omitted"]').filter({ hasText: "example" }).waitFor();
  assert.equal(await preview.locator('li[data-status="included"]').count(), included);
  assert.equal(await preview.locator('li[data-status="omitted"]').count(), 1);
  // Include tooltip and accessible attributes in the leak check.
  assert.doesNotMatch(await preview.innerHTML(), /tracks\.example\.test|private-token/);
  if (checkTabs) {
    for (const name of ["Embed", "QR Code", "URL"]) {
      await page.getByRole("button", { name, exact: true }).click();
      assert.equal(await toggle.getAttribute("aria-expanded"), "true");
    }
  }
  await toggle.press("Space");
  assert.equal(await toggle.getAttribute("aria-expanded"), "false");
}

async function checkRemoteAccess(page, probes, publicUrl) {
  const preview = page.locator(".eg-share-preview");
  await preview.getByRole("button", { name: /Track preview/i }).click();
  const check = preview.getByRole("button", { name: "Check access", exact: true });
  const retry = preview.getByRole("button", { name: "Check again", exact: true });
  await check.waitFor();
  const rows = preview.locator("li bdi");
  const labels = await rows.allInnerTexts();
  assert.deepEqual(probes, [], "Opening a preview must not check remote files");
  await check.press("Enter");
  await retry.waitFor();
  assert.match(await preview.innerText(), /404/);
  assert.doesNotMatch(await preview.innerHTML(), /tracks\.example\.test|private-token/);
  await preview.getByRole("button", { name: "Show issues (1)", exact: true }).click();
  assert.equal(await preview.locator("li").count(), 1);
  assert.match(await preview.locator("li").innerText(), /Public signal/);
  await retry.click();
  await retry.waitFor();
  await preview.locator("li").filter({ hasText: "Public signal" }).filter({ hasText: /\bReachable\b/i }).waitFor();
  assert.doesNotMatch(await preview.innerText(), /404/);
  assert.deepEqual(await rows.allInnerTexts(), labels, "Retry restores both included and omitted tracks");
  assert.doesNotMatch(await preview.innerHTML(), /tracks\.example\.test|private-token/);
  assert.deepEqual(probes, [publicUrl, publicUrl], "Only the public file should be checked once per click");
}

async function checkBuilderRetention(page, offlineContext) {
  const { button, checkbox, region, checkGenes, checkDna, settings } = fileControls(page);
  await page.setViewportSize({ width: 1280, height: 720 });
  await button("Add custom genome").click();
  const keep = checkbox("Keep DNA and genes after refresh");
  const save = button("Save and open");
  for (let attempt = 0; attempt < 2; attempt++) {
    await button("Example FASTA + genes").click();
    await button("Start at DEMO1").click();
    // Consent is specific to the chosen files, even if the names match.
    assert.equal(await keep.isChecked(), false);
    await keep.check();
    if (!attempt) await button("Change input").click();
  }
  const box = await save.boundingBox();
  assert.ok(box.y + box.height <= page.viewportSize().height);

  // A full disk must leave the same assembly available for a retry.
  await page.evaluate(() => {
    const put = IDBObjectStore.prototype.put;
    IDBObjectStore.prototype.put = function (...args) {
      if (this.transaction.db.name === "_eg-remembered-files") {
        IDBObjectStore.prototype.put = put;
        throw new DOMException("Full", "QuotaExceededError");
      }
      return put.apply(this, args);
    };
  });
  await save.click();
  await page.getByRole("alert").filter({ hasText: /not enough browser storage/ }).waitFor();
  assert.ok(await keep.isChecked());
  await save.click();
  await region.waitFor();
  await page.reload();
  await region.filter({ hasText: "ctgA:11-85" }).waitFor();
  await checkGenes();
  await checkDna();
  await settings();
  assert.ok(await checkbox("Reference DNA").isChecked());
  assert.ok(await checkbox("example").isChecked());
  await button("Close").click();

  await button("Share").click();
  const link = new URL(await page.getByLabel("Full link", { exact: true }).inputValue());
  const encoded = link.searchParams.get("blob").replace(/\./g, "+").replace(/_/g, "/").replace(/-/g, "=");
  const json = Buffer.from(encoded, "base64").toString();
  assert.doesNotMatch(json, /example\.fa|ACGTGCTAACgtca|DEMO_T1|\.gff3/);
  const shared = JSON.parse(json).tracks;
  assert.deepEqual(shared.map(t => t.type), ["ruler"]);
  await checkTrackPreview(page, shared.length, true);
  await button("Save project ZIP").click();
  await button("Download project ZIP").waitFor();
  const include = checkbox("Include local FASTA in the ZIP");
  assert.equal(await include.isChecked(), false);
  await include.check();
  await button("Back").click();
  await button("Export for web hosting").click();
  await page.getByLabel("Public folder URL").waitFor();
  assert.equal(await include.isChecked(), false);
  await button("Back").click();
  await button("Save project ZIP").waitFor();

  // The view URL does not install a local genome on another device.
  const recipient = await offlineContext();
  try {
    const guest = await recipient.newPage();
    await guest.goto(link.href);
    await guest.getByRole("button", { name: "Decline", exact: true }).click();
    const alert = guest.getByRole("alert").filter({ hasText: /hosted GenomeHub link/ });
    await alert.getByRole("button", { name: "Choose a genome", exact: true }).click();
    await guest.getByRole("button", { name: "Add custom genome", exact: true }).click();
    await guest.getByRole("button", { name: "Open project", exact: true }).waitFor();
  } finally {
    await recipient.close();
  }

  const apiUrl = new URL("/mock-api", page.url()).href;
  await page.route("**/config.json", route => route.fulfill({
    json: { apiUrl, features: { remoteSessions: true } },
  }));
  // A session backup preserves local track slots. Only the original can
  // reuse its remembered files, even on the same device.
  await page.reload();
  await checkGenes();
  await button("Sessions").click();
  await button("Backup & restore").click();
  const dialog = page.getByRole("dialog", { name: "Session backup" });
  const pending = page.waitForEvent("download");
  await button("Download ZIP").click();
  const zip = readFileSync(await (await pending).path());
  const view = JSON.parse(Buffer.from(unzipSync(zip)["session-001.json"]).toString());
  assert.deepEqual(view.tracks.find(track => track.type === "refbed").files, [{}, {}, {}]);
  assert.doesNotMatch(JSON.stringify(view), /example\.fa|ACGTGCTAACgtca|DEMO_T1|\.gff3/);
  await button("Restore").click();
  await dialog.locator('input[type="file"]').setInputFiles({
    name: "session.zip", mimeType: "application/zip", buffer: zip,
  });
  await button("Restore (1)").click();
  await dialog.getByRole("status").filter({ hasText: "Restored 1 session" }).waitFor();
  // Only the original session owns the copied DNA and annotation files.
  await dialog.getByRole("button", { name: "Storage", exact: true }).click();
  const storage = page.getByRole("dialog", { name: "Session storage" });
  await storage.locator(".eg-storage-totals").filter({ hasText: /File copies\s*[1-9][\d.]*\s*(?:Ki)?B\b/ }).waitFor();
  await button("Close storage").click();
  await button("Switch Session").click();
  await page.locator(".eg-session-row").filter({ hasText: "(restored)" }).getByRole("button", { name: /^Open / }).click();
  await page.getByRole("alert").filter({ hasText: /Local file disconnected/ }).waitFor();
  await region.filter({ hasText: "ctgA:11-85" }).waitFor();

  // The disconnected track is still omitted. A URL used as a track label
  // belongs in the guest snapshot, but must not appear in the preview.
  const url = "https://tracks.example.test/signal.bw?key=private-token";
  const publicUrl = "https://tracks.example.test/public.bw";
  const probes = [];
  await page.route("https://tracks.example.test/**", route => {
    const request = route.request();
    // Ordinary bigWig reads still go through the offline context.
    if (request.headers().range !== "bytes=0-0") return route.fallback();
    probes.push(request.url());
    assert.equal(request.method(), "GET");
    assert.equal(request.headers().referer, undefined);
    const headers = { "access-control-allow-origin": "*" };
    if (probes.length === 1) return route.fulfill({ status: 404, headers, body: "private-token" });
    return route.fulfill({ status: 206, body: Buffer.from([0]), headers: {
      ...headers, "access-control-expose-headers": "Content-Range", "content-range": "bytes 0-0/1024",
    } });
  });
  await button("Tracks").click();
  await button("Remote Tracks").click();
  for (const [file, label] of [[url, url], [publicUrl, "Public signal"]]) {
    if (file === publicUrl) await button("Add New").click();
    await page.getByLabel("File URL", { exact: true }).fill(file);
    await page.getByPlaceholder("My track", { exact: true }).fill(label);
    await button("Add Track").click();
    await page.getByRole("status").filter({ hasText: "Track added" }).waitFor();
  }
  await button("Close").click();
  const saves = [];
  await page.route(apiUrl + "/sessions", route => {
    saves.push(route.request().postDataJSON().session.tracks);
    return route.fulfill({ json: {
      id: "a".repeat(32), editToken: "b".repeat(43), version: 1, expiresAt: Math.floor(Date.now() / 1000) + 3600,
    } });
  });
  await button("Sessions").click();
  await button("Save/Load Session").click();
  await checkTrackPreview(page, 3);
  await checkRemoteAccess(page, probes, publicUrl);
  assert.equal(saves.length, 0, "Previewing a guest save must not contact the service");
  await button("Save online").click();
  await page.getByLabel("Session link", { exact: true }).waitFor();
  assert.equal(saves.length, 1);
  assert.deepEqual(saves[0].map(t => t.type.toLowerCase()), ["ruler", "bigwig", "bigwig"]);
  assert.deepEqual(saves[0].slice(1).map(t => t.url), [url, publicUrl]);
  assert.equal(probes.length, 2, "Saving must not run the check again");
}

async function exercise(page, linkedFile, dir) {
  const { button, checkbox, region, settings, checkGenes, checkDna } = fileControls(page);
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
    // Undo must retain the actual remembered DNA and gene files, even after
    // a reload that discards all live File objects and readers.
    await button("Select sessions").click();
    await previous.getByRole("checkbox").check();
    await button("Delete (1)").click();
    await button("Confirm delete (1)").click();
    await button("Undo deletion").press("Enter");
    await previous.waitFor();
    await page.reload();
    await page.getByRole("button", { name: /Previous sessions/ }).click();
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
    // The buffered track row is many viewports wide. Measure the combined
    // message and action against the visible plot, excluding its legend.
    const centered = wrapped => page.waitForFunction(wrapped => {
      const prompt = document.querySelector("[data-eg-local-file-recovery]");
      if (!prompt) return false;
      const row = prompt.closest("[data-eg-track-row]");
      const viewport = prompt.closest("[data-eg-scroll-root]").getBoundingClientRect();
      const left = viewport.left + Number(row.dataset.egLegendWidth);
      const { top, bottom } = row.getBoundingClientRect();
      const msg = prompt.querySelector("[role=alert]").getBoundingClientRect();
      const btn = prompt.querySelector("button").getBoundingClientRect();
      const x1 = Math.min(msg.left, btn.left), x2 = Math.max(msg.right, btn.right);
      const y1 = Math.min(msg.top, btn.top), y2 = Math.max(msg.bottom, btn.bottom);
      const cx = (left + viewport.right) / 2, cy = (top + bottom) / 2;
      return x1 >= left && x2 <= viewport.right && y1 >= top && y2 <= bottom &&
        prompt.scrollWidth <= prompt.clientWidth && prompt.scrollHeight <= prompt.clientHeight &&
        Math.abs((x1 + x2) / 2 - cx) <= 1 && Math.abs((y1 + y2) / 2 - cy) <= 1 &&
        (wrapped ? btn.top > msg.bottom && Math.abs((btn.left + btn.right) / 2 - cx) <= 1
          : Math.abs((msg.top + msg.bottom) / 2 - cy) <= 1);
    }, wrapped);
    await centered(false);
    const size = page.viewportSize();
    await page.setViewportSize({ width: 390, height: size.height });
    await centered(true);
    await page.setViewportSize(size);
    await centered(false);
    await region.click();
    await page.getByText(/Gene search is unavailable/).waitFor();
    await page.keyboard.press("Escape");
    const reselect = async files => {
      const chooser = page.waitForEvent("filechooser");
      await choose.click();
      await (await chooser).setFiles(files);
    };
    // An original annotation can rebuild all three files without requiring
    // a prior export. It must match the assembly and stay session-only.
    const gtf = "docs/static/downloads/local/example.gtf";
    await reselect([{ name: "wrong.gtf", mimeType: "text/plain",
      buffer: Buffer.from(readFileSync(gtf, "utf8").replaceAll("ctgA", "ctgZ")) }]);
    await disconnected.filter({ hasText: /No sequence names match/ }).waitFor();
    await reselect([gtf]);
    await checkGenes();
    assert.deepEqual(await page.locator(".TrackLegend-label").allTextContents(), ["Ruler", "example"]);
    await page.reload();
    await disconnected.filter({ hasText: /GTF or GFF3/ }).waitFor();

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
    for (const run of [
      page => checkBuilderRetention(page, offlineContext),
      page => exercise(page, null, dir),
      page => exercise(page, file, dir),
    ]) {
      const context = await offlineContext();
      try {
        const page = await context.newPage();
        page.setDefaultTimeout(12000);
        const errors = [];
        page.on("pageerror", e => errors.push(e.message));
        await page.goto(site);
        await page.getByRole("button", { name: "Decline", exact: true }).click();
        await run(page);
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
