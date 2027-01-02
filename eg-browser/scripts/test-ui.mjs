// Run from the repository root. Local and CI checks use the same commands.
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync, readFileSync } from "node:fs";
import { describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

// Start long groups first. Each child launches an isolated Chrome profile.
// Benchmark and scrolling measurements deliberately run outside this pool.
const suites = new Map([
  ["genomes", ["check-panels.mjs", "genomes"]],
  ["tools", ["check-tools.mjs"]],
  ["examples", ["genome-examples/check-browser.mjs"]],
  ["pangenome", ["check-panels.mjs", "pangenome"]],
  ["panels", ["check-panels.mjs", "panels"]],
  ["plots", ["check-app-plots.mjs"]],
  ["dynamic", ["check-dynamic.mjs"]],
  ["settings", ["check-settings.mjs"]],
  ["linked-views", ["check-linked-views.mjs"]],
  ["startup", ["check-panels.mjs", "startup"]],
  ["rgbpeak", ["check-rgbpeak.mjs", "--full"]],
  ["indexed-annotations", ["check-indexed-annotations.mjs", "--full"]],
  ["hic", ["check-hic.mjs"]],
  ["vcf", ["check-vcf.mjs"]],
  ["interactions", ["check-interactions.mjs"]],
]);

const help = `Usage: yarn test:ui [suite ... | all] [--reuse]
Suites: ${[...suites.keys()].join(", ")}
Default: build Full and test startup, assembly selection and keyboard navigation.
--reuse uses the existing Full build without compiling your latest edits.
Chrome is required. Set CHROME_PATH for a nonstandard location.
For plots, indexed-annotations and vcf, set PYTHON to a Python 3 with pysam.`;

export function plan(args) {
  const { values, positionals } = parseArgs({
    args,
    allowPositionals: true,
    options: {
      reuse: { type: "boolean" },
      list: { type: "boolean" },
      help: { type: "boolean", short: "h" },
    },
  });
  if (values.help || values.list) return null;
  if (positionals.includes("all") && positionals.length > 1) {
    throw new Error('Use "all" on its own or name individual UI suites.');
  }
  const names = positionals[0] === "all"
    ? suites.keys()
    : new Set(positionals.length ? positionals : ["startup"]);
  const checks = Array.from(names, name => {
    if (!suites.has(name)) throw new Error(`Unknown UI suite "${name}". Run yarn test:ui --list.`);
    const [script, ...flags] = suites.get(name);
    return { name, args: ["scripts/" + script, ...flags] };
  });
  return { checks, reuse: !!values.reuse };
}

async function run(args) {
  const child = spawn(process.execPath, args, { stdio: "inherit" });
  const [code, signal] = await once(child, "close");
  assert.equal(code, 0, `node ${args.join(" ")} exited with ${signal || code}`);
}

function checkExamples() {
  const examples = JSON.parse(readFileSync("scripts/genome-examples/examples.json", "utf8"));
  for (const { id } of examples) {
    const base = "docs/static/downloads/genomes/" + id;
    if (!existsSync(base + ".eg3.zip") || !existsSync(base + "-inputs.zip")) {
      throw new Error("Missing genome examples. Run node scripts/genome-examples/build.mjs first.");
    }
  }
}

async function main(args) {
  const selection = plan(args);
  if (!selection) return console.log(help);
  const { checks, reuse } = selection;
  if (!reuse) {
    const { build } = await import("vite");
    await build({ root: "eg-browser", logLevel: "warn" });
  }
  let edition;
  try {
    edition = JSON.parse(readFileSync("eg-browser/dist/version.json", "utf8")).edition;
  } catch {
    // Missing and malformed version files both need a fresh build.
  }
  if (edition !== "full" || !existsSync("eg-browser/dist/index.html")) {
    throw new Error("Full build missing or invalid. Run yarn test:ui without --reuse.");
  }
  if (checks.some(check => check.name === "examples")) {
    if (reuse) checkExamples();
    else await run(["scripts/genome-examples/build.mjs"]);
  }
  if (reuse) console.log("Reusing eg-browser/dist. Source changes since the last build are excluded.");
  describe("Full browser", { concurrency: 2 }, () => {
    for (const check of checks) {
      it(check.name, async () => {
        console.log("Running", check.name, "– rerun with yarn test:ui --reuse", check.name);
        await run(check.args);
      });
    }
  });
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
