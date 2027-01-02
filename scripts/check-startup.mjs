import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { unzipSync } from "fflate";

// Run against the standalone build. Unit tests use the synchronous library,
// so only the compiled browser exercises the generated manifest and assets.
export async function checkStartup(browser, dist, site) {
  const genomes = path.join(dist, "assets/genomes");
  const hg38 = readdirSync(genomes).find(name => /^hg38-\w+\.json$/.test(name));
  assert.ok(hg38);
  const assembly = JSON.parse(readFileSync(path.join(genomes, hg38), "utf8"));
  const catalog = "https://catalog.example.test/";
  const index = { schemaVersion: 2, hubs: [{
    id: "test", label: "Test", species: [{ name: "Human", assemblies: ["hg38"] }],
  }] };

  for (const scenario of ["picker", "site", "incompatible", "mirror", "cancel", "tabs"]) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const errors = [], files = [], scripts = [], requests = [];
    const bundled = ["mirror", "cancel", "tabs"].includes(scenario);
    const serve = route => {
      const url = route.request().url();
      if (url === site + "config.json") {
        return route.fulfill({ json: bundled ? {} : { genomeCatalogUrl: catalog + "index.json" } });
      }
      if (url.startsWith(catalog)) {
        const name = url.slice(catalog.length);
        requests.push(name);
        const headers = { "access-control-allow-origin": "*" };
        if (name === "index.json") return route.fulfill({ json: index, headers });
        if (name === "hg38.json") {
          const json = { ...assembly, defaultRegion: "chr1:11234-21234" };
          if (scenario === "incompatible") json.chromosomes = [...assembly.chromosomes].reverse();
          return route.fulfill({ json, headers });
        }
      }
      if (!url.startsWith(site)) return route.abort();
      const file = path.resolve(dist, new URL(url).pathname.slice("/browser/".length) || "index.html");
      if (!file.startsWith(dist + path.sep)) return route.abort();
      if (path.dirname(file) === genomes) files.push(path.basename(file));
      if (file.endsWith(".js")) scripts.push(file);
      return route.fulfill({ path: file });
    };
    async function newTab(profile = context) {
      const page = await profile.newPage();
      page.on("pageerror", e => errors.push(e.message));
      page.setDefaultTimeout(10000);
      await page.route("**/*", serve);
      return page;
    }

    try {
      const page = await newTab();
      if (scenario === "tabs") {
        const backup = await checkTabRecovery(page, await newTab(), site, newTab);
        const fresh = await browser.newContext({ serviceWorkers: "block" });
        try {
          await checkBackupRestore(await newTab(fresh), site, backup);
        } finally {
          await fresh.close();
        }
        assert.deepEqual(errors, []);
        continue;
      }
      if (scenario === "cancel") {
        await checkFreshLink(page, site, hg38);
        assert.deepEqual(errors, []);
        continue;
      }
      await page.goto(site + (scenario === "picker" ? "" : "?genome=hg38"));
      if (scenario === "picker") {
        await page.getByLabel("Search for a genome", { exact: true }).waitFor();
        assert.ok(!scripts.some(file => /^(TrackManager|track-container)-/.test(path.basename(file))));
      } else {
        await page.locator(".TrackLegend-wrap").first().waitFor();
        assert.equal(await page.locator(".region-button:focus").count(), 0, "Direct links leave focus alone");
        const position = await page.locator(".region-button").innerText();
        assert.equal(position.includes("chr1:11234-21234"), scenario === "site", position);
      }
      assert.ok(!scripts.some(file => /3Dmol-min|G3dViewer|ThreedmolContainer|DynamicRenderers|DynamicRecord|InteractionPanel|gifenc|mediabunny/.test(file)));
      const early = scripts.map(file => path.basename(file)).filter(name =>
        /^(TracksTab|AppsTab|ShareTab|AddCustomGenome|ucscConnection|hicSource|VcfSource|OpenGenomeProject|project\.worker)-/.test(name));
      assert.deepEqual(early, [], "Defer panel and data readers until requested");
      assert.deepEqual(files, ["mirror", "incompatible"].includes(scenario) ? [hg38] : []);
      assert.deepEqual(requests, scenario === "mirror" ? [] :
        scenario === "picker" ? ["index.json"] : ["index.json", "hg38.json"]);
      assert.deepEqual(errors, []);
      const gzipBytes = [...new Set(scripts)].reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0);
      const bytes = scripts.reduce((total, file) => total + statSync(file).size, 0);
      console.log(`Startup (${scenario}): ${bytes} JS bytes (${gzipBytes} gzip), ${files.length} fallback assemblies`);

      if (scenario === "picker") {
        // If the user has moved on by the time a remote assembly resolves,
        // the old keyboard activation no longer authorizes a focus change.
        const url = catalog + "hg38.json";
        let release;
        const paused = new Promise(resolve => { release = resolve; });
        await page.route(url, async route => { await paused; return route.fallback(); }, { times: 1 });
        const request = page.waitForRequest(url);
        try {
          await page.getByRole("button", { name: "hg38", exact: true }).press("Enter");
          await request;
          await page.locator('button[aria-busy=true]:focus').waitFor();
          await page.keyboard.press("Shift+Tab");
        } finally {
          release();
        }
        await page.locator(".region-button").waitFor();
        assert.equal(await page.locator(".region-button:focus").count(), 0);
        assert.deepEqual(errors, []);
      }

      if (scenario === "mirror") {
        // Navigating to a new link in the same tab must not re-fetch hg38.
        // Reload the new view and inspect the inactive row without opening it.
        const mouse = readdirSync(genomes).find(name => /^mm10-\w+\.json$/.test(name));
        assert.ok(mouse);
        const active = page.locator(".assembly-button").filter({ hasText: "mm10" });
        await page.goto(site + "?genome=mm10");
        await active.waitFor();
        await page.locator(".TrackLegend-wrap").first().waitFor();
        assert.deepEqual(files, [hg38, mouse]);
        await page.reload();
        await active.waitFor();
        await page.getByRole("button", { name: "Sessions", exact: true }).click();
        await page.getByText("Switch Session", { exact: true }).click();
        // Inline rename must neither open the row nor dismiss the session panel.
        const sessions = page.getByRole("region", { name: "Sessions", exact: true });
        const row = sessions.locator(".eg-session-row").filter({ hasText: "hg38" }).first();
        const rename = row.getByRole("button", { name: /^Rename / });
        const title = row.getByLabel("Session name", { exact: true });
        await rename.click();
        await title.fill("Discard");
        await title.press("Escape");
        await title.waitFor({ state: "hidden" });
        assert.equal(await row.getByText("Discard").count(), 0);
        await rename.click();
        await title.fill("Human reference");
        await title.press("Enter");
        await row.getByText("Human reference", { exact: true }).waitFor();
        const human = page.getByText("hg38", { exact: true }).first();
        await human.waitFor();
        assert.deepEqual(files, [hg38, mouse, mouse]);
        await human.click();
        await page.locator(".assembly-button").filter({ hasText: "hg38" }).waitFor();
        assert.deepEqual(files, [hg38, mouse, mouse, hg38]);

        // A slow link can be dismissed without losing the previous view.
        const delayed = site + "assets/genomes/mm39-*.json";
        let resume;
        const paused = new Promise(resolve => { resume = resolve; });
        await page.route(delayed, async route => {
          await paused;
          return route.fallback();
        });
        const received = page.waitForResponse(delayed);
        await page.goto(site + "?genome=mm39");
        await page.getByRole("button", { name: "Keep previous session" }).click();
        resume();
        await received;
        await page.locator(".assembly-button").filter({ hasText: "hg38" }).waitFor();
        assert.deepEqual(errors, []);
      }
    } finally {
      await context.close();
    }
  }
}

