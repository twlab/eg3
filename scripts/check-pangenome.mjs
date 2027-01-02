import assert from "node:assert/strict";
import { copyFileSync, readFileSync } from "node:fs";
import path from "node:path";
import { compactIndex, copyEmbeddedExample, example } from "./fixtures/pangenome/files.mjs";

// Exercise the actual SQLite module worker, the bundled example, local file
// picker and viewport together. Every request is handled inside the test.
export async function checkPangenome(browser, dist, site) {
  const context = await browser.newContext({ viewport: { width: 1280, height: 820 }, serviceWorkers: "block", hasTouch: true });
  const errors = [], requests = [];
  context.setDefaultTimeout(12000);
  context.on("page", tab => tab.on("pageerror", e => errors.push(e.message)));
  const page = await context.newPage();
  await context.route("**/*", route => {
    const url = new URL(route.request().url());
    requests.push(url.pathname);
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
    const file = path.resolve(dist, url.pathname.slice(new URL(site).pathname.length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/genomes\/(hg38|t2t-chm13-v2.0)-/.test(file)) {
      const data = JSON.parse(readFileSync(file));
      data.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: data });
    }
    return route.fulfill({ path: file });
  });
  const button = name => page.getByRole("button", { name, exact: true });
  const pane = page.getByRole("region", { name: "Pangenome" });
  const labels = pane.locator(".eg-pg-name");
  const visible = text => labels.getByText(text, { exact: true }).first().waitFor();
  try {
    await page.goto(site + "?genome=hg38&position=chr7:27080000-27105000");
    await button("Decline").click();
    await button("Apps").click();
    await button("Pangenome").waitFor();
    assert.ok(!requests.some(name => /PangenomePanel|sqlite3-|\.gbz-/.test(name)));
    await button("Pangenome").click();
    await button("MICB").waitFor();
    await button("Open HPRC v2.1").waitFor();
    assert.ok(await button("MICB insertion").isEnabled());
    assert.ok(await button("PTPRN2 · AluYb8").isDisabled());
    const hint = await button("PTPRN2 · AluYb8").getAttribute("aria-describedby");
    assert.equal(await pane.getByText("Requires the HG00438 assembly catalog").getAttribute("id"), hint);
    await checkVideoGuides(pane);
    assert.equal(await pane.getByRole("link", { name: "Supported formats" }).getAttribute("href"),
      "https://epgg.github.io/use-the-browser/apps#supported-pangenome-files");
    assert.equal(await pane.getByRole("link", { name: "MICB tutorial" }).getAttribute("href"),
      "https://github.com/twlab/eg-pangenome-demo");
    assert.equal(await pane.getByRole("link", { name: "Build a path index" }).getAttribute("href"),
      "https://github.com/twlab/gbz-pathindex#build-your-own-index");
    assert.ok(!requests.some(name => /sqlite3-|\.gbz-|\.(gbz|pathindex)\.db$/.test(name)));
    await button("MICB").click();
    await visible("24787096–24790294");
    await visible("24915964–24919165");
    assert.equal(await labels.count(), 3);
    assert.ok(requests.some(name => name.endsWith(".wasm")));
    for (const name of ["Overview", "Epigenome", "Walks"]) assert.equal(await pane.getByRole("button", { name, exact: true }).count(), 0);
    assert.equal(await pane.getByRole("button", { name: "Signals" }).count(), 0);
    const reads = () => requests.filter(name => /\.db$/.test(name)).length;
    const before = reads();
    await checkNavigationHelp(page, pane);
    await checkMicbFigure(page, pane);
    // Follow a change from the drawing into native, reverse-strand DNA.
    await pane.locator(".eg-pg-signal g").filter({ hasText: "31,502,371" }).first().click();
    const seq = pane.getByRole("region", { name: "Haplotype sequences" });
    const position = seq.getByLabel("Reference position");
    assert.equal(await position.inputValue(), "31,502,371");
    assert.equal(await pane.locator(".eg-nav-gestures").isVisible(), false);
    assert.ok(await pane.locator(".eg-nav-short").isVisible());
    assert.match(await seq.locator(".eg-seq-position").nth(1).textContent(), /JAHBCB010000040.1:24789924−/);
    assert.equal(await seq.locator(".eg-seq-dna").nth(1).textContent(), "T");
    assert.equal(await seq.locator(".eg-seq-context").nth(1).textContent(), "CAloss");
    assert.equal(await seq.locator(".eg-seq-ont").count(), 0);
    const download = page.waitForEvent("download");
    await button("Export site").click();
    const tsv = readFileSync(await (await download).path(), "utf8");
    assert.match(tsv, /HG00438#1\t1\tsubstitution\tA\tJAHBCB010000040.1\t24789924\t24789924\t-\tT\t31502370\tCA/);
    await seq.getByLabel("Difference filter").selectOption("cpg");
    await button("Next difference").click();
    assert.equal(await position.inputValue(), "31,503,445");
    await button("Previous difference").click();
    await seq.getByRole("slider").press("ArrowLeft");
    assert.equal(await position.inputValue(), "31,502,370");
    await position.fill("31502371");
    await position.press("Enter");
    assert.equal(await position.inputValue(), "31,502,371");
    assert.equal(reads(), before);
    const cursor = page.locator(".eg-seq-cursor");
    const marker = await cursor.boundingBox();
    await button("Linear").click();
    await cursor.waitFor({ state: "detached" });
    const axis = await pane.locator(".eg-pg-axis").boundingBox();
    const tracks = await page.locator("[data-eg-scroll-root]").first().boundingBox();
    const width = Number(await page.locator("[data-eg-legend-width]").first().getAttribute("data-eg-legend-width"));
    assert.ok(Math.abs(marker.x + marker.width / 2 - (axis.x + axis.width * 370.5 / 3200)) <= 1);
    assert.ok(Math.abs(axis.x - tracks.x - width) <= 1);
    assert.ok(Math.abs(axis.width + width - tracks.width) <= 1);
    await button("Zoom in 1").click();
    await visible("31502801–31504400");
    await button("Pan right").click();
    await visible("31504401–31506000");
    await button("Tube").click();
    await checkGraphNavigation(page, pane);
    await button("Variants").click();
    await pane.locator(".eg-pg-signal circle").first().waitFor();
    assert.equal(await pane.locator(".eg-nav-gestures").isVisible(), true);
    await button("KIR3DL1").click();
    await visible("888542–891741");
    await button("Collapse pangenome").click();
    await button("Expand pangenome").click();
    await visible("891070–894269");
    await pane.getByLabel("Haplotype 2").selectOption("HG00621#1");
    await visible("HG00621#1");
    await pane.getByLabel("Haplotype 2").selectOption("");
    await pane.getByLabel("Haplotype 1").selectOption("HG00621#1");
    await button("Tube").click();
    await pane.locator(".eg-pg-tube").waitFor();
    await button("Share view").click();
    const link = new URL(await page.getByLabel("Pangenome link", { exact: true }).inputValue());
    assert.equal(link.origin + link.pathname, site);
    assert.equal(link.searchParams.get("genome"), "hg38");
    assert.equal(link.searchParams.get("position"), "chr19:54821001-54824200");
    assert.match(link.hash, /^#pangenome=.+/);
    await button("Done").click();
    await checkSharedView(context, link);
    await button("Change graph").click();
    const file = pane.getByLabel("Local graph database");
    await file.setInputFiles({ name: "broken.db", mimeType: "application/octet-stream", buffer: Buffer.from("bad") });
    await pane.getByRole("alert").filter({ hasText: "GBZ-base" }).waitFor();
    await file.setInputFiles({
      name: "private-test.gbz.db", mimeType: "application/octet-stream",
      buffer: readFileSync(example),
    });
    await pane.getByLabel("Graph reference").selectOption("GRCh38#0");
    await button("Link to hg38").click();
    await visible("888542–891741");
    assert.equal(await pane.getByRole("button", { name: "Share view", disabled: false }).count(), 0);
    await checkRemoteGraph(page, pane);
    await button("Close pangenome").click();
    await pane.waitFor({ state: "detached" });
    assert.ok(!requests.some(name => name.includes("private-test")));
    assert.equal(await page.evaluate(() => JSON.stringify(sessionStorage).includes("private-test")), false);
    await page.goto(site + "?genome=t2t-chm13-v2.0&position=chr6:31355501-31358700");
    await button("Apps").click();
    await button("Pangenome").click();
    await button("MICB").waitFor();
    assert.equal(await button("Open HPRC v2.1").count(), 0);
    assert.equal(await button("Open at MICB").count(), 0);
    assert.equal(await button("MICB insertion").count(), 0);
    assert.equal(await button("PTPRN2 · AluYb8").count(), 0);
    await button("MICB").click();
    await visible("24786323–24789512");
    await visible("24915191–24918383");
    assert.deepEqual(errors, []);
    console.log("Pangenome passed assembly selection, worker, shared cursor, bidirectional navigation, display, share links, session reloads, local files and close.");
  } finally {
    await context.close();
  }
}

async function checkMicbFigure(page, pane, unavailable = false) {
  const dialog = page.getByRole("dialog", { name: "Export figure" });
  const download = async format => {
    const file = page.waitForEvent("download");
    await dialog.getByRole("button", { name: "Download " + format }).click();
    return readFileSync(await (await file).path());
  };
  const geometry = await pane.locator(".eg-pg-signal path, .eg-pg-tube path").first().getAttribute("d");
  await pane.getByRole("button", { name: "Export figure", exact: true }).click();
  const svg = (await download("SVG")).toString();
  assert.doesNotMatch(svg, /<script|<foreignObject|<image|href=|\son\w+=|https:\/\/|var\(--|NaN|Infinity/i);
  assert.ok(geometry && svg.includes(`d="${geometry}"`));
  const { labels, size } = await page.evaluate(source => {
    const doc = new DOMParser().parseFromString(source, "image/svg+xml");
    const root = doc.documentElement;
    if (root.localName !== "svg" || doc.querySelector("parsererror")) throw Error("Invalid SVG");
    return { labels: Array.from(doc.querySelectorAll("text"), t => t.textContent).join(" "),
      size: [root.width.baseVal.value, root.height.baseVal.value] };
  }, svg);
  assert.match(labels, /HG00438#1/);
  assert.match(labels, /HG00438#2/);
  assert.match(labels.replaceAll(",", ""), /31502001/);
  if (unavailable) assert.match(labels, /unavailable|no matching/i);
  else {
    await dialog.getByLabel("PNG scale").selectOption("3");
    const png = await download("PNG");
    assert.equal(png.subarray(0, 8).toString("hex"), "89504e470d0a1a0a");
    assert.deepEqual([png.readUInt32BE(16), png.readUInt32BE(20)], size.map(n => n * 3));
  }
  await page.keyboard.press("Escape");
  await dialog.waitFor({ state: "hidden" });
}

async function checkSharedView(context, link) {
  const tab = await context.newPage();
  const pane = tab.getByRole("region", { name: "Pangenome" });
  const button = name => tab.getByRole("button", { name, exact: true });
  await tab.goto(link.href);
  const region = tab.locator(".region-button").first();
  const checkTube = async () => {
    await pane.locator(".eg-pg-tube").waitFor();
    assert.equal(new URL(tab.url()).hash, "");
    assert.equal(await region.innerText(), link.searchParams.get("position"));
    assert.equal(await pane.getByLabel("Haplotype 1").inputValue(), "HG00621#1");
    assert.equal(await pane.getByLabel("Haplotype 2").inputValue(), "");
    assert.equal(await pane.locator(".eg-pg-name").count(), 2);
  };
  await checkTube();
  // With the fragment consumed, only the saved session can reopen the graph.
  await tab.reload();
  await checkTube();

  // The address still names KIR3DL1. Restore the edited view, including the
  // selected base, instead of replaying the sender's one-lane Tube comparison.
  await pane.getByLabel("Haplotype 2").selectOption("HG00438#2");
  await button("MICB").click();
  await pane.getByText("31502001–31505200", { exact: true }).waitFor();
  await button("Sequence").click();
  const base = pane.getByLabel("Reference position");
  await base.fill("31503007");
  await base.press("Enter");
  assert.equal(await base.inputValue(), "31,503,007");
  await tab.reload();
  assert.equal(await base.inputValue(), "31,503,007");
  assert.equal(await region.innerText(), "chr6:31502001-31505200");
  assert.equal(await pane.getByLabel("Haplotype 1").inputValue(), "HG00621#1");
  assert.equal(await pane.getByLabel("Haplotype 2").inputValue(), "HG00438#2");

  // The top-level Share command carries the comparison alongside the user's
  // regular tracks. The panel's own link above starts with default tracks.
  await button("Share").click();
  const full = new URL(await tab.getByLabel("Full link", { exact: true }).inputValue());
  assert.ok(full.searchParams.has("blob"));
  await button("Close").click();
  await button("Sessions").click();
  const download = tab.waitForEvent("download");
  await button("Download current session").click();
  const saved = JSON.parse(readFileSync(await (await download).path(), "utf8"));
  assert.equal(saved.tracks[0].type, "ruler");
  assert.equal(saved.pangenome.mode, "sequence");
  assert.deepEqual(saved.pangenome.lanes, ["HG00621#1", "HG00438#2"]);
  assert.equal(saved.pangenome.position, "chr6:31502001-31505200");
  await tab.getByText("Switch Session", { exact: true }).click();
  const row = tab.locator('.eg-session-row[data-current="true"]');
  await row.getByRole("button", { name: /^Rename / }).click();
  const title = row.getByLabel("Session name", { exact: true });
  await title.fill("Original MICB");
  await title.press("Enter");
  await row.getByText("Original MICB", { exact: true }).waitFor();
  await tab.goto(full.href);
  assert.equal(await base.inputValue(), "31,503,007");
  await tab.locator(".TrackLegend-wrap").first().waitFor();
  await button("Close pangenome").click();
  await pane.waitFor({ state: "detached" });
  await tab.reload();
  assert.equal(await region.innerText(), "chr6:31502001-31505200");
  assert.equal(await pane.count(), 0);
  await button("Apps").click();
  await button("Pangenome").click();
  await button("MICB").waitFor();
  assert.equal(await pane.locator(".eg-pg-tube").count(), 0);

  // Closing the independent copy must not clear the original comparison.
  await button("Close pangenome").click();
  await button("Sessions").click();
  await tab.getByText("Switch Session", { exact: true }).click();
  await button("Open Original MICB").click();
  assert.equal(await base.inputValue(), "31,503,007");

  // Reuse the same search parameters. A malformed fragment must not replay the old graph.
  link.hash = "pangenome=bad";
  await tab.goto(link.href);
  await pane.getByRole("alert").filter({ hasText: "Invalid pangenome link" }).waitFor();
  assert.equal(new URL(tab.url()).hash, "");
  assert.equal(await pane.locator(".eg-pg-chart").count(), 0);
  await tab.close();
}

async function checkVideoGuides(container) {
  const link = container.getByRole("link", { name: "Video guides", exact: true });
  assert.equal(await link.getAttribute("href"), "https://www.youtube.com/playlist?list=PLURp6cXW8gkc");
  assert.equal(await link.getAttribute("target"), "_blank");
  assert.match(await link.getAttribute("rel"), /noreferrer/);
}

async function checkNavigationHelp(page, pane) {
  const trigger = pane.getByRole("button", { name: "Pangenome navigation" });
  const help = pane.getByRole("dialog", { name: "Pangenome navigation" });
  const before = await pane.locator(".eg-pg-chart").boundingBox();
  assert.ok(await trigger.getByText("Drag to pan · Wheel to zoom").isVisible());
  await trigger.press("Enter");
  await help.waitFor();
  assert.match(await help.innerText(), /Scroll up to zoom in/);
  await checkVideoGuides(help);
  assert.equal(await help.getByRole("link", { name: "Open navigation guide" }).getAttribute("href"),
    "https://epgg.github.io/use-the-browser/apps#navigate-from-either-view");
  assert.deepEqual(await pane.locator(".eg-pg-chart").boundingBox(), before);
  await page.keyboard.press("Escape");
  await help.waitFor({ state: "hidden" });
  assert.ok(await trigger.evaluate(el => el.matches(":focus")));

  // Keep help available without pushing the panel controls off a phone screen.
  const size = page.viewportSize();
  await page.setViewportSize({ width: 375, height: size.height });
  assert.ok(await pane.locator("header").evaluate(el => el.scrollWidth <= el.clientWidth));
  await trigger.tap();
  await help.waitFor();
  const box = await help.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 375 && box.y >= 0 && box.y + box.height <= size.height);
  await help.getByRole("button", { name: "Close navigation help" }).click();
  await help.waitFor({ state: "hidden" });
  await page.setViewportSize(size);
}

async function checkGraphNavigation(page, pane) {
  const tube = pane.locator(".eg-pg-tube");
  await tube.waitFor();
  const plot = await tube.boundingBox();
  assert.equal(await pane.locator(".eg-nav-gestures").isVisible(), true);
  const tracks = await page.locator("[data-eg-scroll-root]").first().boundingBox();
  const stripY = plot.y + plot.height / 2;
  const x = Math.round(plot.x + plot.width * .31);
  const graphLine = ".eg-pg-cursor", trackLine = ".eg-pg-track-cursor";
  const aligned = (selector, x) => page.waitForFunction(({ selector, x }) => {
    const rect = document.querySelector(selector)?.getBoundingClientRect();
    return rect?.width > 0 && Math.abs(rect.left + rect.width / 2 - x) < 2;
  }, { selector, x });

  // The native track crosshair is already present over the ruler.
  // Only hovering a graph row should add a second line in the tracks.
  await page.mouse.move(x + 140, tracks.y + Math.min(12, tracks.height / 2));
  await aligned(graphLine, x + 140);
  assert.equal(await page.locator(trackLine).isVisible(), false);
  await page.mouse.move(x, stripY);
  await aligned(graphLine, x);
  await aligned(trackLine, x);

  // Read the main browser's committed coordinates and wait for the
  // independently rendered reference row to catch up after each gesture.
  const changed = async previous => {
    await page.waitForFunction(previous => document.querySelector(".region-button")?.innerText !== previous, previous);
    const label = await page.locator(".region-button").first().innerText();
    const [, first, last] = /^chr6:(\d+)-(\d+)$/.exec(label);
    await pane.locator(".eg-pg-name").first().getByText(first + "–" + last, { exact: true }).waitFor();
    await tube.waitFor();
    return { label, start: Number(first) - 1, length: Number(last) - Number(first) + 1 };
  };
  await page.mouse.wheel(0, -100);
  const zoom = await changed("chr6:31504401-31506000");
  assert.ok(zoom.length < 1600);
  const fraction = (x - plot.x) / plot.width;
  assert.ok(Math.abs(zoom.start + fraction * zoom.length - (31504400 + fraction * 1600)) <= 2);

  await page.mouse.move(x, stripY);
  await page.mouse.down();
  await page.mouse.move(x - 120, stripY, { steps: 6 });
  await page.mouse.up();
  const pan = await changed(zoom.label);
  assert.equal(pan.length, zoom.length);
  assert.ok(Math.abs(pan.start - zoom.start - 120 * zoom.length / plot.width) <= 2);
  assert.equal(await pane.locator(".eg-seq").count(), 0);

  // Test a tap independently of the fast swipe below. Target a known
  // substitution because Chrome can retarget a midpoint tap to a nearby marker.
  const marker = tube.locator("rect").filter({ hasText: "31,505,169" });
  await marker.tap();
  const position = pane.getByLabel("Reference position");
  await position.waitFor();
  assert.equal(await position.inputValue(), "31,505,169");
  assert.equal(await page.locator(".region-button").first().innerText(), pan.label);
  await pane.getByRole("button", { name: "Tube", exact: true }).click();
  await marker.waitFor();

  // Start on an SVG child. Moving implicit touch capture from the path
  // to the chart used to cancel the drag as the finger left the path.
  const point = await tube.locator("path").first().evaluate(path => {
    const p = path.getPointAtLength(path.getTotalLength() * .35).matrixTransform(path.getScreenCTM());
    return { x: p.x, y: p.y };
  });
  const cdp = await page.context().newCDPSession(page);
  const touch = (type, dx) => cdp.send("Input.dispatchTouchEvent", {
    type, touchPoints: type === "touchEnd" ? [] : [{ x: point.x + dx, y: point.y, id: 0 }],
  });
  await touch("touchStart", 0);
  for (let dx = 20; dx <= 80; dx += 20) await touch("touchMove", dx);
  await touch("touchEnd");
  await cdp.detach();
  const touched = await changed(pan.label);
  assert.equal(touched.length, pan.length);
  assert.ok(Math.abs(pan.start - touched.start - 80 * pan.length / plot.width) <= 2);
  assert.equal(await pane.locator(".eg-seq").count(), 0);
  await marker.click();
  await position.waitFor();
  assert.equal(await position.inputValue(), "31,505,169");
  assert.equal(await page.locator(".region-button").first().innerText(), touched.label);
}

// Serve a real indexed graph across origins. Padding the SQLite file with
// unused pages makes an accidental full download observable in this test.
async function checkRemoteGraph(page, pane) {
  const { mkdtempSync, rmSync } = await import("node:fs");
  const { tmpdir } = await import("node:os");
  const { DatabaseSync } = await import("node:sqlite");
  const dir = mkdtempSync(path.join(tmpdir(), "eg-remote-graph-"));
  let bytes, index, presetIndex;
  try {
    const target = path.join(dir, "indexed.db");
    const sidecar = path.join(dir, "region.pathindex.db");
    copyFileSync(compactIndex, sidecar);
    // Simulate the pinned release with the tiny offline graph. All byte-range
    // checksums and the actual comparison data still come from this fixture.
    const mock = new DatabaseSync(sidecar);
    try {
      mock.prepare("UPDATE eg3_manifest SET etag = ?").run('"one"');
      index = readFileSync(sidecar);
      mock.prepare("UPDATE eg3_manifest SET sha256 = ?").run(
        "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd");
    } finally {
      mock.close();
    }
    presetIndex = readFileSync(sidecar);
    copyEmbeddedExample(target);
    const db = new DatabaseSync(target);
    try {
      db.exec("CREATE TABLE padding (value BLOB); INSERT INTO padding VALUES(zeroblob(9437184)); DROP TABLE padding;");
    } finally {
      db.close();
    }
    bytes = readFileSync(target);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  const button = name => pane.getByRole("button", { name, exact: true });
  const address = "https://graphs.example.test/region.gbz.db";
  const ranges = [];
  let behavior = "ignore";
  await page.route(address, route => {
    const range = route.request().headers().range;
    ranges.push(range);
    const [, a, b] = range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
    const headers = {
      "access-control-allow-origin": "*", "access-control-expose-headers": "Content-Range, ETag",
      "content-range": "bytes " + a + "-" + b + "/" + bytes.length,
      "etag": behavior === "replace" && a > 0 ? '"two"' : '"one"',
    };
    if (behavior === "ignore") return route.fulfill({ status: 200, headers, body: "not a range" });
    return route.fulfill({ status: 206, headers, body: bytes.subarray(a, b + 1) });
  });
  const connect = async value => {
    await pane.getByLabel("Public graph URL").fill(value);
    await button("Connect").click();
  };
  await button("Change graph").click();
  await button("Open URL").click();
  await connect(address + "?key=private");
  await pane.getByRole("alert").filter({ hasText: "public HTTPS" }).waitFor();
  assert.equal(ranges.length, 0);
  await connect(address);
  await pane.getByRole("alert").filter({ hasText: "ignored the byte range" }).waitFor();
  assert.deepEqual(ranges, ["bytes=0-65535"]);
  behavior = "replace";
  await connect(address);
  await pane.getByRole("alert").filter({ hasText: "graph changed" }).waitFor();
  behavior = "valid";
  ranges.length = 0;
  await connect(address);
  await pane.getByLabel("Graph reference").selectOption("GRCh38#0");
  await button("Link to hg38").click();
  await pane.getByText("888542–891741", { exact: true }).waitFor();
  const count = ranges.length;
  await button("Tube").click();
  await pane.locator(".eg-pg-tube").waitFor();
  assert.equal(ranges.length, count);
  assert.ok(count > 1 && count * 65536 < bytes.length / 2);
  assert.equal(new Set(ranges).size, count);
  await checkPathIndex(page, pane, readFileSync(example), index, presetIndex);
  const stored = await page.evaluate(() => JSON.stringify([sessionStorage, localStorage]));
  assert.doesNotMatch(stored, /graphs\.example\.test|key=private|region\.(gbz|pathindex|eg3)\.db|hprc-v2\.1-mc-grch38/);
  console.log("Remote indexed graph passed with", count, "ranges for", bytes.length, "bytes.");
}

// The full view travels in the ordinary blob. External sources belong only
// to the one-use fragment, never the saved session or a server query.
function checkFullLink(url) {
  assert.match(url.hash, /^#pangenome=2\./);
  assert.deepEqual([...url.searchParams.keys()], ["blob"]);
  const data = url.searchParams.get("blob").replaceAll(".", "+").replaceAll("_", "/").replaceAll("-", "=");
  const snapshot = Buffer.from(data, "base64").toString();
  assert.doesNotMatch(snapshot, /graphs\.example\.test|Shared peaks/);
  assert.equal(JSON.parse(snapshot).tracks[0].type, "ruler");
}

async function checkGraphSources(page, pane, graphUrl, indexUrl, serve) {
  await pane.getByLabel("Haplotype 2").selectOption("");
  await pane.getByLabel("Haplotype 1").selectOption("HG00621#1");
  await pane.getByRole("button", { name: "Tube", exact: true }).click();
  await pane.locator(".eg-pg-tube").waitFor();
  const share = page.getByRole("dialog", { name: "Share pangenome view" });
  const include = share.getByRole("checkbox", { name: "Include graph and index URLs" });
  const regular = share.getByRole("checkbox", { name: "Include browser tracks" });
  const link = share.getByLabel("Pangenome link", { exact: true });
  const open = pane.getByRole("button", { name: "Share view" });
  await open.click();
  assert.equal(await include.isChecked(), false);
  assert.equal(await regular.isChecked(), false);
  const copy = share.getByRole("button", { name: "Copy link", exact: true });
  assert.equal(await link.count(), 0);
  assert.ok(await copy.isDisabled());
  await include.check();
  assert.ok(await copy.isEnabled());
  const direct = new URL(await link.inputValue());
  assert.match(direct.hash, /^#pangenome=2\./);
  assert.equal(direct.searchParams.get("position"), "chr19:54821001-54824200");
  assert.equal(direct.searchParams.get("genome"), "hg38");
  await regular.check();
  const full = new URL(await link.inputValue());
  checkFullLink(full);
  await share.getByRole("button", { name: "Done" }).click();

  // Calling the dialog from the main Share tab preselects ordinary tracks,
  // never graph sources. The ordinary link remains safe to shorten.
  await page.getByRole("button", { name: "Share", exact: true }).click();
  const standard = new URL(await page.getByLabel("Full link", { exact: true }).inputValue());
  assert.ok(standard.searchParams.has("blob"));
  assert.equal(standard.hash, "");
  await page.getByRole("button", { name: "Choose pangenome sources" }).click();
  assert.equal(await regular.isChecked(), true);
  assert.equal(await include.isChecked(), false, "Each share must start without graph URLs");
  await share.getByRole("button", { name: "Close dialog" }).click();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  // Simulate a link created before this database/index pair was replaced.
  const old = new URL(direct);
  const payload = JSON.parse(Buffer.from(old.hash.split(".")[1], "base64url").toString());
  assert.match(payload.sourceHash, /^[a-f0-9]{64}$/);
  payload.sourceHash = "0".repeat(64);
  old.hash = "pangenome=2." + Buffer.from(JSON.stringify(payload)).toString("base64url");
  for (const url of [direct, full, old]) {
    const tab = await page.context().newPage();
    const requested = new Set();
    await tab.route("https://graphs.example.test/**", route => {
      requested.add(route.request().url());
      return serve(route);
    });
    await tab.goto(url.href);
    const review = tab.getByRole("dialog", { name: "Open shared graph?" });
    await review.waitFor();
    assert.equal(new URL(tab.url()).hash, "");
    const details = await review.textContent();
    for (const source of [graphUrl, indexUrl]) assert.ok(details.includes(source));
    assert.equal(requested.size, 0, "Neither graph nor index should be contacted before approval");
    if (url === direct) {
      await review.getByRole("button", { name: "Skip graph" }).click();
      await review.waitFor({ state: "detached" });
      await tab.locator(".TrackLegend-wrap").first().waitFor();
      assert.equal(requested.size, 0);
    } else {
      await review.getByRole("button", { name: "Open graph", exact: true }).click();
      if (url === old) {
        await tab.getByRole("alert").filter({ hasText: "graph has changed" }).waitFor();
        assert.equal(await tab.locator(".eg-pg-chart").count(), 0);
      } else {
        await tab.locator(".eg-pg-tube").waitFor();
        assert.equal(await tab.getByLabel("Haplotype 1").inputValue(), "HG00621#1");
        assert.equal(await tab.getByLabel("Haplotype 2").inputValue(), "");
      }
      assert.deepEqual(requested, new Set([graphUrl, indexUrl]));
    }
    assert.doesNotMatch(await tab.evaluate(() => JSON.stringify([sessionStorage, localStorage])), /graphs\.example\.test/);
    requested.clear();
    await tab.reload();
    await tab.locator(".TrackLegend-wrap").first().waitFor();
    assert.equal(await tab.locator(".region-button").first().innerText(), "chr19:54821001-54824200");
    assert.equal(await review.count(), 0);
    assert.equal(await tab.locator(".eg-pg-chart").count(), 0);
    assert.equal(requested.size, 0);
    await tab.close();
  }
}

// The offline mirror lacks a donor catalog. Seed the signal from an existing
// v1 link, then verify the real share UI requires fresh consent in both tabs.
async function checkSignalSources(page) {
  const tab = await page.context().newPage();
  const position = "chr6:31502001-31505200";
  const url = new URL(page.url());
  url.search = new URLSearchParams({ genome: "hg38", position });
  const view = {
    graph: "hprc-2.1", assembly: "hg38", position, lanes: ["HG00438#1"], mode: "tube", layers: [],
    tracks: [{ name: "Shared peaks", inputs: [{ lane: "HG00438#1", format: "bed", url: "https://graphs.example.test/peaks.bed" }] }],
  };
  url.hash = "pangenome=1." + Buffer.from(JSON.stringify(view)).toString("base64url");
  await tab.goto(url.href);
  const review = tab.getByRole("dialog", { name: "Load shared tracks?" });
  await review.getByRole("button", { name: "Load tracks" }).click();
  await tab.locator(".eg-pg-tube").waitFor();
  await tab.getByRole("button", { name: "Share view", exact: true }).click();
  const share = tab.getByRole("dialog", { name: "Share pangenome view" });
  const include = share.getByRole("checkbox", { name: "Include Shared peaks" });
  assert.equal(await include.isChecked(), false);
  await include.check();
  await share.getByRole("checkbox", { name: "Include browser tracks" }).check();
  const full = new URL(await share.getByLabel("Pangenome link", { exact: true }).inputValue());
  checkFullLink(full);
  await tab.goto(full.href);
  await review.getByText("Shared peaks", { exact: true }).waitFor();
  await review.getByRole("button", { name: "Skip tracks" }).click();
  await tab.locator(".eg-pg-tube").waitFor();
  await tab.reload();
  await tab.locator(".eg-pg-tube").waitFor();
  assert.equal(await review.count(), 0);
  assert.doesNotMatch(await tab.evaluate(() => JSON.stringify([sessionStorage, localStorage])), /Shared peaks|peaks\.bed/);
  await tab.close();
}

async function checkPathIndex(page, pane, graph, index, presetIndex) {
  const button = name => pane.getByRole("button", { name, exact: true });
  const reference = pane.getByLabel("Graph reference");
  const mismatch = pane.getByRole("alert").filter({ hasText: /do not match/i });
  const link = async () => {
    await reference.selectOption("GRCh38#0");
    await button("Link to hg38").click();
  };
  const result = pane.getByText("888542–891741", { exact: true });
  const graphFile = { name: "region.gbz.db", mimeType: "application/octet-stream", buffer: graph };
  // Both the current and original preview suffixes must pair in either order.
  for (const name of ["region.pathindex.db", "region.eg3.db"]) {
    const indexFile = { name, mimeType: "application/octet-stream", buffer: index };
    for (const pair of [[indexFile, graphFile], [graphFile, indexFile]]) {
      await button("Change graph").click();
      await pane.getByLabel("Local graph database").setInputFiles(pair);
      await link();
      await result.waitFor();
    }
  }

  // Model HPRC's hidden graph ETag and a separately hosted, versioned path index.
  const base = "https://graphs.example.test/raw/";
  const graphUrl = base + "region.gbz.db";
  const indexUrl = base + "region.pathindex.db";
  let behavior = "stale";
  const reads = [];
  const serve = route => {
    const request = route.request();
    const headers = { "access-control-allow-origin": "*", "access-control-allow-methods": "GET",
      "access-control-allow-headers": "Range, If-Match" };
    if (request.method() === "OPTIONS") return route.fulfill({ status: 204, headers });
    const isGraph = request.url().endsWith(".gbz.db");
    const data = isGraph ? graph : behavior === "preset" ? presetIndex : index;
    const [, start, last] = request.headers().range.match(/^bytes=(\d+)-(\d+)$/).map(Number);
    const end = Math.min(last + 1, data.length);
    if (isGraph) {
      assert.equal(request.headers()["if-match"], '"one"');
      reads.push(start);
      if (behavior === "stale") return route.fulfill({ status: 412, headers });
    }
    const body = Buffer.from(data.subarray(start, end));
    if (isGraph && behavior === "corrupt" && start > 0) body[0] ^= 1;
    return route.fulfill({ status: 206, headers: { ...headers,
      "access-control-expose-headers": isGraph ? "Content-Range" : "Content-Range, ETag",
      "content-range": "bytes " + start + "-" + (end - 1) + "/" + data.length,
      etag: isGraph ? '"one"' : '"index-1"',
    }, body });
  };
  await page.route(base + "*", serve);
  const connect = async () => {
    reads.length = 0;
    await pane.getByLabel("Public graph URL").fill(graphUrl);
    await pane.getByLabel("Path index URL").fill(indexUrl);
    await button("Connect").click();
  };
  await button("Change graph").click();
  await button("Open URL").click();
  await connect();
  await mismatch.waitFor();
  assert.deepEqual(reads, [0]);
  behavior = "valid";
  await connect();
  await link();
  await result.waitFor();
  assert.ok(reads.some(start => start > 0));
  await checkGraphSources(page, pane, graphUrl, indexUrl, serve);
  await button("Change graph").click();
  await button("Open URL").click();
  behavior = "corrupt";
  await connect();
  await reference.or(mismatch).first().waitFor();
  if (await reference.isVisible()) await link();
  await mismatch.waitFor();
  assert.ok(reads.some(start => start > 0));
  assert.equal(await pane.locator(".eg-pg-chart").count(), 0);
  console.log("Path indexes passed local and remote pairs, stale ETag and changed bytes after block one.");

  await button("Back").or(button("Change graph")).click();
  await page.context().route("https://s3-us-west-2.amazonaws.com/human-pangenomics/**/hprc-v2.1-mc-grch38.gbz.db", serve);
  await page.context().route("https://washu-track-host.s3.amazonaws.com/public/hg38/**/*.pathindex.db", serve);
  behavior = "valid";
  await button("Open at MICB").click();
  await pane.getByRole("alert").filter({ hasText: "does not match HPRC" }).waitFor();
  behavior = "preset";
  await checkSignalSources(page);
  await button("Open HPRC v2.1").click();
  await result.waitFor(); // Failed shortcut and retry both preserved the original chr19 locus.
  assert.equal(await reference.count(), 0);
  assert.equal(await pane.getByLabel("Haplotype 1").inputValue(), "HG00438#1");
  assert.equal(await pane.getByLabel("Haplotype 2").inputValue(), "HG00438#2");
  await button("Change graph").click();
  await button("MICB insertion").click();
  await button("Count walks").waitFor();
  assert.equal(await pane.getByLabel("Base before insertion").inputValue(), "31498631");
  assert.equal(await pane.getByLabel("Haplotype 1").inputValue(), "HG00438#1");
  await button("Change graph").click();
  await button("Open at MICB").click();
  await pane.getByText("31502001–31505200", { exact: true }).waitFor();
  await page.getByRole("button", { name: "Zoom in 1", exact: true }).click();
  await pane.getByText("31502801–31504400", { exact: true }).waitFor();
  await button("Go to MICB").click();
  await pane.getByText("31502001–31505200", { exact: true }).waitFor();
  await button("Overview").click();
  await pane.getByRole("button", { name: "Explore chr6", exact: true }).click();
  assert.equal(await pane.getByLabel("Chromosome bin").inputValue(), "315");
  assert.equal(await pane.locator(".eg-nav-gestures").isVisible(), false);
  await pane.getByLabel("Graph density metric").selectOption("nodes");
  await pane.getByText(/node ends \/ kb/).first().waitFor();
  await pane.getByLabel("Overview chromosome").selectOption("chrM");
  assert.equal(await pane.getByLabel("Chromosome bin").inputValue(), "0");
  await button("Genome").click();
  assert.equal(await pane.locator(".eg-chromosome").count(), 25);
  await button("Tube").click();
  const overlay = pane.getByRole("checkbox", { name: "5mC + genes" });
  assert.equal(await overlay.isChecked(), false);
  await overlay.check();
  await pane.getByText(/HPRC release 2 genome catalog unavailable/).first().waitFor();
  await checkMicbFigure(page, pane, true);
  for (const mode of ["Variants", "Linear"]) {
    await button(mode).click();
    assert.equal(await overlay.isChecked(), true);
    assert.equal(await pane.locator(".eg-oh-unavailable").count(), 2);
  }
  await overlay.uncheck();
  assert.equal(await pane.locator(".eg-oh-row").count(), 0);
  // The preset is available on mirrors without a release 2 assembly catalog.
  // A selected assay must never fall back to reference or unverified data.
  await button("Signals").click();
  assert.equal(await button("Add BigWig").isDisabled(), true);
  assert.equal(await button("Add BED / BigBed").isDisabled(), true);
  const fiber = pane.getByLabel("ONT Fiber-seq", { exact: true });
  const rna = pane.getByLabel("Kinnex RNA", { exact: true });
  assert.equal(await fiber.isChecked(), false);
  await fiber.check();
  await rna.check();
  await button("Tube").click();
  assert.equal(await rna.isChecked(), true);
  assert.equal(await pane.locator(".eg-oh-unavailable").count(), 2);
  assert.equal(await pane.locator(".eg-sig-track").count(), 0);
  assert.equal(await overlay.isChecked(), false);
  // Keep built-in layer selections even on a mirror without donor data.
  // Pin a different bin from the one containing the current browser locus.
  await overlay.check();
  await button("Overview").click();
  await button("Explore chr6").click();
  const bin = pane.getByLabel("Chromosome bin");
  await bin.press("ArrowRight");
  assert.equal(await bin.inputValue(), "316");
  await page.reload();
  assert.equal(await bin.inputValue(), "316");
  assert.equal(await pane.getByLabel("Graph density metric").inputValue(), "nodes");
  await button("Tube").click();
  await pane.locator(".eg-pg-tube").waitFor();
  assert.equal(await overlay.isChecked(), true);
  await button("Signals").click();
  assert.equal(await fiber.isChecked(), true);
  assert.equal(await rna.isChecked(), true);
  await overlay.uncheck();
  await fiber.uncheck();
  await rna.uncheck();
  await button("Signals").click();
  await button("Epigenome").click();
  await pane.getByText(/genome catalog is unavailable/).first().waitFor();
  assert.equal(await pane.locator(".eg-nav-gestures").isVisible(), false);
  await button("Walks").click();
  assert.equal(await pane.locator(".eg-nav-gestures").isVisible(), false);
  assert.equal(await pane.getByLabel("First reference base").inputValue(), "31504249");
  await pane.getByLabel("First reference base").fill("31504250");
  await page.reload();
  assert.equal(await pane.getByLabel("First reference base").inputValue(), "31504250");
  await pane.getByLabel("First reference base").fill("1");
  await button("Count walks").click();
  await pane.getByRole("alert").filter({ hasText: "3,200 bp" }).waitFor();
  // A wide interval forces the map temporarily. Reloading there must
  // not turn that automatic switch into a permanent display preference.
  await button("Tube").click();
  await page.locator(".region-button").first().click();
  const search = page.getByLabel("Region search", { exact: true });
  await search.fill("chr6:31400001-31600000");
  await search.press("Enter");
  await pane.getByLabel("Graph density metric").waitFor();
  await page.reload();
  await pane.getByLabel("Graph density metric").waitFor();
  await page.getByRole("button", { name: "Zoom in 5", exact: true }).click();
  assert.equal(await button("Tube").getAttribute("aria-pressed"), "true");
  console.log("HPRC shortcut passed release check, retry, locus preservation and paired default haplotypes.");
}
