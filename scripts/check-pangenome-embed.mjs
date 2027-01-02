// Exercise only the distributable files. The host has React, no EG3 app or catalog.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { unzipSync } from "fflate";
import { chromium } from "playwright-core";
import { build } from "vite";

const root = await mkdtemp(path.resolve(process.env.EG3_TEST_PARENT ?? "dist", "test-pangenome-"));
const { version } = JSON.parse(await readFile("eg-browser/pangenome-embed/package.json"));
const archive = path.resolve("dist/twlab-eg-pangenome-" + version + ".tgz");
await writeFile(path.join(root, "package.json"), '{"private":true,"type":"module"}');
execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
  "--cache", path.join(root, ".npm-cache"), "--no-package-lock", archive], { cwd: root });
const pkg = path.join(root, "node_modules/@twlab/eg-pangenome");
const manifest = JSON.parse(await readFile(path.join(pkg, "package.json")));
assert.equal(manifest.name, "@twlab/eg-pangenome");
assert.equal(manifest.version, version);

// Both entry points must be safe to import on a server without a DOM or Worker.
await writeFile(path.join(root, "ssr.mjs"), `
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { createPangenome } from "@twlab/eg-pangenome";
import { PangenomeViewer } from "@twlab/eg-pangenome/react";
if (typeof createPangenome !== "function") throw Error("Missing JavaScript API");
renderToString(createElement(PangenomeViewer, { view: { mode: "tube" } }));
`);
execFileSync(process.execPath, [path.join(root, "ssr.mjs")], { stdio: "inherit" });

const html = `<!doctype html><meta charset="utf-8">
  <style>.eg-pg-chart { display: none !important } main,aside { width: 620px }</style>
  <span id="outside" class="eg-graph-button">Host page</span>
  <main></main><aside></aside><div id="invalid"></div>`;
await writeFile(path.join(root, "index.html"), html + '<script type="module" src="./host.tsx"></script>');
await writeFile(path.join(root, "host.tsx"), `
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { createPangenome } from "@twlab/eg-pangenome";
import { PangenomeViewer } from "@twlab/eg-pangenome/react";
const changes: string[] = [], reactChanges: string[] = [], errors: string[] = [];
const viewer = createPangenome(document.querySelector("main")!, {
  onChange: view => changes.push(view.position + "/" + view.mode),
  onError: error => errors.push(String(error)),
});
const root = createRoot(document.querySelector("aside")!);
function render(replace = false) {
  root.render(<StrictMode><PangenomeViewer className="wrap" style={{ maxWidth: 550 }}
    view={replace ? { position: "chr19:54821001-54824200", lanes: ["HG00621#1"], mode: "tube" }
      : { mode: "linear" }}
    onChange={view => reactChanges.push(view.mode)}
    onError={error => errors.push(String(error))} /></StrictMode>);
}
render();
Object.assign(window, { viewer, createPangenome, changes, reactChanges, errors,
  changeRegion: () => viewer.setRegion("chr6:31502801-31504400"),
  changeView: () => viewer.setView({ ...viewer.getView(), lanes: ["HG00438#2"], mode: "tube" }),
  replace: () => render(true), unmount: () => root.unmount(),
});
`);
const tsc = createRequire(path.resolve("eg-browser/package.json")).resolve("typescript/bin/tsc");
execFileSync(process.execPath, [tsc, "--strict", "--noEmit", "--skipLibCheck", "--jsx", "react-jsx",
  "--module", "esnext", "--target", "es2020", "--moduleResolution", "bundler", path.join(root, "host.tsx")],
  { stdio: "inherit" });

// Vite resolves package worker URLs again when building a consumer app.
const result = await build({ root, configFile: false, envFile: false, base: "./", logLevel: "error",
  esbuild: { jsx: "automatic" }, build: { write: false, minify: false } });
const files = new Map();
for (const item of result.output) {
  files.set("/npm/" + item.fileName, Buffer.from(item.type === "chunk" ? item.code : item.source));
}
// A plain HTML site should also work under a subdirectory, without a bundler.
const zip = unzipSync(await readFile("dist/eg3-pangenome.zip"));
for (const name of ["index.js", "index.d.ts", "react.js", "react.d.ts", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]) {
  assert.ok(Buffer.from(zip[name]).equals(await readFile(path.join(pkg, name))), "ZIP and package differ for " + name);
}
for (const [name, bytes] of Object.entries(zip)) files.set("/zip/" + name, Buffer.from(bytes));
files.set("/zip/host.html", Buffer.from(html + `<script type="module">
  import { createPangenome } from "./index.js";
  window.viewer = createPangenome(document.querySelector("main"));
</script>`));

