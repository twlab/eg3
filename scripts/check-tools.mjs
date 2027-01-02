// Exercise the compiled toolbar without a network, an account or remote tracks.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import { chromium } from "playwright-core";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });

const errors = [];
async function openFixture(viewport, touch = false) {
  const page = await browser.newPage({ viewport, hasTouch: touch, isMobile: touch, serviceWorkers: "block" });
  if (!touch) await page.clock.install();
  page.setDefaultTimeout(10000);
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (!url.href.startsWith(site)) return route.abort();
    if (url.href === site + "config.json") return route.fulfill({ json: {} });
    const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
    if (!file.startsWith(dist + path.sep)) return route.abort();
    if (/\/assets\/genomes\/mm10-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = [{ type: "ruler", name: "Ruler" }];
      return route.fulfill({ json: genome });
    }
    if (/\/assets\/genomes\/hg38-[\w-]+\.json$/.test(url.pathname)) {
      const genome = JSON.parse(readFileSync(file, "utf8"));
      genome.defaultTracks = ["First", "Second"].map(name => ({ type: "ruler", name, metadata: { sample: name, tissue: name === "First" ? "heart" : "lung" } }));
      if (touch) {
        // Make the track list taller than both touch viewports.
        for (let i = 3; i <= 24; i++) genome.defaultTracks.push({ type: "ruler", name: "Row " + i });
      }
      return route.fulfill({ json: genome });
    }
    return route.fulfill({ path: file });
  });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  return page;
}