// A fresh direct link must not mount the image-heavy picker behind the
// assembly request. Cancel it, then exercise the bundled picker by keyboard.
async function checkFreshLink(page, site, hg38) {
  const url = site + "assets/genomes/" + hg38;
  const search = page.getByRole("searchbox", { name: "Search for a genome" });
  await page.route(url, route => route.fulfill({ status: 503 }), { times: 1 });
  await page.goto(site + "?genome=hg38");
  await search.waitFor();
  await page.getByText(/load the assembly file for hg38/).waitFor();

  let resume;
  const lookup = new Promise(resolve => { resume = resolve; });
  await page.route(url, async route => {
    await lookup;
    return route.fallback();
  }, { times: 1 });
  const pending = page.waitForRequest(url);
  await page.goto(site + "?genome=hg38", { waitUntil: "domcontentloaded" });
  await pending;
  const response = page.waitForResponse(url);
  try {
    const cancel = page.getByRole("button", { name: "Choose another genome", exact: true });
    await cancel.waitFor();
    assert.equal(await search.count(), 0);
    await cancel.click();
    await search.waitFor();
  } finally {
    resume();
  }
  await (await response).finished();

  const collections = page.getByRole("button", { name: "Tree of Life", exact: true });
  await collections.press("Enter");
  const group = page.getByRole("group", { name: "Genome collections" });
  await group.locator("button:focus").waitFor();
  await page.keyboard.press("Escape");
  await group.waitFor({ state: "hidden" });
  assert.ok(await collections.evaluate(node => node === document.activeElement));

  // No debounce wait. Activating the first result immediately must open the
  // typed assembly, even if a previous request has just finished.
  await search.fill("mm10");
  await page.keyboard.press("Tab");
  assert.equal(await page.locator(":focus").getAttribute("title"), "mm10");
  await page.keyboard.press("Enter");
  await page.locator(".assembly-button").filter({ hasText: "mm10" }).waitFor();
  const coordinates = page.locator(".region-button:focus-visible");
  await coordinates.waitFor();
  assert.match(await coordinates.getAttribute("aria-label"), /^mm10, .*find a region/i);

  // Retry a failed keyboard selection from the header without returning
  // to the picker trigger or focusing the old assembly's coordinates.
  await page.keyboard.press("Shift+Tab");
  await page.keyboard.press("Enter");
  await search.waitFor();
  await page.route(site + "assets/genomes/rn6-*.json", route => route.fulfill({ status: 503 }), { times: 1 });
  await search.fill("rn6");
  await page.keyboard.press("Tab");
  await page.keyboard.press("Enter");
  const retry = page.getByRole("alert").getByRole("button", { name: "Retry" });
  await retry.waitFor();
  assert.equal(await page.locator(":focus").getAttribute("title"), "rn6");
  await page.keyboard.press("Tab");
  assert.ok(await retry.evaluate(node => node === document.activeElement));
  await page.keyboard.press("Enter");
  await coordinates.and(page.getByRole("button", { name: /^rn6,/ })).waitFor();
  // The old picker stays mounted through its exit animation. Finish that
  // transition before resizing and opening a second picker on the home page.
  await page.locator(".eg-menu-anchor").waitFor({ state: "detached" });

  // A mobile user with a keyboard can dismiss the menu from a child.
  await page.setViewportSize({ width: 390, height: 844 });
  const menu = page.getByRole("button", { name: "Menu", exact: true });
  await menu.press("Enter");
  await page.keyboard.press("Tab");
  await page.locator(".eg-mobile-menu button:focus").waitFor();
  await page.keyboard.press("Escape");
  await page.locator(".eg-mobile-menu").waitFor({ state: "hidden" });
  assert.ok(await menu.evaluate(node => node === document.activeElement));

  await page.getByTitle("Back to genome selection").press("Enter");
  await search.waitFor();
  assert.ok(await search.evaluate(node => node === document.activeElement));
  await search.fill("hg19");
  await page.getByRole("button", { name: "hg19", exact: true }).click();
  await page.locator(".region-button").waitFor();
  assert.equal(await page.locator(".region-button:focus").count(), 0, "Pointer selection leaves focus alone");
}

