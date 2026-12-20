import { readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
import { normalizePath } from "vite";

// Use the same Ajv as eg-tracks. Other workspaces install older versions.
const tracks = new URL("../../eg-tracks/", import.meta.url);
const require = createRequire(new URL("package.json", tracks));
const folder = new URL("src/genome-hub/", tracks);
const target = normalizePath(fileURLToPath(new URL("validateGenomeStructure.ts", folder)));
const schemaPath = fileURLToPath(new URL("genomeDataSchema.json", folder));

export function genomeValidator(notices) {
  return {
    name: "precompile-genome-validator",
    apply: "build",
    load(id) {
      if (id !== target) return;
      this.addWatchFile(schemaPath);
      const Ajv = require("ajv");
      const standalone = require("ajv/dist/standalone");
      const schema = JSON.parse(readFileSync(schemaPath, "utf8"));
      const ajv = new Ajv({ allErrors: true, code: { source: true, esm: true } });
      const code = standalone(ajv, ajv.compile(schema));
      if (code.includes("require(")) this.error("Genome validator must be standalone");
      notices?.add(require.resolve("ajv"));
      return code;
    },
    generateBundle() {
      if (this.getModuleInfo(normalizePath(require.resolve("ajv")))) {
        this.error("The browser build unexpectedly includes the Ajv compiler");
      }
    },
  };
}