// CDP drives Chrome's native scrolling and pointer cancellation. Synthetic
// DOM events would bypass both, as would mouse drags in a narrow viewport.
async function checkTouch(viewport, scrollMode) {
  const page = await openFixture(viewport, true);
  const cdp = await page.context().newCDPSession(page);
  const button = (name, state = {}) => page.locator(".eg-view-tools").getByRole("button", { name, exact: true, ...state });
  const tracks = page.locator("[data-eg-scroll-root]");
  const region = page.locator(".region-button");
  const box = page.locator(".SelectableArea-box");
  const overlay = mode => page.locator(`[data-eg-selection-area="${mode}"]`);
  const ruler = tracks.locator("svg:has(line.svg-line-bg)").first();
  // The coordinates change before the new tracks appear. A swipe must
  // start on the new view, even when both tools share an overlay.
  const redraw = async action => {
    const old = await ruler.elementHandle();
    const before = await region.innerText();
    await action();
    await page.waitForFunction(({ old, before }) =>
      !old.isConnected && document.querySelector(".region-button").innerText !== before,
      { old, before });
    await ruler.waitFor();
    await tracks.locator('[data-eg-track-row][aria-busy="true"]').first().waitFor({ state: "detached" });
    return region.innerText();
  };
  const sortable = tracks.locator(".SortableItem[role=button]").first();
  const touch = (type, touchPoints) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints });
  const swipe = async (x, y, dx, dy, interruption) => {
    await touch("touchStart", [{ id: 1, x, y }]);
    for (let i = 1; i <= 8; i++) {
      await touch("touchMove", [{ id: 1, x: x + dx * i / 8, y: y + dy * i / 8 }]);
    }
    if (interruption) {
      await box.waitFor();
      assert.doesNotMatch(await box.innerText(), /Esc/);
      if (interruption === "second finger") {
        await touch("touchStart", [{ id: 1, x: x + dx, y: y + dy }, { id: 2, x: x - 25, y }]);
        await box.waitFor({ state: "detached" });
      }
    }
    // Model a deliberate selection, not a fling immediately followed by
    // a tap. These intervals control the input, not readiness of the UI.
    if (!interruption) await page.waitForTimeout(120);
    await touch(interruption === "cancel" ? "touchCancel" : "touchEnd", []);
    await page.waitForTimeout(450);
  };
  await page.getByRole("button", { name: "Decline", exact: true }).tap();
  await tracks.locator("svg:has(line.svg-line-bg)").nth(1).waitFor();
  const initial = await region.innerText();
  await button("Zoom").tap();
  await overlay("Zoom").waitFor();
  await button("Done").waitFor();
  assert.equal(await page.getByText("Press Esc to unselect").count(), 0);
  const frame = await tracks.boundingBox();
  const x = frame.x + frame.width - 25;
  const y = frame.y + 20;

  // An interrupted drag must leave the view unchanged and ready for another drag.
  for (const interruption of ["cancel", "second finger"]) {
    await swipe(x, y, -100, 0, interruption);
    await box.waitFor({ state: "detached" });
    assert.equal(await region.innerText(), initial);
  }
  const zoomed = await redraw(() => swipe(x, y, -100, 0));
  const span = text => {
    const interval = /^chr17:(\d+)-(\d+)$/.exec(text);
    assert.ok(interval, text);
    const [, from, to] = interval;
    return Number(to) - Number(from) + 1;
  };
  assert.ok(span(zoomed) > 0 && span(zoomed) < span(initial), zoomed);
  await button("Highlight").tap();
  await button("Highlight", { pressed: true }).waitFor();
  const highlight = overlay("Highlight");
  await highlight.waitFor();
  const plot = await highlight.boundingBox();
  await swipe(plot.x + plot.width - 25, plot.y + 20, -100, 0);
  await tracks.locator("[data-eg-highlight]").waitFor();
  await button("Highlight list").tap();
  const panel = page.getByRole("region", { name: "Highlights", exact: true });
  await panel.getByRole("listitem").filter({ hasText: "chr17:" }).waitFor();
  await button("Highlight list").tap();
  await panel.waitFor({ state: "hidden" });
  assert.equal(await region.innerText(), zoomed);

  await button("Reorder").tap();
  await sortable.waitFor();
  await swipe(x, (await tracks.boundingBox()).y + 20, 0, 100);
  await tracks.locator(".TrackLegend-label").first().filter({ hasText: "Second" }).waitFor();

  // The navigator must work independently of the selected track tool.
  const nav = await page.locator(".MainPane svg").first().boundingBox();
  const chromosome = await redraw(() => swipe(nav.x + nav.width / 2, nav.y + nav.height / 2, -80, 0));
  assert.ok(span(chromosome) > 1_000_000, chromosome);
  await button("Done").tap();
  await button("Drag", { pressed: true }).waitFor();
  await swipe(x, (await tracks.boundingBox()).y + 20, -70, 0);
  await page.waitForFunction(value =>
    document.querySelector(".region-button").innerText !== value, chromosome);
  assert.equal(span(await region.innerText()), span(chromosome));

  // Keep vertical scrolling over plots in Zoom mode and over labels in Reorder.
  await button(scrollMode).tap();
  await (scrollMode === "Zoom" ? overlay("Zoom") : sortable).waitFor();
  const scroll = await tracks.boundingBox();
  const order = await tracks.locator(".TrackLegend-label").allTextContents();
  await swipe(scrollMode === "Zoom" ? x : scroll.x + 30, scroll.y + 200, 0, -100);
  await page.waitForFunction(top =>
    document.querySelector("[data-eg-scroll-root]").getBoundingClientRect().top < top - 10, scroll.y);
  await box.waitFor({ state: "detached" });
  assert.deepEqual(await tracks.locator(".TrackLegend-label").allTextContents(), order);
  await page.close();
}