// Open from the picker so reloading cannot silently create a fresh session
// from a URL. A late write from the first tab used to erase the second view.
async function checkTabRecovery(human, mouse, site, newTab) {
  const flush = page => page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  const region = page => page.locator(".region-button");
  const ready = page => page.locator("[data-eg-scroll-root] svg:has(line.svg-line-bg)").first().waitFor();
  async function open(page, genome) {
    await page.goto(site);
    await page.getByRole("button", { name: genome, exact: true }).click();
    await ready(page);
    await flush(page);
  }
  async function zoom(page, name = "Zoom in 1") {
    const before = await region(page).innerText();
    await page.getByRole("button", { name, exact: true }).click();
    await page.waitForFunction(value => document.querySelector(".region-button").innerText !== value, before);
    return region(page).innerText();
  }
  await open(human, "hg38");
  await open(mouse, "mm10");
  const mousePosition = await zoom(mouse);
  await flush(mouse);
  const humanPosition = await zoom(human);
  await flush(human);
  for (const [tab, position] of [[mouse, mousePosition], [human, humanPosition]]) {
    assert.equal(tab.url(), site);
    await tab.reload();
    await region(tab).or(tab.getByLabel("Search for a genome", { exact: true })).first().waitFor();
    assert.ok(await region(tab).isVisible(), "Reload lost the session at " + position);
    assert.equal(await region(tab).innerText(), position);
  }
  await human.getByRole("button", { name: "Sessions", exact: true }).click();
  await human.getByText("Switch Session", { exact: true }).click();
  const rows = human.locator(".eg-session-row");
  await rows.filter({ hasText: "mm10" }).waitFor();
  assert.equal(await rows.count(), 2, "Reload should not duplicate sessions");
  await rows.filter({ hasText: "mm10" }).click();
  await region(human).filter({ hasText: mousePosition }).waitFor();
  // Both tabs now have mm10 open. Delete that copy from the other genome.
  await mouse.getByRole("button", { name: "Sessions", exact: true }).click();
  await mouse.getByText("Switch Session", { exact: true }).click();
  await mouse.locator(".eg-session-row").filter({ hasText: "hg38" }).click();
  await region(mouse).filter({ hasText: humanPosition }).waitFor();
  const button = (page, name) => page.getByRole("button", { name, exact: true });
  async function confirmDeletion(page, count) {
    await button(page, "Select All").click();
    await button(page, `Delete (${count})`).click();
    await button(page, `Confirm delete (${count})`).click();
  }
  const mm10 = mouse.locator(".eg-session-row").filter({ hasText: "mm10" });
  const deletionAlert = human.getByRole("alert").filter({ hasText: "deleted in another tab" });
  await button(mouse, "Sessions").click();

  // Storage exports just the chosen inactive sessions, without deleting them.
  await button(mouse, "Backup & restore").click();
  await button(mouse.getByRole("dialog", { name: "Session backup" }), "Storage").click();
  const storage = mouse.getByRole("dialog", { name: "Session storage" });
  const entries = storage.locator(".eg-backup-rows label");
  const current = entries.filter({ hasText: "hg38" });
  const inactive = entries.filter({ hasText: "mm10" });
  await storage.locator(".eg-storage-totals").filter({ hasText: /File copies\s*0\s*B\b/ }).waitFor();
  assert.ok(await current.getByRole("checkbox").isDisabled());
  assert.ok(await button(storage, "Download ZIP").isDisabled());
  assert.match(await inactive.locator(".eg-storage-size").innerText(), /[1-9][\d.]*\s*(?:Ki|Mi)?B/);
  await storage.getByRole("checkbox", { name: "Select all inactive sessions" }).check();
  assert.ok(await inactive.getByRole("checkbox").isChecked());
  assert.equal(await current.getByRole("checkbox").isChecked(), false);
  const selectedZip = mouse.waitForEvent("download");
  await button(storage, "Download ZIP").click();
  const contents = unzipSync(readFileSync(await (await selectedZip).path()));
  assert.deepEqual(Object.keys(contents).sort(), ["manifest.json", "session-001.json"]);
  assert.equal(JSON.parse(Buffer.from(contents["session-001.json"]).toString()).genomeId, "mm10");
  await button(storage, "Delete (1)").click();
  await button(storage, "Confirm delete (1)").click();
  await storage.waitFor({ state: "hidden" });
  await button(mouse, "Undo deletion").click();
  assert.equal(await region(mouse).innerText(), humanPosition);
  console.log("Passed local storage review, selected backup, active session protection and Undo.");

  await button(mouse, "Select sessions").click();
  await mm10.waitFor();
  await confirmDeletion(mouse, 1);
  await mm10.waitFor({ state: "hidden" });
  assert.equal(await deletionAlert.count(), 0, "Pending deletion should stay local to the initiating tab");
  assert.ok(await button(mouse, "Undo deletion").evaluate(element => element === document.activeElement));
  await mouse.keyboard.press("Enter");
  await mm10.getByTitle(mousePosition, { exact: true }).waitFor();
  await confirmDeletion(mouse, 1);
  await button(mouse, "Delete now").waitFor();
  assert.equal(await deletionAlert.count(), 0, "Undo should leave the other tab untouched");
  await button(mouse, "Delete now").click();
  await flush(mouse);
  await deletionAlert.waitFor();
  assert.equal(await region(human).innerText(), mousePosition);
  console.log("Passed independent tab reloads, shared local sessions and cross-tab deletion warning.");

  // Only hg38 remains. Open that same saved view in a second tab, then
  // stage both edits before flushing so either tab can keep the original.
  const peer = await newTab();
  const tabs = [mouse, peer];
  const active = page => page.evaluate(() => sessionStorage.getItem("eg3:active:root"));
  const original = await active(mouse);
  assert.ok(original);
  await mouse.reload();
  await peer.goto(site);
  await peer.getByRole("button", { name: /Previous sessions/ }).click();
  await peer.locator(".eg-session-row").getByRole("button", { name: /^Open / }).click();
  await Promise.all(tabs.map(ready));
  assert.deepEqual(await Promise.all(tabs.map(tab => region(tab).innerText())), [humanPosition, humanPosition]);
  await Promise.all(tabs.map(flush));
  assert.deepEqual(await Promise.all(tabs.map(active)), [original, original], "Opening alone should keep the same session");

  const targets = await Promise.all([zoom(mouse), zoom(peer, "Zoom out 1")]);
  assert.notEqual(targets[0], targets[1]);
  await Promise.all(tabs.map(flush));
  await Promise.all(tabs.map(tab => tab.reload()));
  await Promise.all(tabs.map(ready));
  assert.deepEqual(await Promise.all(tabs.map(tab => region(tab).innerText())), targets);
  const ids = await Promise.all(tabs.map(active));
  assert.ok(ids.includes(original) && ids.every(Boolean) && ids[0] !== ids[1]);
  const recovered = tabs[ids.findIndex(id => id !== original)];
  await recovered.getByRole("button", { name: "Review sessions" }).click();
  const versions = recovered.locator(".eg-session-row");
  await versions.first().waitFor();
  assert.equal(await versions.count(), 2);
  for (const position of targets) {
    await versions.getByTitle(position, { exact: true }).waitFor();
  }
  const picker = await newTab();
  await picker.goto(site);
  await picker.getByRole("button", { name: /Previous sessions/ }).click();
  const copies = picker.locator(".eg-session-row").filter({ hasText: "hg38" });
  await copies.first().waitFor();
  assert.equal(await copies.count(), 2, "Keep just the original and one independent copy");
  console.log("Passed concurrent edits to the same session and immediate reload in both tabs.");

  // Back up both distinct positions before editing or deleting either.
  const backupButton = button(picker, "Backup & restore");
  await backupButton.press("Enter");
  const dialog = picker.getByRole("dialog", { name: "Session backup" });
  const pending = picker.waitForEvent("download");
  await button(dialog, "Download ZIP").click();
  const archive = await pending;
  assert.match(archive.suggestedFilename(), /\.zip$/i);
  await picker.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
  assert.ok(await backupButton.evaluate(el => el === document.activeElement), "Restore focus to the session list");

  // Undo must still work after closing the panel, even with no rows left.
  await button(picker, "Select sessions").click();
  await confirmDeletion(picker, 2);
  await copies.first().waitFor({ state: "hidden" });
  await picker.keyboard.press("Escape");
  await picker.getByRole("region", { name: "Sessions", exact: true }).waitFor({ state: "hidden" });
  await button(picker, "Undo deletion").click();
  await picker.getByRole("button", { name: /Previous sessions/ }).click();
  for (const position of targets) {
    await copies.getByTitle(position, { exact: true }).waitFor();
  }
  assert.equal(await copies.count(), 2, "Undo should restore both distinct views exactly once");
  console.log("Passed local deletion undo in the session list and after closing the panel.");

  // A save in another tab during the countdown protects just that row.
  await button(picker, "Select sessions").click();
  await confirmDeletion(picker, 2);
  const writer = tabs[ids.indexOf(original)];
  const revised = await zoom(writer);
  await flush(writer);
  await picker.getByRole("status").filter({ hasText: "Another tab updated" }).waitFor();
  await button(picker, "Delete now").click();
  await picker.reload();
  await picker.getByRole("button", { name: /Previous sessions/ }).click();
  await copies.getByTitle(revised, { exact: true }).waitFor();
  assert.equal(await copies.count(), 1);
  console.log("Passed protection of a concurrent save during bulk deletion.");
  return { archive, targets };
}

