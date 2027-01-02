import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import path from "path";
import { version as release } from "./package.json";
import { genomeValidator } from "./scripts/genomeValidator.mjs";
import { checkLodash } from "./scripts/checkLodash.mjs";
import { pdfExportOnly } from "./scripts/pdfExportOnly.mjs";
import { retryChunks } from "./scripts/retryChunks.mjs";
import { genomeAssets } from "./scripts/genomeAssets";

import tailwindcss from "@tailwindcss/vite";

const buildVersion = Date.now().toString();

// Existing tabs compare the build ID in version. Mirrors can also check the
// release and edition without downloading the viewer or selecting a genome.
function versionFile(basic: boolean): Plugin {
  return {
    name: "emit-version-file",
    apply: "build",
    generateBundle() {
      this.emitFile({
        type: "asset",
        fileName: "version.json",
        source: JSON.stringify({ version: buildVersion, release, edition: basic ? "basic" : "full" }),
      });
    },
  };
}

// Packages and Node-based tests retain the synchronous genome API.
const standalone = !process.env.VITEST;

export default defineConfig(({ mode }) => ({
  plugins: [
    react(), tailwindcss(), versionFile(mode === "basic"), genomeValidator(),
    checkLodash(), pdfExportOnly(), retryChunks(), standalone && genomeAssets(),
  ],
  // Resolve SQLite’s WASM URL relative to its module worker.
  optimizeDeps: { exclude: ["@sqlite.org/sqlite-wasm"] },
  // Inspect the actual worker bundle, including transitive dependencies.
  worker: {
    format: "es",
    plugins: () => [checkLodash(), {
      name: "check-worker-readers",
      renderChunk(_, chunk) {
        for (const [id, module] of Object.entries(chunk.modules)) {
          if (module.renderedLength && /\/(?:hic-straw|@gmod\/vcf)\//.test(id.replaceAll("\\", "/"))) {
            this.error("Main-thread reader bundled in a worker: " + id);
          }
        }
      },
    }],
  },
  define: {
    __EG3_GRAPH_PANEL__: JSON.stringify(mode !== "basic"),
    __EG3_BASIC__: JSON.stringify(mode === "basic"),
    global: "globalThis",
    "process.env": "{}",
    __BUILD_VERSION__: JSON.stringify(buildVersion),
  },
  resolve: {
    alias: [
      { find: "@", replacement: path.resolve(__dirname, "./src") },
      ...(standalone ? [{
        // The site imports the renderer separately when a genome opens.
        find: /^wuepgg3-track$/,
        replacement: path.resolve(__dirname, "../eg-tracks/src/core.ts"),
      }, {
        find: /^.*\/genomes\/allGenomes$/,
        replacement: path.resolve(__dirname, "../eg-tracks/src/models/genomes/genomeRegistry.ts"),
      }] : []),
    ],
  },
  base: "/browser/",
}));
