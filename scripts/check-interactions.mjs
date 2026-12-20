// Exercise a real long-range text track in the built browser, entirely offline.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const basic = process.argv.includes("--basic");
const dist = path.resolve(basic ? "eg-browser/dist-basic" : "eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

try {
  const context = await browser.newContext({ viewport: { width: 1280, height: 860 }, serviceWorkers: "block" });
  const page = await context.newPage();
  page.setDefaultTimeout(12000);
  const errors = [], requests = [], panelScripts = [];
  page.on("pageerror", error => errors.push(error.message));
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    if (/\/InteractionPanel-[^/]+\.js$/.test(url.pathname)) panelScripts.push(url.href);
    if (["fetch", "xhr"].includes(route.request().resourceType()) && /^https?:$/.test(url.protocol)) {
      requests.push(url.href);
    }
    if (!url.href.startsWith(site)) return route.abort();
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  const button = name => page.getByRole("button", { name, exact: true });
  const rightClick = name => page.locator(".TrackLegend-label").filter({ hasText: name }).first().click({ button: "right" });
  await button("Decline").click();
  await rightClick("Ruler");
  await button("Close track settings").waitFor();
  assert.equal(await button("Circlet view").count(), 0);
  assert.equal(await button("Chord view").count(), 0);
  await button("Close track settings").click();

  // Three visible pairs, one with its other anchor offscreen, one on chr2.
  // Write each contact in both directions as required by the longrange format.
  const rows = [];
  for (const [a, b, score, chr = "chr17"] of [
    [7661000, 7671000, 12], [7663000, 7680000, -5], [7674000, 7687000, 7],
    [7668000, 7694000, 3], [7684000, 100000, 9, "chr2"],
  ]) {
    rows.push(`chr17\t${a}\t${a + 500}\t${chr}:${b}-${b + 500},${score}`,
      `${chr}\t${b}\t${b + 500}\tchr17:${a}-${a + 500},${score}`);
  }
  await button("Tracks").click();
  await button("Local Text Tracks").click();
  await page.getByLabel("Track type", { exact: true }).selectOption("longrange");
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: /Choose text files/ }).click();
  await (await chooser).setFiles({ name: "Loops", mimeType: "text/plain", buffer: Buffer.from(rows.join("\n")) });
  await button("Add Track").click();
  await page.keyboard.press("Escape");
  await rightClick("Loops");
  await button("Chord view").waitFor();
  assert.equal(panelScripts.length, 0, "Opening track settings should not load the panel");
  requests.length = 0;
  await button("Circlet view").click();
  const panel = page.getByRole("region", { name: "Interaction views", exact: true });
  const range = panel.getByLabel("Data range", { exact: true });
  const plot = count => panel.locator(`svg.eg-interaction-plot[data-contacts="${count}"]`);
  await range.selectOption("both");
  await plot(3).waitFor();
  assert.equal(panelScripts.length, 1, "Load interaction views on first use");
  await range.selectOption("either");
  await plot(5).waitFor();
  await panel.getByLabel("Between chromosomes only").check();
  await plot(1).waitFor();
  await panel.getByLabel("Between chromosomes only").uncheck();
  await panel.getByLabel("Link shape").selectOption("ribbon");
  await panel.getByLabel("Flank (bp)").fill("50");
  const circlet = await plot(5).innerHTML();
  await button("Chord").click();
  await plot(5).waitFor();
  assert.notEqual(await plot(5).innerHTML(), circlet);
  await panel.getByLabel("Ribbon width").selectOption("score");
  assert.equal(await panel.locator(".eg-interaction-pairs button span").first().innerText(), "17");
  const [download] = await Promise.all([page.waitForEvent("download"), button("Download SVG").click()]);
  assert.match(download.suggestedFilename(), /\.svg$/i);
  const svg = readFileSync(await download.path(), "utf8");
  assert.ok(await page.evaluate(text => {
    const root = new DOMParser().parseFromString(text, "image/svg+xml").documentElement;
    return root.localName === "svg" && !!root.querySelector("path");
  }, svg), "Expected a valid SVG with vector geometry");
  assert.deepEqual(requests, [], "Changing interaction views must reuse loaded contacts");
  // The pinned panel must update with the underlying locus and its loaded data.
  await range.selectOption("both");
  await plot(3).waitFor();
  await panel.getByRole("button", { name: "Keep open" }).click();
  await button("Zoom in 1").evaluate(el => el.click());
  await panel.getByText(/No pairs have both anchors/).waitFor();
  assert.ok(await button("Download SVG").isDisabled());
  await page.keyboard.press("Escape");
  await panel.waitFor({ state: "hidden" });
  await rightClick("Loops");
  await button("Chord view").click();
  await panel.getByRole("button", { name: "Chord", pressed: true }).waitFor();
  await panel.getByRole("button", { name: "Close", exact: true }).click();
  await panel.waitFor({ state: "hidden" });
  assert.deepEqual(errors, []);
  assert.equal(panelScripts.length, 1, "Reuse the panel between views");
  console.log(basic ? "Basic" : "Full", "interaction menus, reciprocal contacts, range filtering, Chord and SVG download passed.");
} finally {
  await browser.close();
}
