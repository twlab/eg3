import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { gzipSync } from "node:zlib";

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

  for (const scenario of ["picker", "site", "incompatible", "mirror"]) {
    const page = await browser.newPage({ serviceWorkers: "block" });
    const errors = [], files = [], scripts = [], requests = [];
    page.on("pageerror", e => errors.push(e.message));
    page.setDefaultTimeout(10000);
    await page.route("**/*", route => {
      const url = route.request().url();
      if (url === site + "config.json") {
        return route.fulfill({ json: scenario === "mirror" ? {} : { genomeCatalogUrl: catalog + "index.json" } });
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
    });

    try {
      await page.goto(site + (scenario === "picker" ? "" : "?genome=hg38"));
      if (scenario === "picker") {
        await page.getByLabel("Search for a genome", { exact: true }).waitFor();
        assert.ok(!scripts.some(file => file.includes("track-container")));
      } else {
        await page.locator(".TrackLegend-wrap").first().waitFor();
        const position = await page.locator(".region-button").innerText();
        assert.equal(position.includes("chr1:11234-21234"), scenario === "site", position);
      }
      assert.ok(!scripts.some(file => /3Dmol-min|G3dViewer|ThreedmolContainer|DynamicRenderers|DynamicRecord|InteractionPanel|gifenc|mediabunny/.test(file)));
      const early = scripts.map(file => path.basename(file)).filter(name =>
        /^(TracksTab|AppsTab|ShareTab|hicSource|VcfSource|OpenGenomeProject|project\.worker)-/.test(name));
      assert.deepEqual(early, [], "Defer panel and data readers until requested");
      assert.deepEqual(files, ["mirror", "incompatible"].includes(scenario) ? [hg38] : []);
      assert.deepEqual(requests, scenario === "mirror" ? [] :
        scenario === "picker" ? ["index.json"] : ["index.json", "hg38.json"]);
      assert.deepEqual(errors, []);
      const gzipBytes = [...new Set(scripts)].reduce((total, file) => total + gzipSync(readFileSync(file)).length, 0);
      const bytes = scripts.reduce((total, file) => total + statSync(file).size, 0);
      console.log(`Startup (${scenario}): ${bytes} JS bytes (${gzipBytes} gzip), ${files.length} fallback assemblies`);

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
      await page.close();
    }
  }
}
