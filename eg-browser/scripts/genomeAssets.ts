import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Plugin } from "vite";

const digest = (text: string) => createHash("sha256").update(text).digest("hex");

// Use the same round-tripped definitions as the GenomeHub CLI. This is an
// offline build step, including for mirrors without a hosted catalog.
export function genomeAssets(): Plugin {
  const files = new Map<string, string>();
  return {
    name: "bundled-genome-assets",
    config() {
      const root = mkdtempSync(path.join(tmpdir(), "eg3-assets-"));
      const output = path.join(root, "genomes");
      const manifest: Record<string, unknown> = Object.create(null);
      try {
        execFileSync(process.execPath, [
          path.resolve(__dirname, "../../scripts/genomehub.mjs"), "export", output,
        ], { stdio: ["ignore", "ignore", "inherit"] });
        for (const name of readdirSync(output)) {
          if (name === "index.json") continue;
          const genome = JSON.parse(readFileSync(path.join(output, name), "utf8"));
          const text = JSON.stringify(genome);
          const file = `assets/genomes/${genome.id}-${digest(text).slice(0, 16)}.json`;
          files.set(file, text);
          const chromosomes = new Map(genome.chromosomes.map(
            ({ name, length }: { name: string; length: number }) => [name, length],
          ));
          manifest[genome.id] = {
            file,
            chromosomes: digest(JSON.stringify([...chromosomes])),
            extraBands: Object.keys(genome.cytobands).filter(chr => !chromosomes.has(chr)),
            snpSearch: genome.snpSearch,
          };
        }
      } finally {
        rmSync(root, { recursive: true, force: true });
      }
      return { define: { __BUNDLED_GENOMES__: JSON.stringify(manifest) } };
    },
    configureServer(server) {
      server.middlewares.use(server.config.base, (req, res, next) => {
        const text = files.get(req.url?.split("?")[0].slice(1) ?? "");
        if (!text) return next();
        res.setHeader("Content-Type", "application/json");
        res.end(text);
      });
    },
    generateBundle() {
      for (const [fileName, source] of files) {
        this.emitFile({ type: "asset", fileName, source });
      }
    },
  };
}
