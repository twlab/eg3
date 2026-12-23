// Exercise the downloads exactly as a host site would. All data requests are intercepted.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";
import { build } from "esbuild";
import { build as buildVite } from "vite";
import { unzipSync } from "fflate";
import { checkGenomeEmbeds } from "./check-embed-genomes.mjs";
import { chromium } from "playwright-core";

const downloads = "docs/static/downloads/embed/";
const { version } = JSON.parse(await readFile("eg-browser/embed/package.json"));
const site = await mkdtemp(path.resolve(process.env.EG3_TEST_PARENT ?? "dist", "test-"));
const pkg = path.join(site, "node_modules/@twlab/eg");
const archive = path.resolve(downloads, `twlab-eg-${version}.tgz`);
// Install like a host application. The JavaScript entry needs no peer
// dependencies and the tarball must install with the network disabled.
await writeFile(path.join(site, "package.json"), '{"private":true,"type":"module"}');
execFileSync("npm", ["install", "--offline", "--ignore-scripts", "--no-audit", "--no-fund",
  "--cache", path.join(site, ".npm-cache"), "--no-package-lock", archive], { cwd: site });
const manifest = JSON.parse(await readFile(path.join(pkg, "package.json")));
assert.equal(manifest.name, "@twlab/eg");
assert.equal(manifest.version, version);
assert.ok(!manifest.private && !manifest.scripts);
assert.equal(manifest.publishConfig.access, "public");
// The standalone site's graph panel and its worker have no host-package entry.
for (const file of await readdir(pkg, { recursive: true })) {
  assert.doesNotMatch(path.basename(file), /^(?:PangenomePanel-|sqlite3-|micb-kir3dl1\.gbz-)/,
    "Unexpected standalone graph asset in @twlab/eg: " + file);
}
for (const peer of ["react", "react-dom"]) {
  assert.equal(manifest.peerDependenciesMeta[peer].optional, true);
}
// Compile the copy-and-paste JavaScript example with a common bundler target.
// This also checks that the standalone import has no external dependencies.
const readme = await readFile(path.join(pkg, "README.md"), "utf8");
const example = readme.match(/^```js\n([\s\S]+?)\n```/m)?.[1];
assert.ok(example, "Missing JavaScript quick start");
const standalone = await build({
  stdin: { contents: example, resolveDir: site }, bundle: true, write: false,
  format: "esm", target: "es2020", metafile: true,
});
assert.deepEqual(Object.keys(standalone.metafile.inputs).map(file => path.basename(file)).sort(),
  ["<stdin>", "embed.js"]);
