// Rebuild from this checkout. No registry login, credentials or publish step.
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { transform } from "esbuild";
import postcss from "postcss";
import { zipSync } from "fflate";
import { createNotices } from "./embed-notices.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const source = path.resolve(root, "../eg-tracks/src/embed");
const downloads = path.resolve(root, "../docs/static/downloads/embed");
const example = path.resolve(root, "embed");
const hub = path.resolve(downloads, "../refbed/gencode-v50-hg38.json");
const manifest = JSON.parse(await readFile(path.join(example, "package.json")));
const notices = createNotices();
const peers = [/^react(\/.*)?$/, /^react-dom(\/.*)?$/];

const output = path.resolve(root, "../dist");
await mkdir(output, { recursive: true });
await mkdir(downloads, { recursive: true });
// A clean staging directory prevents old hashed chunks from entering a new tarball.
const stage = await mkdtemp(path.join(output, "twlab-eg-"));
const defines = {
  global: "globalThis",
  "process.env.NODE_ENV": JSON.stringify("production"),
  "process.env": "{}",
  __BUILD_VERSION__: JSON.stringify(manifest.version),
};

async function viewer(standalone) {
  // GenomeViewer receives its assembly explicitly. Shared session utilities also
  // reference the synchronous picker, which would pull every genome into the entry.
  const result = await build({
    root, configFile: false, publicDir: false, envFile: false, logLevel: "error",
    define: defines,
    worker: { plugins: () => [notices.plugin] },
    plugins: [notices.plugin, react(), {
      name: "external-assembly", enforce: "pre",
      resolveId(id) { if (id.endsWith("/genomes/allGenomes")) return "\0embed-catalog"; },
      load(id) {
        if (id === "\0embed-catalog") return "export function getGenomeConfig() { return null; }";
      },
    }],
    build: {
      write: false, minify: false, lib: {
        entry: path.join(source, standalone ? "standalone.tsx" : "Viewer.tsx"),
        formats: [standalone ? "iife" : "es"], name: "WashU",
      },
      rollupOptions: {
        external: standalone ? [] : peers,
        output: { inlineDynamicImports: true },
      },
    },
  });
  const files = (Array.isArray(result) ? result[0] : result).output;
  const chunks = files.filter(item => item.type === "chunk");
  const css = files.find(item => item.fileName.endsWith(".css"));
  if (!css || chunks.length !== 1 || (standalone && chunks[0].imports.length)) {
    throw new Error("Expected a single viewer module and its internal styles");
  }
  // Initialize DOM-dependent dependencies once, on the first mount. This keeps
  // the single-file ES module importable on servers without window/document.
  const code = standalone ? `
    let runtime;
    export async function createBrowser(element, options) {
      if (typeof document === "undefined") throw new Error("Mount the browser on the client.");
      if (!runtime) {
        ${chunks[0].code}
        runtime = WashU;
      }
      return runtime.createBrowser(element, options);
    }` : chunks[0].code;
  const js = await transform(code, {
    format: "esm", target: "es2020", minify: true, legalComments: "eof",
    define: { __WUEPGG_CSS__: JSON.stringify(String(css.source).replaceAll(":root", ":host")) },
  });
  const bytes = gzipSync(js.code).byteLength;
  console.log(`${standalone ? "Standalone" : "React"} viewer: ${bytes} bytes gzip`);
  if (bytes > 1_000_000) throw new Error("The viewer exceeds its 1 MB gzip budget");
  return js.code;
}

// Prefix full-browser rules after Tailwind has emitted its resets and utilities.
// Leave keyframes and nested CSS rules alone. They inherit their parent's scope.
function scopeStyles(css) {
  const sheet = postcss.parse(css);
  sheet.walkRules(rule => {
    for (let p = rule.parent; p; p = p.parent) {
      if (p.type === "rule" || /keyframes$/.test(p.name)) return;
    }
    rule.selectors = rule.selectors.map(selector =>
      /^(?:html|body|:root|:host)(?=$|[\s:.>])/.test(selector)
        ? selector.replace(/^(?:html|body|:root|:host)/, ".wuepgg-browser")
        : ":where(.wuepgg-browser) " + selector);
  });
  return sheet.toString();
}

async function fullBrowser() {
  await build({
    root, configFile: false, publicDir: false, envFile: false, logLevel: "error",
    worker: { plugins: () => [notices.plugin] },
    plugins: [notices.plugin, react(), tailwindcss()], define: defines,
    resolve: { alias: { "@": path.join(root, "src") } },
    build: {
      outDir: stage, emptyOutDir: false,
      lib: {
        entry: path.join(example, "browser.js"), formats: ["es"],
        fileName: () => "browser.js", cssFileName: "style",
      },
      rollupOptions: { external: peers },
    },
  });
  const css = path.join(stage, "style.css");
  // The layout library uses unprocessed relative PNG paths in its stylesheet.
  const resolve = createRequire(path.resolve(source, "package.json")).resolve;
  let content = scopeStyles(await readFile(css, "utf8"));
  for (const name of ["more", "maximize", "restore"]) {
    const png = await readFile(resolve(`flexlayout-react/images/${name}.png`));
    content = content.replaceAll(`./images/${name}.png`, `data:image/png;base64,${png.toString("base64")}`);
  }
  await writeFile(css, content);
}

const standalone = await viewer(true);
await writeFile(path.join(stage, "embed.js"), standalone);
await writeFile(path.join(stage, "viewer-runtime.js"), await viewer(false));
await fullBrowser();
// Keep the checkout private. Only the clean directory containing the built
// runtime, typings and license files can become a public npm package.
if (manifest.name !== "@twlab/eg" || manifest.private !== true) {
  throw new Error("Expected the private @twlab/eg source manifest");
}
delete manifest.private;
await writeFile(path.join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
await writeFile(path.join(stage, "THIRD_PARTY_NOTICES.txt"), await notices.text());
for (const file of [
  "index.js", "client.js", "viewer.js", "embed.d.ts", "viewer.d.ts", "index.d.ts",
  "browser.d.ts", "style.d.ts", "README.md", "index.html", "iframe.html",
]) await cp(path.join(example, file), path.join(stage, file));
await cp(path.resolve(root, "../LICENSE.txt"), path.join(stage, "LICENSE.txt"));
await cp(path.join(source, "api.ts"), path.join(stage, "api.d.ts"));
await cp(hub, path.join(stage, "gencode-v50-hg38.json"));

const files = {};
for (const name of ["index.html", "iframe.html", "embed.js", "gencode-v50-hg38.json", "README.md", "LICENSE.txt", "THIRD_PARTY_NOTICES.txt"]) {
  files[name] = await readFile(path.join(stage, name));
  await writeFile(path.join(downloads, name), files[name]);
}
await writeFile(path.join(downloads, "eg3-embed.zip"), zipSync(files));
const packed = JSON.parse(execFileSync("npm", ["pack", "--cache", path.join(output, ".npm-cache"), "--ignore-scripts", "--json", "--pack-destination", downloads], {
  cwd: stage, encoding: "utf8",
}));
const [archive] = packed;
if (archive.name !== manifest.name || archive.version !== manifest.version ||
    archive.filename !== `twlab-eg-${manifest.version}.tgz`) {
  throw new Error("Unexpected npm archive name or version");
}
console.log("Ready in", downloads, archive.filename);
