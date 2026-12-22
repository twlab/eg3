// Run after either guide build. Use the actual module files to check whether
// the site can offer a viewer, independently of the component's version check.
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright-core";

const root = fileURLToPath(new URL("../../docs/build/", import.meta.url));
const examples = JSON.parse(readFileSync(new URL("./examples.json", import.meta.url)));
const interactive = existsSync(root + "downloads/embed/project.js");
const origin = "https://eg3.example.test";
const path = "/use-the-browser/real-genomes";
const executablePath = process.env.CHROME_PATH;
const browser = await chromium.launch(executablePath ? { executablePath } : { channel: "chrome" });
try {
  const page = await browser.newPage({ viewport: { width: 1440, height: 960 }, serviceWorkers: "block" });
  const downloads = [], errors = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.route("**/*", route => {
    const url = new URL(route.request().url());
    if (url.origin !== origin) return route.abort();
    if (url.pathname.startsWith("/downloads/")) downloads.push(url.pathname);
    const name = url.pathname === path ? path + ".html" : url.pathname;
    const file = resolve(root, "." + decodeURIComponent(name));
    if (!file.startsWith(resolve(root) + sep) || !existsSync(file)) return route.abort();
    return route.fulfill({ path: file });
  });
  await page.goto(origin + path, { waitUntil: "networkidle" });
  assert.deepEqual(downloads, [], "No viewer or project should load on page arrival");
  for (const example of examples) {
    const section = page.getByRole("region", { name: example.title });
    const button = name => section.getByRole("button", { name, exact: true });
    for (const suffix of [".eg3.zip", "-inputs.zip"]) {
      const href = "/downloads/genomes/" + example.id + suffix;
      assert.ok(existsSync(root + href));
      assert.equal(await section.locator('a[download][href="' + href + '"]').count(), 1);
    }
    for (const text of [example.region, example.geneId, example.dnaRegion, example.dna]) {
      assert.ok((await page.locator("article").innerText()).includes(text), text);
    }
    assert.equal(await button("Explore here").count(), Number(interactive));
    if (!interactive) continue;
    await button("Explore here").click();
    const region = section.getByLabel("Genomic region");
    assert.equal(await region.inputValue(), example.region);
    await button("Show 40 bases").click();
    await section.locator("output").filter({ hasText: example.dna }).waitFor();
    assert.equal(await region.inputValue(), example.dnaRegion);
    await button("Reset view").click();
    await section.locator("output").waitFor({ state: "detached" });
    assert.equal(await region.inputValue(), example.region);
    await button("Close viewer").click();
    await region.waitFor({ state: "detached" });
  }
  assert.deepEqual(errors, []);
  console.log("Verified both examples in the", interactive ? "interactive guide" : "download-only guide");
} finally {
  await browser.close();
}