const pages = ["/npm/index.html", "/zip/host.html", "/zip/index.html"];
if (process.argv.includes("--linked")) {
  // Exercise the public coordinate API of both compiled viewers. A stand-in
  // assembly keeps this independent of the availability of the live catalog.
  const downloads = "docs/build/downloads/";
  const basic = unzipSync(await readFile(downloads + "embed/eg3-embed-basic.zip"));
  assert.doesNotMatch(Buffer.from(basic["embed.js"]).toString(), /hprc-2\.1|pathindex\.db|micb-kir3dl1/);
  for (const [file, original] of [["eg-pangenome.tgz", archive], ["eg3-pangenome.zip", "dist/eg3-pangenome.zip"]]) {
    assert.ok((await readFile(downloads + "eg-pangenome/" + file)).equals(await readFile(original)));
  }
  files.set("/zip/basic.js", Buffer.from(basic["embed.js"]));
  files.set("/zip/linked.html", Buffer.from(`<!doctype html><main></main><aside></aside><script type="module">
    import { createBrowser } from "./basic.js";
    import { createPangenome } from "./index.js";
    const tracks = await createBrowser(document.querySelector("main"), {
      genomeName: "hg38", viewRegion: "chr6:31502001-31505200", tracks: [{type: "ruler", name: "Ruler"}],
      customGenome: {id: "hg38", defaultRegion: "chr6:31502001-31505200",
        chromosomes: [{name: "chr6", length: 170805979}, {name: "chr19", length: 58617616}]}
    });
    const graph = createPangenome(document.querySelector("aside"), {
      position: tracks.getView().viewRegion, onChange: ({ position }) => tracks.setRegion(position)
    });
    await graph.ready;
    let moves = 0;
    const stop = tracks.on("regionChange", ({ viewRegion }) => { moves++; graph.setRegion(viewRegion); });
    window.pair = { graph, tracks, stop, moves: () => moves };
  </script>`));
  pages.push("/zip/linked.html");
}

async function checkExample(page) {
  const main = page.locator("main");
  await main.getByText("24787096–24790294", { exact: true }).waitFor();
  await main.getByText("24915964–24919165", { exact: true }).waitFor();
  const view = await page.evaluate(async () => {
    await window.viewer.ready;
    return window.viewer.getView();
  });
  assert.equal(view.graph, "example-1");
  assert.equal(view.assembly, "hg38");
  assert.equal(view.position, "chr6:31502001-31505200");
  assert.equal(view.mode, "linear");
  assert.deepEqual(view.lanes, ["HG00438#1", "HG00438#2"]);
  assert.ok(await main.locator(".eg-pg-chart").evaluate(el =>
    el.getRootNode() instanceof ShadowRoot && getComputedStyle(el).display === "grid"));
  assert.equal(await page.locator("#outside").evaluate(el => getComputedStyle(el).display), "inline");
}

