// Build local artifacts only. No login, registry lookup or publication.
import { execFileSync } from "node:child_process";
import { copyFile, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { gzipSync } from "node:zlib";
import react from "@vitejs/plugin-react";
import { transform } from "esbuild";
import { zipSync } from "fflate";
import { build } from "vite";
import { checkLodash } from "./checkLodash.mjs";
import { createNotices } from "./embed-notices.mjs";
import { pdfExportOnly } from "./pdfExportOnly.mjs";

const root = fileURLToPath(new URL("../", import.meta.url));
const entry = path.join(root, "pangenome-embed");
const graph = path.join(root, "src/components/pangenome");
const output = path.resolve(root, "../dist");
const read = file => readFile(file, "utf8");
const manifest = JSON.parse(await read(path.join(entry, "package.json")));
if (manifest.name !== "@twlab/eg-pangenome" || manifest.private !== true) {
  throw new Error("Expected the private pangenome source manifest");
}

// Ship bounds for the two reference assemblies without the browser catalog.
async function lengths(file) {
  const source = await read(path.resolve(root, "../eg-tracks/src/models/genomes", file));
  const result = Object.fromEntries(
    [...source.matchAll(/^\s*new Chromosome\("([^"]+)", (\d+)\)/gm)]
      .map(([, name, length]) => [name, Number(length)]),
  );
  if (Object.keys(result).length !== 25 || !result.chr6 || !result.chr19) {
    throw new Error("Check reference lengths in " + file);
  }
  return result;
}

// SQLite's npm wrapper ships an Apache-2.0 identifier without its text.
// Use the same standard terms from the installed TypeScript distribution.
const require = createRequire(import.meta.url);
const notices = createNotices({
  "Apache-2.0": (await read(require.resolve("typescript/LICENSE.txt"))).replaceAll("\r\n", "\n").trim(),
});
let sqliteNotice;
const sqliteEngine = {
  name: "pangenome-sqlite-engine",
  enforce: "pre",
  transform(code, id) {
    if (!id.replaceAll("\\", "/").endsWith("/@sqlite.org/sqlite-wasm/dist/index.mjs")) return;
    // The pinned wrapper also registers a deprecated Worker1 API globally.
    // It emits an extra URL-based worker even if only its default export is
    // imported. Keep the engine section and let Vite inline its WASM binary.
    const end = code.indexOf("//#region src/bin/sqlite3-worker1-promiser.mjs");
    sqliteNotice = code.match(/\/\* @preserve[\s\S]*?\*\//)?.[0];
    if (!sqliteNotice || end < 0 || !code.slice(0, end).includes("var sqlite3_bundler_friendly_default =")) {
      this.error("SQLite wrapper changed. Check its engine export and license.");
    }
    return code.slice(0, end) + "\nexport default sqlite3_bundler_friendly_default;";
  },
};

const result = await build({
  root, configFile: false, envFile: false, publicDir: false, logLevel: "error",
  define: {
    global: "globalThis", "process.env.NODE_ENV": JSON.stringify("production"), "process.env": "{}",
    __PG_REFERENCE_LENGTHS__: JSON.stringify({
      hg38: await lengths("hg38/hg38.js"),
      "t2t-chm13-v2.0": await lengths("t2t-chm13-v2.0/chm13v2.js"),
    }),
  },
  resolve: { alias: [
    { find: /^@\/lib\/genomeCatalog$/, replacement: path.join(entry, "catalog.ts") },
    { find: "@", replacement: path.join(root, "src") },
  ] },
  worker: { format: "es", plugins: () => [sqliteEngine, notices.plugin, checkLodash()] },
  plugins: [react(), notices.plugin, checkLodash(), pdfExportOnly(), {
    name: "inline-graph-worker",
    enforce: "pre",
    resolveId(id, importer) {
      if (id === "./worker?worker" && importer === path.join(graph, "gbz/client.ts")) {
        return path.join(graph, "gbz/worker.ts?worker&inline");
      }
    },
  }],
  build: {
    write: false,
    lib: { entry: path.join(entry, "viewer.tsx"), name: "WashUPangenome", formats: ["iife"] },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
const files = (Array.isArray(result) ? result[0] : result).output;
const chunk = files.find(file => file.type === "chunk");
const css = files.find(file => file.fileName.endsWith(".css"));
const sample = await readFile(path.join(graph, "example/micb-kir3dl1.gbz.db"));
if (files.length !== 2 || !chunk || !css || chunk.imports.length || chunk.dynamicImports.length ||
    !sqliteNotice || !chunk.code.includes("data:application/wasm;base64,") ||
    !chunk.code.includes(sample.toString("base64")) || !chunk.code.includes("__PANGENOME_CSS__")) {
  throw new Error("Expected a self-contained viewer with styles, worker, SQLite WASM and example graph");
}

// Initialize React and the inline worker lazily on the first client mount.
// A server can import the package without window, document, Worker or Blob.
const { code } = await transform(`
  let runtime;
  export function createPangenome(...args) {
    if (typeof document === "undefined") throw new Error("Mount the pangenome viewer on the client.");
    if (!runtime) {
      ${chunk.code}
      runtime = WashUPangenome;
    }
    return runtime.createPangenome(...args);
  }
`, {
  format: "esm", target: "es2020", minify: true, legalComments: "eof",
  define: { __PANGENOME_CSS__: JSON.stringify(String(css.source)) },
});

const codec = await read(path.join(graph, "gbz/codec.ts"));
const gbzNotice = codec.match(/^\/\*![\s\S]*?\*\//)?.[0];
if (!gbzNotice?.includes("MIT License")) throw new Error("Missing GBZ port notice");
const credits = [
  await notices.text(),
  "SQLite WASM wrapper modified to omit the deprecated Worker1 API.",
  sqliteNotice, gbzNotice,
  await read(path.join(graph, "example/README.md")),
  await read(path.join(graph, "example/LICENSE.txt")),
].join("\n\n");

const archive = {
  "index.js": Buffer.from(code),
  "LICENSE.txt": await readFile(path.resolve(root, "../LICENSE.txt")),
  "THIRD_PARTY_NOTICES.txt": Buffer.from(credits),
};
for (const name of ["README.md", "index.html", "index.d.ts", "react.js", "react.d.ts"]) {
  archive[name] = await readFile(path.join(entry, name));
}

// A fresh staging directory prevents stale chunks entering the tarball.
await mkdir(output, { recursive: true });
const stage = await mkdtemp(path.join(output, "pangenome-"));
for (const [name, contents] of Object.entries(archive)) await writeFile(path.join(stage, name), contents);
delete manifest.private;
await writeFile(path.join(stage, "package.json"), JSON.stringify(manifest, null, 2) + "\n");
const [packed] = JSON.parse(execFileSync("npm", [
  "pack", "--offline", "--ignore-scripts", "--json", "--pack-destination", output,
  "--cache", path.join(output, ".npm-cache"),
], { cwd: stage, encoding: "utf8" }));
if (packed.filename !== `twlab-eg-pangenome-${manifest.version}.tgz` ||
    packed.files.length !== Object.keys(archive).length + 1) throw new Error("Unexpected pangenome npm archive");
await rm(stage, { recursive: true });
const zip = zipSync(archive, { mtime: new Date(2000, 0, 1) });
await writeFile(path.join(output, "eg3-pangenome.zip"), zip);
if (process.argv.includes("--guide")) {
  const guide = path.resolve(root, "../docs/static/downloads/eg-pangenome");
  await mkdir(guide, { recursive: true });
  for (const [name, contents] of Object.entries(archive)) await writeFile(path.join(guide, name), contents);
  await writeFile(path.join(guide, "eg3-pangenome.zip"), zip);
  await copyFile(path.join(output, packed.filename), path.join(guide, "eg-pangenome.tgz"));
}
console.log(`Pangenome: ${gzipSync(code).byteLength} bytes gzip. Wrote dist/${packed.filename} and dist/eg3-pangenome.zip`);
