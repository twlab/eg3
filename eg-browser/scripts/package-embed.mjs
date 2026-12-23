// Rebuild from this checkout. No registry login, credentials or publish step.
import { execFileSync } from "node:child_process";
import { cp, mkdir, mkdtemp, readFile, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { gzipSync } from "node:zlib";
import { build } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { transform } from "esbuild";
import postcss from "postcss";
import { zipSync } from "fflate";
import { genomeValidator } from "./genomeValidator.mjs";
import { checkLodash } from "./checkLodash.mjs";
import { pdfExportOnly } from "./pdfExportOnly.mjs";
import { writeEmbedDownloads } from "../../scripts/embed-downloads.mjs";
import { createNotices } from "./embed-notices.mjs";

const basicOnly = process.argv.includes("--basic");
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
const defines = {
  global: "globalThis",
  "process.env.NODE_ENV": JSON.stringify("production"),
  "process.env": "{}",
  __BUILD_VERSION__: JSON.stringify(manifest.version),
  __EG3_BASIC__: "false",
  // Exclude the standalone graph import at build time, including @twlab/eg/browser.
  __EG3_GRAPH_PANEL__: "false",
};

// Check the actual Rollup graph, including inline workers, before minification.
function viewerPlugins(basic) {
  return [notices.plugin, checkLodash(), genomeValidator(notices), basic && {
    name: "check-basic-viewer",
    renderChunk(_, chunk) {
      for (const id of Object.keys(chunk.modules)) {
        if (/\/(?:pixi\.js|@pixi|3dmol)\//i.test(id.replaceAll("\\", "/"))) {
          this.error("Unexpected renderer in the basic viewer: " + id);
        }
      }
    },
  }];
}

async function viewer({ standalone, basic = false }) {
  // GenomeViewer receives its assembly explicitly. Shared session utilities also
  // reference the synchronous picker, which would pull every genome into the entry.
  const result = await build({
    root, configFile: false, publicDir: false, envFile: false, logLevel: "error",
    define: { ...defines, __EG3_BASIC__: JSON.stringify(basic) },
    resolve: { alias: { "@": path.join(root, "src") } },
    worker: { plugins: () => viewerPlugins(basic) },
    plugins: [...viewerPlugins(basic), react(), {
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
  const name = (basic ? "Basic " : "") + (standalone ? "Standalone" : "React");
  if (basic && /pixi\.js|pixijs|3dmol/i.test(js.code)) {
    throw new Error(name + " viewer still references PixiJS or 3Dmol");
  }
  console.log(`${name} viewer: ${bytes} bytes gzip`);
  const budget = basic ? 512 * 1024 : 1_000_000;
  if (bytes > budget) throw new Error(name + " viewer exceeds its gzip budget of " + budget + " bytes");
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

async function projectReader(stage) {
  // Separate entry, including its worker. Ordinary viewers never import the ZIP reader.
  await build({
    root, configFile: false, publicDir: false, envFile: false, logLevel: "error",
    define: defines, resolve: { alias: { "@": path.join(root, "src") } },
    worker: { plugins: () => viewerPlugins(true) },
    plugins: viewerPlugins(true),
    build: {
      outDir: stage, emptyOutDir: false,
      lib: { entry: path.join(example, "project.ts"), formats: ["es"], fileName: () => "project.js" },
    },
  });
  const bytes = gzipSync(await readFile(path.join(stage, "project.js"))).byteLength;
  console.log("Optional project reader:", bytes, "bytes gzip");
}

async function fullBrowser(stage) {
  await build({
    root, configFile: false, publicDir: false, envFile: false, logLevel: "error",
    worker: { plugins: () => [notices.plugin, checkLodash()] },
    plugins: [notices.plugin, genomeValidator(notices), checkLodash(), pdfExportOnly(), react(), tailwindcss()], define: defines,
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
  await writeFile(css, scopeStyles(await readFile(css, "utf8")));
}

async function packageBasic(standalone) {
  const archive = zipSync({
    "embed.js": Buffer.from(standalone),
    "embed.d.ts": await readFile(path.join(example, "embed.d.ts")),
    "api.d.ts": await readFile(path.join(source, "api.ts")),
    "index.html": await readFile(path.join(example, "index.html")),
    "gencode-v50-hg38.json": await readFile(hub),
    "README.md": await readFile(path.join(example, "README-basic.md")),
    "LICENSE.txt": await readFile(path.resolve(root, "../LICENSE.txt")),
    "THIRD_PARTY_NOTICES.txt": Buffer.from(await notices.text()),
  }, { mtime: new Date(2000, 0, 1) });
  await writeFile(path.join(output, "eg3-embed-basic.zip"), archive);
  console.log(`Verified basic viewer without PixiJS or 3Dmol. Wrote dist/eg3-embed-basic.zip (${archive.byteLength} bytes).`);
}

async function packageDownloads() {
  await mkdir(downloads, { recursive: true });
  // A clean staging directory prevents old hashed chunks from entering a new tarball.
  const stage = await mkdtemp(path.join(output, "twlab-eg-"));
  // Standalone modules include React. The React entries use the host peers
  // and lazy-load only the requested runtime after hydration.
  for (const basic of [false, true]) {
    const suffix = basic ? "-basic" : "";
    await writeFile(path.join(stage, `embed${suffix}.js`), await viewer({ standalone: true, basic }));
    await writeFile(path.join(stage, `viewer${suffix}-runtime.js`), await viewer({ standalone: false, basic }));
  }
  await projectReader(stage);
  await fullBrowser(stage);
  // Keep the checkout private. Only the clean directory containing the built
  // runtime, typings and license files can become a public npm package.
  if (manifest.name !== "@twlab/eg" || manifest.private !== true) {
    throw new Error("Expected the private @twlab/eg source manifest");
  }
  delete manifest.private;
  await writeFile(path.join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
  await writeFile(path.join(stage, "THIRD_PARTY_NOTICES.txt"), await notices.text());
  for (const file of [
    "index.js", "client.js", "viewer.js", "viewer-basic.js", "embed.d.ts", "viewer.d.ts", "index.d.ts",
    "browser.d.ts", "style.d.ts", "README.md", "index.html", "iframe.html", "project.d.ts", "project.html",
  ]) await cp(path.join(example, file), path.join(stage, file));
  await cp(path.resolve(root, "../LICENSE.txt"), path.join(stage, "LICENSE.txt"));
  await cp(path.join(source, "api.ts"), path.join(stage, "api.d.ts"));
  await cp(hub, path.join(stage, "gencode-v50-hg38.json"));
  await cp(path.resolve(root, "../docs/docs/use-the-browser/img/demo-genes.eg3.zip"), path.join(stage, "demo-genes.eg3.zip"));

  await writeEmbedDownloads(downloads, name => readFile(path.join(stage, name)));
  const packed = JSON.parse(execFileSync("npm", ["pack", "--cache", path.join(output, ".npm-cache"), "--ignore-scripts", "--json", "--pack-destination", downloads], {
    cwd: stage, encoding: "utf8",
  }));
  const [archive] = packed;
  if (archive.name !== manifest.name || archive.version !== manifest.version ||
      archive.filename !== `twlab-eg-${manifest.version}.tgz`) {
    throw new Error("Unexpected npm archive name or version");
  }
  console.log("Ready in", downloads, archive.filename);
}

if (basicOnly) await packageBasic(await viewer({ standalone: true, basic: true }));
else await packageDownloads();