try {
  const page = await openFixture({ width: 1380, height: 824 });
  const tools = page.locator(".eg-view-tools");
  const button = (name, state = {}) => tools.getByRole("button", { name, exact: true, ...state });
  const select = tools.getByRole("checkbox", { name: "Select All/None tracks" });
  const tracks = page.locator("[data-eg-scroll-root]");
  const rulers = tracks.locator("svg:has(line.svg-line-bg)");
  const legends = page.locator(".TrackLegend-wrap");
  const region = page.locator(".region-button");
  const scale = kb => tools.locator(".eg-view-scale strong").filter({ hasText: new RegExp("\\b" + kb + "(?:\\.0)?\\s*kb\\b", "i") }).waitFor();
  await legends.nth(1).waitFor();
  await rulers.nth(1).waitFor();
  await page.getByRole("button", { name: "Decline", exact: true }).click();
  await scale(30);
  // The navigator SVG draws its outline outside its content box. Both the
  // opaque toolbar and the track frame below it must clear that outline.
  const checkNavigatorEdge = async () => {
    const edge = await page.locator(".MainPane svg").first().evaluate(svg =>
      svg.getBoundingClientRect().bottom + parseFloat(getComputedStyle(svg).outlineWidth));
    const toolbar = await tools.isVisible() ? await tools.boundingBox() : null;
    if (toolbar) assert.ok(toolbar.y >= edge, "Toolbar covers the navigator outline");
    const tracks = await page.locator("[data-eg-scroll-root]").boundingBox();
    assert.ok(tracks.y - 1 >= edge, "Track frame covers the navigator outline");
  };
  await checkNavigatorEdge();
  const settings = page.getByRole("button", { name: "Settings", exact: true });
  await settings.click();
  const showTools = page.getByRole("switch", { name: "Show toolbar", exact: true });
  await showTools.click();
  await tools.waitFor({ state: "hidden" });
  await checkNavigatorEdge();
  await showTools.click();
  await tools.waitFor();
  await settings.click();

  const names = ["Drag", "Reorder", "Zoom", "Highlight", "Reorder many", "Pan left", "Pan right",
    "Zoom in 5", "Zoom in 1", "Zoom in ⅓", "Zoom out ⅓", "Zoom out 1", "Zoom out 5",
    "Undo", "Redo", "Operation history", "Highlight list", "Metadata"];
  for (const name of names) assert.ok(await button(name).isVisible(), name);

  await button("Drag", { pressed: true }).waitFor();
  await button("Reorder").click();
  await button("Reorder", { pressed: true }).waitFor();
  await page.keyboard.press("Alt+m");
  await button("Zoom", { pressed: true }).waitFor();
  await button("Reorder", { pressed: false }).waitFor();
  await page.keyboard.press("Escape");
  await button("Zoom", { pressed: false }).waitFor();
  await page.keyboard.press("Alt+n");
  await button("Highlight", { pressed: true }).waitFor();

  // The toolbar can show the next region before its tracks are ready.
  // Wait for both new rulers before issuing another navigation command.
  const redraw = async action => {
    const previous = await rulers.elementHandles();
    assert.equal(previous.length, 2);
    await action();
    await page.waitForFunction(nodes => nodes.every(node => !node.isConnected), previous);
    await rulers.nth(1).waitFor();
  };

  // One-shot navigation preserves the mode. History restores the view.
  await redraw(() => button("Zoom in 1").click());
  await scale(15);
  await button("Highlight", { pressed: true }).waitFor();
  assert.ok(await button("Redo").isDisabled());
  await redraw(() => button("Undo").click());
  await scale(30);
  await redraw(() => button("Redo").click());
  await scale(15);
  // TrackManager throttles navigation on the leading edge for 150 ms.
  const move = async action => {
    const before = await region.innerText();
    // Run all intervening redraws and timers before the next click.
    await page.clock.runFor(200);
    await redraw(action);
    await page.waitForFunction(text => document.querySelector(".region-button")?.innerText !== text, before);
  };
  await move(() => page.keyboard.press("Alt+o"));
  await scale(30);
  const before = await region.innerText();
  await move(() => button("Pan right").click());
  await move(() => page.keyboard.press("Alt+z"));
  assert.equal(await region.innerText(), before);

  for (const [name, title, key] of [
    ["Reorder many", "Reorder Tracks", "Alt+g"],
    ["Highlight list", "Highlights", "Alt+u"],
    ["Operation history", "Operation History"],
  ]) {
    const panel = page.getByRole("region", { name: title, exact: true });
    if (key) await page.keyboard.press(key);
    else await button(name).click();
    await panel.waitFor();
    await button(name, { expanded: true }).waitFor();
    await page.keyboard.press("Escape");
    await panel.waitFor({ state: "hidden" });
    await button(name, { expanded: false }).waitFor();
  }

  await legends.first().click({ modifiers: ["Shift"] });
  await tools.locator('input[type="checkbox"]:indeterminate').waitFor();
  await select.check();
  await select.uncheck();
  assert.equal(await select.evaluate(el => el.indeterminate), false);

  // Wait for the track renderer's resize pass before reading geometry.
  for (const width of [960, 880, 390, 320]) {
    await page.setViewportSize({ width, height: 844 });
    await page.waitForFunction(() => {
      const row = document.querySelector(".eg-view-tools");
      if (!row || row.scrollWidth > row.clientWidth + 1) return false;
      return [row, ...row.querySelectorAll("button, input")].every(el => {
        const box = el.getBoundingClientRect();
        return box.left >= -1 && box.right <= innerWidth + 1;
      });
    });
    await checkNavigatorEdge();
  }
  await button("Metadata").click();
  await button("Metadata", { expanded: true }).waitFor();
  const menu = page.locator(".MetadataSelectionMenu");
  await menu.waitFor();
  const box = await menu.boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize().width && box.y >= 0 && box.y + box.height <= 844,
    "Metadata menu leaves mobile viewport: " + JSON.stringify(box));
  const term = menu.getByLabel("Term name");
  await term.fill("Condition");
  await menu.getByLabel("Value (optional)").fill("Control");
  await button("Add custom term").click();
  await menu.getByRole("checkbox").first().check();
  const confirm = button("Confirm");
  assert.ok(await confirm.evaluate(el => {
    const box = el.getBoundingClientRect();
    return el.contains(document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2));
  }), "Metadata confirmation should clear the track viewport and footer");
  await confirm.click();
  await button('Remove "Condition"').click();
  await button("Metadata").click();
  await menu.waitFor({ state: "hidden" });

  // Exercise long coordinates at ~62 px per major tick. The track is
  // triple-width for panning and the legend covers the left of the plot.
  await page.setViewportSize({ width: 1390, height: 824 });
  await page.goto(site + "?genome=hg38&position=chr4:15669219-15671194");
  const ruler = rulers.first();
  await ruler.locator("text.svg-text-bg").first().waitFor();
  const checkRuler = async () => {
    const { width, plot, labels } = await ruler.evaluate(svg => {
      const frame = svg.closest("[data-eg-scroll-root]");
      const left = frame.querySelector(".TrackLegend-wrap").getBoundingClientRect().right;
      const right = frame.getBoundingClientRect().right;
      const labels = Array.from(svg.querySelectorAll("text.svg-text-bg"), text => {
        const bounds = text.getBoundingClientRect();
        return { start: bounds.left - left, end: bounds.right - left };
      }).filter(({ start, end }) => start < right - left && end > 0);
      return { width: svg.getBoundingClientRect().width, plot: right - left, labels };
    });
    assert.ok(Math.abs(width / 3 - plot) < 1, "Ruler must use the measured plot width");
    assert.ok(labels.length >= 7, "Long labels should still give a useful scale");
    for (const [i, { start, end }] of labels.entries()) {
      assert.ok(start >= 0 && end <= plot, "Partial ruler label at the edge");
      if (i) assert.ok(start - labels[i - 1].end >= 12, "Crowded ruler labels");
    }
  };
  await checkRuler();
  const originalPosition = await region.innerText();
  await tracks.evaluate(frame => { frame.scrollLeft += 103; });
  // Wait for the settled region and the cached ruler's edge to refresh.
  await page.waitForFunction(before => {
    if (document.querySelector(".region-button").innerText === before) return false;
    const frame = document.querySelector("[data-eg-scroll-root]");
    const left = frame.querySelector(".TrackLegend-wrap").getBoundingClientRect().right;
    return !Array.from(frame.querySelectorAll("text.svg-text-bg"), el => el.getBoundingClientRect())
      .some(bounds => bounds.left < left && bounds.right > left);
  }, originalPosition);
  await checkRuler();
  // Track List shares selection with the viewer. Filtered actions must
  // leave previously selected rows outside the filter alone.
  const command = name => page.getByRole("button", { name, exact: true });
  const list = page.locator(".eg-track-list");
  const openList = async () => {
    await command("Tracks").click();
    await command("Track List").click();
    await list.waitFor();
  };
  const closeList = async () => {
    await command("Close").click();
    // Let the exiting navigation stack unmount before re-opening Tracks.
    await page.locator(".eg-menu-anchor").waitFor({ state: "detached" });
  };
  const order = (...expected) => page.waitForFunction(names => {
    const labels = Array.from(document.querySelectorAll(".TrackLegend-label"), el => el.textContent);
    return names.length === labels.length && names.every((name, i) => labels[i] === name);
  }, expected);
  await legends.first().click({ modifiers: ["Shift"] });
  await openList();
  assert.ok(await list.getByLabel("Select First").isChecked());
  await list.getByLabel("Search track list").fill("LUNG ruler");
  await list.getByLabel("Select matches").check();
  await command("Move to top").click();
  await order("Second", "First");
  await command("Remove (1)").click();
  await order("First");
  await command("Show all").click();
  assert.ok(await list.getByLabel("Select First").isChecked());
  await closeList();
  await button("Undo").click();
  await order("Second", "First");
  await openList();
  assert.equal(await list.getByRole("table", { name: "Removed tracks" }).count(), 0);
  await closeList();
  await button("Redo").click();
  await order("First");
  await openList();
  await command("Add Second").click();
  await order("First", "Second");

  // Emptying the view must clear the renderer's selection references too.
  await list.getByLabel("Select all", { exact: true }).check();
  await command("Remove (2)").click();
  await order();
  await page.keyboard.press("Escape");
  await list.waitFor({ state: "hidden" });
  await openList();
  await command("Restore all (2)").click();
  await order("First", "Second");
  await closeList();
  await legends.first().click({ button: "right" });
  await command("Remove track").click();
  await order("Second");
  await openList();
  await command("Add First").click();
  await order("Second", "First");
  // The qB3 label is centered directly over the 52210K tick. Both must
  // remain readable in the original 40 px row, including in the export.
  await page.goto(site + "?genome=mm10&position=chr6:52140000-52280000");
  await ruler.getByText("qB3", { exact: true }).waitFor();
  const checkBand = async svg => {
    const bounds = await svg.evaluate(el => {
      const text = name => [...el.querySelectorAll("text")].find(t => t.textContent === name).getBoundingClientRect();
      const band = text("qB3");
      const tick = [...el.querySelectorAll("line.svg-line-bg")].map(l => l.getBoundingClientRect())
        .find(line => line.height > 0 && line.left > band.left && line.left < band.right);
      const number = text("52210K");
      // A nested SVG's bounding box describes its ink, not its viewport.
      const height = el.height.baseVal.value;
      const bottom = new DOMPoint(0, height).matrixTransform(el.getScreenCTM()).y;
      return { height, gap: tick.top - band.bottom, margin: bottom - number.bottom,
        centered: tick.left >= number.left && tick.left <= number.right };
    });
    assert.equal(bounds.height, 40);
    assert.ok(bounds.gap >= 1 && bounds.margin >= 0 && bounds.centered, JSON.stringify(bounds));
  };
  await checkBand(ruler);
  await command("Apps").click();
  await command("Screenshot").click();
  await page.getByAltText("Figure preview").waitFor();
  const [file] = await Promise.all([page.waitForEvent("download"), command("Download SVG").click()]);
  const svg = readFileSync(await file.path(), "utf8");
  await page.goto("about:blank");
  await page.setContent(svg);
  await checkBand(page.locator("#track-1 svg").last());
  await checkTouch({ width: 390, height: 660 }, "Zoom");
  await checkTouch({ width: 768, height: 1024 }, "Reorder");
  assert.deepEqual(errors, []);
  console.log("Passed offline toolbar, shortcuts, navigation, history, track selection, Track List, touch gestures, mobile layout and ruler checks.");
} finally {
  await browser.close();
}
