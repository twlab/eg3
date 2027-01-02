// Exercise the compiled site without contacting any external track hosts.
import assert from "node:assert/strict";
import path from "node:path";
import { chromium } from "playwright-core";

const dist = path.resolve("eg-browser/dist");
const site = "https://epigenomegateway.wustl.edu/browser/";
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch({
  ...(chrome ? { executablePath: chrome } : { channel: "chrome" }),
  ignoreDefaultArgs: ["--hide-scrollbars"],
});

try {
  const width = 1125;
  const page = await browser.newPage({ viewport: { width, height: 824 }, serviceWorkers: "block" });
  page.setDefaultTimeout(10000);
  const errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.href.startsWith(site)) {
      const file = path.resolve(dist, url.pathname.slice("/browser/".length) || "index.html");
      if (file.startsWith(dist + path.sep)) return route.fulfill({ path: file });
    }
    return route.abort();
  });

  // Hold every initial request for this track, including any replacement after layout.
  const pending = Promise.withResolvers();
  await page.route("**/hg38/rmsk16.bb*", async route => {
    await pending.promise;
    return route.abort();
  });
  await page.goto(site + "?genome=hg38&position=chr17:7660000-7690000");
  // Force a classic scrollbar even when the host uses overlay scrollbars.
  await page.addStyleTag({ content: "::-webkit-scrollbar { width: 17px; }" });
  const tracks = page.locator("[data-eg-scroll-root]");
  const workspace = page.locator(".eg-workspace");
  const button = name => page.getByRole("button", { name, exact: true });
  const overflow = () => workspace.evaluate(el => el.scrollHeight > el.clientHeight);
  const snapshot = () => tracks.evaluate(el => ({
    width: el.clientWidth,
    offset: el.scrollLeft,
    top: el.getBoundingClientRect().top,
  }));
  await tracks.waitFor();
  await button("Decline").click();
  const repeat = tracks.locator("[data-eg-track-row]").filter({ hasText: "RepeatMasker" });
  const spinner = repeat.locator(".eg-track-spinner");
  // This view has no metadata columns. Only the legend reduces the visible plot width.
  const checkCentered = async loading => {
    // As region details arrive, React can replace the spinner's wrapper.
    // Read geometry and motion together. A detached spinner has an empty computed style.
    const view = await page.waitForFunction(({ id, loading }) => {
      const row = document.querySelector(`[data-eg-track-row="${CSS.escape(id)}"]`);
      if (row?.getAttribute("aria-busy") !== String(loading)) return;
      const status = row.querySelector("[data-eg-track-status]");
      const first = status?.querySelector(loading ? ".eg-track-spinner" : '[role="status"]');
      const last = loading ? first : status?.querySelector("a");
      const root = row.closest("[data-eg-scroll-root]")?.getBoundingClientRect();
      const start = first?.getBoundingClientRect();
      const end = last?.getBoundingClientRect();
      if (!root?.width || !start?.width || !end?.width) return;
      const center = root.left + (root.width + Number(row.dataset.egLegendWidth)) / 2;
      return {
        center, actual: (start.left + end.right) / 2,
        animation: loading ? getComputedStyle(first).animationName : null,
      };
    }, { id: await repeat.getAttribute("data-eg-track-row"), loading });
    const { center, actual, animation } = await view.jsonValue();
    await view.dispose();
    assert.ok(Math.abs(actual - center) <= 2, `Expected track status at ${center}, got ${actual}`);
    return animation;
  };
  const checkError = async () => {
    await repeat.getByRole("link", { name: "CORS setup" }).waitFor();
    await checkCentered(false);
  };
  try {
    await spinner.waitFor();
    await checkCentered(true);
    assert.equal(await repeat.getAttribute("aria-busy"), "true");
    assert.equal(await repeat.locator('[data-slot="skeleton"]').count(), 0);
    assert.doesNotMatch(await repeat.innerText(), /Loading View|Getting Data/);
    await page.emulateMedia({ reducedMotion: "reduce" });
    assert.equal(await checkCentered(true), "none");
    await page.emulateMedia({ reducedMotion: null });
    // A slow track must not gate a tool switch or restore the previous tool.
    const tools = page.locator(".eg-view-tools");
    for (const name of ["Zoom", "Highlight"]) {
      await tools.getByRole("button", { name, exact: true }).click();
      await tracks.locator(`[data-eg-selection-area="${name}"]`).waitFor();
      assert.equal(await repeat.getAttribute("aria-busy"), "true");
    }
  } finally {
    pending.resolve();
  }
  await spinner.waitFor({ state: "detached" });
  await tracks.locator('[data-eg-selection-area="Highlight"]').waitFor();
  await button("Drag").click();
  assert.equal(await repeat.getAttribute("aria-busy"), "false");
  await page.waitForLoadState("networkidle");
  await checkError();
  const terms = page.locator(".browser-footer a", { hasText: "Terms" });
  assert.ok(await terms.isVisible());
  assert.equal(await terms.getAttribute("href"), "https://github.com/twlab/eg3/blob/main/LICENSE.txt");
  assert.equal(await terms.getAttribute("target"), "_blank");
  assert.equal(await terms.getAttribute("rel"), "noopener noreferrer");
  // Make the page just short enough to require scrolling with both controls.
  const height = await page.locator(".browser-footer").evaluate(el =>
    Math.floor(el.getBoundingClientRect().bottom) - 10);
  await page.setViewportSize({ width, height });
  await button("Settings").click();
  await page.waitForTimeout(350); // Allow the 150 ms width debounce to settle.
  const initial = await snapshot();
  assert.ok(initial.offset > 0 && await overflow());
  const original = await tracks.elementHandle();
  const requests = [];
  page.on("request", request => requests.push(request.url()));

  for (const name of ["Show navigator", "Show toolbar"]) {
    const toggle = page.getByRole("switch", { name, exact: true });
    for (const visible of [false, true]) {
      await toggle.click();
      await page.waitForTimeout(350);
      assert.equal(await toggle.getAttribute("aria-checked"), String(visible));
      assert.equal(await overflow(), visible);
      const current = await snapshot();
      assert.equal(current.width, initial.width, name + " changed track width");
      assert.equal(current.offset, initial.offset, name + " moved the horizontal position");
      assert.equal(current.top < initial.top, !visible);
      assert.ok(await original.evaluate(el => el.isConnected), name + " remounted tracks");
    }
  }
  assert.deepEqual(requests, []);

  // Genuine label and viewport width changes must still reach the renderer.
  const labels = page.getByLabel("Track label width in pixels");
  await labels.fill(String(Number(await labels.inputValue()) + 10));
  await labels.press("Enter");
  await page.waitForFunction(offset =>
    document.querySelector("[data-eg-scroll-root]").scrollLeft < offset, initial.offset);
  await page.setViewportSize({ width: width + 80, height });
  await page.waitForFunction(expected =>
    document.querySelector("[data-eg-scroll-root]").clientWidth === expected, initial.width + 80);
  await checkError();

  // The rendered legend should adapt to the pane without rewriting the
  // user's preference. Include the classic scrollbar in this narrow view.
  await labels.fill("320");
  await labels.press("Enter");
  const wideLabel = tracks.locator('[data-eg-legend-width="320"]').first();
  await wideLabel.waitFor();
  await button("Settings").click();
  await page.setViewportSize({ width: 320, height: 568 });
  await tracks.locator('[data-eg-legend-width="80"]').first().waitFor();
  assert.ok(Number(await repeat.getAttribute("data-eg-plot-width")) >= 180);
  assert.ok((await tracks.boundingBox()).width <= 320);
  await page.setViewportSize({ width, height });
  await wideLabel.waitFor();
  await button("Settings").click();
  assert.equal(await labels.inputValue(), "320");

  // The same site in a cross-origin iframe keeps its menus and tracks, without the footer.
  const host = "https://host.example.test/";
  await page.route(host, route => route.fulfill({
    contentType: "text/html",
    body: `<iframe width="1100" height="650" src="${site}?genome=hg38&amp;position=chr17:7660000-7690000"></iframe>`,
  }));
  await page.goto(host);
  const frame = page.frameLocator("iframe");
  await frame.locator("[data-eg-scroll-root]").waitFor();
  await frame.getByRole("button", { name: "Settings", exact: true }).waitFor();
  assert.equal(await frame.locator(".browser-footer").count(), 0);
  assert.deepEqual(errors, []);
  console.log("Settings toggles preserve track layout and requests. Label and viewport resizing passed.");
} finally {
  await browser.close();
}