async function checkPackage(page) {
  const js = page.locator("main");
  const react = page.locator("aside .wrap");
  await react.getByText("24787096–24790294", { exact: true }).waitFor();
  assert.equal(await react.evaluate(el => el.style.maxWidth), "550px");
  assert.ok(page.workers().length >= 2, "Expected independent graph readers");
  await js.getByRole("button", { name: "Variants", exact: true }).click();
  await js.locator(".eg-pg-signal circle").first().waitFor();
  await page.waitForFunction(() => window.changes.includes("chr6:31502001-31505200/variants"));
  assert.equal(await react.getByRole("button", { name: "Linear", exact: true }).getAttribute("aria-pressed"), "true");
  await page.evaluate(() => window.changeRegion());
  await js.getByText("31502801–31504400", { exact: true }).waitFor();
  await page.waitForFunction(() => window.changes.includes("chr6:31502801-31504400/variants"));
  await page.evaluate(() => window.changeView());
  await js.locator(".eg-pg-tube").waitFor();
  const labels = await js.locator(".eg-pg-name strong").allTextContents();
  assert.deepEqual(labels.slice(1), ["HG00438#2"]);
  const link = new URL(await page.evaluate(() => window.viewer.getLink()));
  assert.equal(link.origin + link.pathname, "https://epigenomegateway.wustl.edu/browser/");
  assert.equal(link.searchParams.get("genome"), "hg38");
  assert.equal(link.searchParams.get("position"), "chr6:31502801-31504400");
  assert.match(link.hash, /^#pangenome=1\./);
  const shared = JSON.parse(Buffer.from(link.hash.split(".")[1], "base64url"));
  assert.equal(shared.mode, "tube");
  assert.deepEqual(shared.lanes, ["HG00438#2"]);

  await react.getByRole("button", { name: "Sequence", exact: true }).click();
  await page.waitForFunction(() => window.reactChanges.includes("sequence"));
  await page.evaluate(() => window.replace());
  await react.getByText("54821001–54824200", { exact: true }).waitFor();
  await react.locator(".eg-pg-tube").waitFor();
  assert.equal(await react.getByLabel("Haplotype 1").inputValue(), "HG00621#1");
  assert.equal(await react.getByLabel("Haplotype 2").inputValue(), "");
  await page.evaluate(() => window.unmount());
  await react.waitFor({ state: "detached" });
  assert.equal((await page.evaluate(() => window.viewer.getView())).position, "chr6:31502801-31504400");
  await js.getByRole("button", { name: "Linear", exact: true }).click();
  await js.locator(".eg-pg-signal svg").first().waitFor();
  assert.deepEqual(await page.evaluate(() => window.errors), []);

  // Invalid sources are rejected synchronously. A plausible path name can
  // only be rejected once the bundled graph has opened in its worker.
  assert.ok(await page.evaluate(() => {
    try {
      window.createPangenome(document.querySelector("#invalid"), { graph: "https://untrusted.test" });
      return false;
    } catch { return true; }
  }));
  const failure = await page.evaluate(async () => {
    const errors = [];
    const viewer = window.createPangenome(document.querySelector("#invalid"), {
      lanes: ["HG99999#1"], onError: error => errors.push(String(error)),
    });
    try {
      await viewer.ready;
      return false;
    } catch (error) {
      return error instanceof Error && errors.length === 1;
    } finally { viewer.destroy(); }
  });
  assert.ok(failure, "Unknown lane should reject ready and notify onError once");
}

const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });
try {
  const origin = "http://localhost:5111";
  const errors = [];
  for (const url of pages) {
    const context = await browser.newContext({ serviceWorkers: "block" });
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    page.on("pageerror", e => { console.error(e.message); errors.push(e.message); });
    await context.route("**/*", route => {
      const target = new URL(route.request().url());
      const body = target.origin === origin && files.get(target.pathname);
      if (!body) {
        errors.push("Unexpected request to " + target.href);
        return route.abort();
      }
      const types = { ".html": "text/html", ".js": "text/javascript", ".wasm": "application/wasm", ".css": "text/css" };
      return route.fulfill({ body, contentType: types[path.extname(target.pathname)] ?? "application/octet-stream" });
    });
    await page.goto(origin + url);
    if (url === "/zip/linked.html") {
      await page.waitForFunction(() => window.pair);
      await page.getByRole("button", { name: "KIR3DL1", exact: true }).click();
      await page.waitForFunction(() => window.pair.tracks.getView().viewRegion === "chr19:54821001-54824200");
      await page.evaluate(() => window.pair.tracks.setRegion("chr6:31502801-31504400"));
      await page.waitForFunction(() => window.pair.graph.getView().position === "chr6:31502801-31504400");
      await page.locator(".eg-pg-signal svg").first().waitFor();
      assert.equal(await page.evaluate(() => window.pair.moves()), 2);
      await page.evaluate(() => { window.pair.stop(); window.pair.tracks.destroy(); window.pair.graph.destroy(); });
      assert.deepEqual(errors, []);
      await context.close();
      continue;
    }
    if (url === "/zip/index.html") {
      await page.setViewportSize({ width: 390, height: 780 });
      await page.locator(".eg-pg-tube").first().waitFor();
      assert.ok(await page.evaluate(() => document.body.scrollWidth <= window.innerWidth));
      await page.getByRole("button", { name: "KIR3DL1", exact: true }).click();
      await page.locator("#position").filter({ hasText: "chr19:54821001-54824200" }).waitFor();
      await page.getByLabel("Reference interval").fill("chr6:0-900");
      await page.getByRole("button", { name: "Go", exact: true }).click();
      await page.getByRole("alert").filter({ hasText: "position within" }).waitFor();
      assert.equal(await page.locator("#position").innerText(), "chr19:54821001-54824200");
      await page.getByRole("button", { name: "Reset comparison" }).click();
      await page.locator("#position").filter({ hasText: "chr6:31502001-31505200" }).waitFor();
      assert.deepEqual(errors, []);
      await context.close();
      continue;
    }
    await checkExample(page);
    if (url.startsWith("/npm/")) await checkPackage(page);
    await page.evaluate(() => { window.viewer.destroy(); window.viewer.destroy(); });
    await page.locator(".eg-pg-chart").waitFor({ state: "detached" });
    // Check teardown before closing the page, which would mask worker leaks.
    await Promise.all(page.workers().map(worker => once(worker, "close", { signal: AbortSignal.timeout(5000) })));
    assert.deepEqual(errors, []);
    await context.close();
  }
  console.log("Pangenome package and ZIP passed offline rendering, types, SSR, navigation, isolation, errors and teardown.");
} finally {
  await browser.close();
}