// Inspect each Basic import independently, including the lazy React runtime.
for (const [entry, expected] of [
  ["embed", ["embed-basic.js"]],
  ["viewer", ["client.js", "viewer-basic-runtime.js", "viewer-basic.js"]],
]) {
  const basic = await build({
    stdin: { contents: `export * from "@twlab/eg/${entry}/basic";`, resolveDir: site },
    external: entry === "viewer" ? ["react", "react-dom"] : [],
    bundle: true, write: false, format: "esm", target: "es2020", metafile: true,
  });
  assert.deepEqual(Object.keys(basic.metafile.inputs).map(file => path.basename(file)).sort(),
    ["<stdin>", ...expected]);
}
const zip = unzipSync(await readFile(downloads + "eg3-embed.zip"));
assert.ok(zip["index.html"] && zip["gencode-v50-hg38.json"] && zip["iframe.html"]);
const credits = Buffer.from(zip["THIRD_PARTY_NOTICES.txt"]).toString();
assert.match(credits, /^react@\d/m);
assert.match(credits, /^bbi-js\//m);
for (const name of ["embed.js", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]) {
  assert.deepEqual(Buffer.from(zip[name]), await readFile(path.join(pkg, name)));
}

const basicZip = unzipSync(await readFile(downloads + "eg3-embed-basic.zip"));
for (const name of ["embed.js", "embed.d.ts", "api.d.ts", "index.html", "gencode-v50-hg38.json",
  "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]) {
  const member = name === "embed.js" ? "embed-basic.js" : name;
  assert.deepEqual(Buffer.from(basicZip[name]), await readFile(path.join(pkg, member)));
}
assert.match(Buffer.from(basicZip["README.md"]).toString(), /Basic viewer/);

await writeFile(path.join(site, "host.tsx"), `
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { GenomeHub } from "@twlab/eg/browser";
import { GenomeViewer } from "@twlab/eg/viewer";
import { createBrowser } from "@twlab/eg/embed";
import { GenomeViewer as BasicViewer } from "@twlab/eg/viewer/basic";
import { createBrowser as createBasic } from "@twlab/eg/embed/basic";
import "@twlab/eg/style.css";
import { openGenomeProject } from "@twlab/eg/project";
import type { ViewerOptions } from "@twlab/eg/embed";
const root = createRoot(document.querySelector("main")!);
const tracks = [{type:"ruler",name:"Ruler"}];
const customGenome = {id:"tiny",chromosomes:[{name:"chr1",length:9000}],defaultRegion:"chr1:11-3500"};
const mixed = {genomeName:"tiny",customGenome,tracks:[...tracks,{
  type:"dynamic",name:"Time course",
  tracks:["Before","After"].map(name => ({type:"bigwig",name,url:"https://blocked.invalid/"+name+".bw"})),
}]};
root.render(<StrictMode>
  <GenomeHub genomeName="hg38" tracks={tracks} viewRegion="chr17:7660000-7690000" height={300} />
  <GenomeHub genomeName="mm10" tracks={tracks} viewRegion="chr1:2000000-2030000" height={300} showDisclosure />
  <GenomeViewer genomeName="tiny" customGenome={customGenome} />
</StrictMode>);
const basicRoot = createRoot(document.querySelector("#basic-react")!);
basicRoot.render(<StrictMode><BasicViewer {...mixed} /></StrictMode>);
async function start() {
  const basic = await createBasic(document.getElementById("basic-js")!, mixed);
  Object.assign(window,{unmountBasic: () => { basic.destroy(); basicRoot.unmount(); }});
  const host = document.querySelector("aside")!;
  interface HostOptions extends ViewerOptions { heading?: string; }
  const options: HostOptions = {genomeName:"tiny",customGenome};
  const first = await createBrowser(host,options);
  first.destroy();
  const viewer = await createBrowser(host,{...options,tracks:[...tracks,{type:"geneAnnotation",name:"features"}]});
  first.destroy();
  viewer.on("regionChange", view => document.title = view.viewRegion);
  Object.assign(window,{viewer});
}
Object.assign(window, {
  async openGenomes(genomeUrl: string, zip: File) {
    const host = document.querySelector("aside")!;
    const local = await openGenomeProject(zip);
    const remote = await createBrowser(host, { genomeUrl, viewRegion: "ctgB:1-5" });
    const localJS = await createBasic(document.querySelector<HTMLElement>("#basic-js")!, local);
    const localRoot = createRoot(document.querySelector("#basic-react")!);
    const render = (source: "remote" | "local") => localRoot.render(
      <StrictMode>{source === "remote" ? <BasicViewer genomeUrl={genomeUrl} /> : <BasicViewer {...local} />}</StrictMode>);
    render("local");
    Object.assign(window, { remote, localJS, render,
      closeGenomes() { remote.destroy(); localJS.destroy(); localRoot.unmount(); }
    });
    return remote.getSequence();
  }
});
void start();
`);
const tsc = createRequire(path.resolve("eg-browser/package.json")).resolve("typescript/bin/tsc");
execFileSync("node", [tsc, "--strict", "--noEmit", "--skipLibCheck", "--noUncheckedSideEffectImports",
  "--jsx", "react-jsx", "--module", "esnext", "--target", "es2020", "--moduleResolution", "bundler",
  path.join(site, "host.tsx")], { stdio: "inherit" });
await writeFile(path.join(site, "ssr.mjs"), `
import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { GenomeViewer, GenomeHub } from "@twlab/eg";
import { createBrowser } from "@twlab/eg/embed";
import { GenomeViewer as BasicViewer } from "@twlab/eg/viewer/basic";
import { createBrowser as createBasic } from "@twlab/eg/embed/basic";
import { openGenomeProject } from "@twlab/eg/project";
if (typeof openGenomeProject !== "function") throw Error("Missing project entry");
for (const C of [GenomeViewer, GenomeHub, BasicViewer]) renderToString(createElement(C,{genomeName:"hg38"}));
if (typeof createBrowser !== "function" || typeof createBasic !== "function") throw Error("Missing JavaScript entry");
`);
execFileSync("node", [path.join(site, "ssr.mjs")], { stdio: "inherit" });

// A Vite consumer also resolves Worker URLs in dependencies. A package can
// pass the esbuild check and still refer to a worker in the host's public/.
await buildVite({
  root: site, configFile: false, envFile: false, base: "./", logLevel: "error",
  esbuild: { jsx: "automatic" },
  build: { write: false, minify: false, rollupOptions: { input: path.join(site, "host.tsx") } },
});

const result = await build({
  absWorkingDir: site, entryPoints: ["host.tsx"], bundle: true, write: false,
  format: "esm", jsx: "automatic", outfile: "host.js", define: { "process.env.NODE_ENV": '"development"' },
});
const files = new Map(result.outputFiles.map(f => ["/" + path.basename(f.path), Buffer.from(f.contents)]));
const chrome = process.env.CHROME_PATH;
const browser = await chromium.launch(chrome ? { executablePath: chrome } : { channel: "chrome" });
try {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15000);
  const errors = [];
  page.on("pageerror", e => { console.error(e.message); errors.push(e.message); });
  await page.route("**/*", route => {
    const { hostname, pathname } = new URL(route.request().url());
    if (hostname === "localhost") {
      if (pathname === "/") return route.fulfill({ contentType: "text/html", body: `<!doctype html>
        <link rel="stylesheet" href="/host.css"><h1>Outside</h1><main></main><aside></aside>
        <div id="basic-js"></div><div id="basic-react"></div>
        <script type="module" src="/host.js"></script>` });
      if (files.has(pathname)) return route.fulfill({
        contentType: pathname.endsWith(".css") ? "text/css" : "text/javascript", body: files.get(pathname),
      });
    }
    if (hostname === "lambda.epigenomegateway.org" && pathname.endsWith("/genes/features/queryRegion")) {
      return route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: [{
        name: "Marker", id: "TX", chrom: "chr1", strand: "+", txStart: 400, txEnd: 650,
        cdsStart: 450, cdsEnd: 620, exonStarts: "400", exonEnds: "650",
      }] });
    }
    if (hostname === "washu-track-host.s3.amazonaws.com" &&
        pathname === "/public/eg3/genomes/hg38/collections/encode-chip.json") {
      return route.fulfill({ headers: { "access-control-allow-origin": "*" }, json: {
        genome: "hg38", category: "chip", rows: [
          ["ENCFF000AAA", "K562", "ChIP-seq", "H3K27ac", "1", "1_1", "signal", "bigWig",
            "Lab", "ENCSR214UZE", "2020/07/23/d37ff369-d331-400c-9e2a-200841f1bb2c"],
        ],
      } });
    }
    if (hostname === "catalog.example.test") return route.fallback();
    if (hostname === "tracks.invalid") return route.abort();
    errors.push("Unexpected request to " + hostname);
    return route.abort();
  });
  await page.goto("http://localhost:5111/");
  const rulers = page.locator("main .eg-browser");
  await rulers.first().getByText("7670K", { exact: true }).first().waitFor();
  await rulers.last().getByText("2010K", { exact: true }).first().waitFor();
  assert.deepEqual(await page.locator(".region-button").allTextContents(), ["chr17:7660000-7690000", "chr1:2000000-2030000"]);
  assert.equal(await rulers.first().evaluate(el => el.clientHeight), 300);
  assert.equal(await rulers.first().locator(".browser-footer").count(), 0);
  const terms = rulers.last().locator(".browser-footer a", { hasText: "Terms" });
  assert.equal(await terms.getAttribute("href"), "https://github.com/twlab/eg3/blob/main/LICENSE.txt");
  assert.equal(await terms.getAttribute("target"), "_blank");
  assert.equal(await page.locator("h1").evaluate(el => getComputedStyle(el).fontSize), "32px");
  await page.locator("main .wuepgg-viewer svg").first().waitFor();
  // The host window is desktop-sized, but this embedded browser is narrow.
  const small = rulers.first();
  await small.evaluate(el => { el.style.width = "650px"; });
  await small.getByTitle("Menu", { exact: true }).click();
  await small.getByRole("button", { name: "Tracks", exact: true }).click();
  await small.getByRole("button", { name: "Remote Tracks" }).click();
  await small.getByLabel("File URL", { exact: true }).waitFor();
  const hostBounds = await small.boundingBox();
  const menuBounds = await small.locator(".eg-panel").boundingBox();
  assert.ok(menuBounds.x >= hostBounds.x && menuBounds.x + menuBounds.width <= hostBounds.x + hostBounds.width);
  assert.ok(menuBounds.y >= hostBounds.y && menuBounds.y + menuBounds.height <= hostBounds.y + hostBounds.height);
  assert.equal(await small.getByRole("button", { name: "Dock right" }).count(), 0);
  await small.getByRole("button", { name: "Close", exact: true }).click();
  await small.locator(".eg-panel").waitFor({ state: "hidden" });
  // Verify that the embedded browser starts its own collection reader.
  await small.getByTitle("Menu", { exact: true }).click();
  await small.getByRole("button", { name: "Tracks", exact: true }).click();
  await small.getByRole("button", { name: "ENCODE", exact: true }).click();
  await small.getByRole("checkbox", { name: "ENCFF000AAA" }).waitFor();
  await small.getByRole("button", { name: "Close", exact: true }).click();
  const panel = page.locator("aside");
  await panel.getByText("Marker", { exact: true }).first().waitFor();
  const bounds = await panel.locator("svg").evaluateAll(nodes => nodes
    .map(node => node.getBoundingClientRect()).filter(r => r.width > 200).map(r => [r.x, r.width]));
  assert.ok(bounds.length >= 2);
  assert.deepEqual(bounds.at(-1), bounds[0], "Ruler and annotation must have identical plot bounds");
  const marker = panel.getByText("Marker", { exact: true }).first();
  const popup = panel.getByRole("dialog", { name: "Marker details" });
  await marker.click();
  await popup.getByText("chr1:401-650", { exact: true }).waitFor();
  assert.equal(await popup.getByRole("button", { name: /^Copy / }).count(), 3);
  assert.equal(await popup.evaluate(el => getComputedStyle(el).backgroundColor), "rgb(255, 255, 255)");
  await page.keyboard.press("Escape");
  await popup.waitFor({ state: "hidden" });
  await panel.getByRole("button", { name: "Zoom in" }).click();
  assert.equal(await page.title(), "chr1:884-2628");
  await page.evaluate(() => window.viewer.setRegion("chr1:1000-3000"));
  const firstTick = panel.locator("svg text.svg-text-bg").first();
  await firstTick.waitFor();
  assert.ok(await firstTick.evaluate(node => node.getBoundingClientRect().left >=
    node.ownerSVGElement.getBoundingClientRect().left - 1), "Ruler must not clip leading digits");
  await page.evaluate(() => window.viewer.setTracks([{ type: "bigwig", url: "https://tracks.invalid/track.bw?demo=1" }]));
  await panel.getByRole("button", { name: "Retry" }).waitFor();
  await page.evaluate(() => window.viewer.destroy());
  assert.equal(await panel.locator(".wuepgg-viewer").count(), 0);
  // Requests to blocked.invalid would be recorded as unexpected by the route above.
  for (const id of ["#basic-js", "#basic-react"]) {
    const basic = page.locator(id);
    await basic.getByText(/this track needs the full browser/i).waitFor();
    await basic.locator("svg text.svg-text-bg").first().waitFor();
    await basic.getByRole("button", { name: "Zoom in" }).click();
    await basic.locator('input[name="region"][value="chr1:884-2628"]').waitFor();
  }
  await page.evaluate(() => window.unmountBasic());
  assert.equal(await page.locator(":is(#basic-js, #basic-react) .wuepgg-viewer").count(), 0);
  await checkGenomeEmbeds(page, zip);
  assert.deepEqual(errors, []);
  console.log("Passed packed standard and Basic React, JavaScript, types, SSR, isolation, alignment, failure and teardown checks.");
} finally {
  await browser.close();
}