// A new profile has no session IDs, permissions or other state from the source.
async function checkBackupRestore(page, site, { archive, targets }) {
  await page.goto(site);
  await page.getByText("Load a session", { exact: true }).click();
  await page.getByRole("button", { name: "Restore ZIP", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Session backup" });
  await dialog.locator('input[type="file"]').setInputFiles({
    name: archive.suggestedFilename(), mimeType: "application/zip", buffer: readFileSync(await archive.path()),
  });
  await dialog.getByRole("button", { name: "Restore (2)", exact: true }).click();
  await dialog.getByRole("status").filter({ hasText: "Restored 2 sessions" }).waitFor();
  await dialog.getByRole("button", { name: "Close backup" }).click();
  assert.equal(await page.locator(".region-button").count(), 0, "Restoring should leave the picker open");
  await page.reload();
  await page.getByRole("button", { name: /Previous sessions/ }).click();
  const rows = page.locator(".eg-session-row");
  for (const position of targets) await rows.getByTitle(position, { exact: true }).waitFor();
  assert.equal(await rows.count(), 2);
  await rows.getByTitle(targets[0], { exact: true }).click();
  await page.locator(".region-button").filter({ hasText: targets[0] }).waitFor();
  console.log("Passed multi-session ZIP transfer, restore, reload and opening a restored view.");
  await checkFullStorage(page, targets[1]);
}

async function checkFullStorage(page, otherPosition) {
  // Only this isolated profile sees a full store. Keep rejecting session
  // writes until the user explicitly removes one of the two records.
  await page.addInitScript(() => {
    const write = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key, value) {
      if (this === localStorage && (key === "__eg-storage-probe__" ||
        (key.startsWith("eg3:session:") && Object.keys(this).filter(k => k.startsWith("eg3:session:")).length >= 2))) {
        throw new DOMException("Full", "QuotaExceededError");
      }
      return write.call(this, key, value);
    };
  });
  await page.reload();
  const button = (name) => page.getByRole("button", { name, exact: true });
  const count = () => page.evaluate(() => Object.keys(localStorage).filter(k => k.startsWith("eg3:session:")).length);
  await button("Dismiss storage warning").click();
  assert.equal(await count(), 2);
  await page.locator("[data-eg-scroll-root] svg:has(line.svg-line-bg)").first().waitFor();
  const before = await page.locator(".region-button").innerText();
  await button("Zoom in 1").click();
  await page.waitForFunction(value => document.querySelector(".region-button").innerText !== value, before);
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  const warning = page.getByRole("alert").filter({ hasText: "Recent edits may be unsaved" });
  await warning.waitFor();
  await button("Sessions").click();
  await page.getByText("Switch Session", { exact: true }).click();
  await page.locator(".eg-session-row").getByTitle(otherPosition, { exact: true }).click();
  await page.locator(".region-button").filter({ hasText: otherPosition }).waitFor();
  await warning.waitFor();
  await page.getByRole("region", { name: "Sessions", exact: true }).waitFor({ state: "hidden" });
  await button("Manage storage").click();
  const panel = page.getByRole("dialog", { name: "Session storage" });
  await panel.waitFor();
  assert.equal(await panel.locator(".eg-backup-rows label").count(), 2);
  await panel.getByRole("checkbox", { name: "Select all inactive sessions" }).check();
  await button("Delete (1)").click();
  assert.equal(await count(), 2);
  await button("Confirm delete (1)").click();
  await button("Delete now").click();
  await page.waitForFunction(() => Object.keys(localStorage).filter(k => k.startsWith("eg3:session:")).length === 1);
  await warning.waitFor({ state: "hidden" });
  assert.equal(await count(), 1);
  await page.reload();
  await page.locator(".region-button").filter({ hasText: otherPosition }).waitFor();
  console.log("Passed full storage notice, session switch without pruning, explicit cleanup and recovery.");
}
