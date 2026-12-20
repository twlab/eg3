import { fileURLToPath } from "node:url";
import { build } from "vite";
import { expect, it } from "vitest";
import source from "../../eg-tracks/src/genome-hub/validateGenomeStructure";
import { genomeValidator } from "./genomeValidator.mjs";

it("precompiles a self-contained validator with the same results and error details as source", async () => {
  const file = new URL("../../eg-tracks/src/genome-hub/validateGenomeStructure.ts", import.meta.url);
  const result = await build({
    configFile: false, publicDir: false, envFile: false, logLevel: "error",
    plugins: [genomeValidator()],
    build: { write: false, lib: { entry: fileURLToPath(file), formats: ["es"] } },
  });
  const code = (Array.isArray(result) ? result[0] : result).output[0].code;
  const url = "data:text/javascript;base64," + Buffer.from(code).toString("base64");
  const { default: built } = await import(/* @vite-ignore */ url);

  const valid = {
    id: "example", chromosomes: [{ name: "chr1", length: 200 }], defaultRegion: "chr1:1-200",
  };
  for (const input of [
    null, {}, [], valid,
    { ...valid, extra: "warning" },
    { ...valid, chromosomes: [{ name: "X", length: 0 }, {}], defaultTracks: [{}] },
    { ...valid, snpSearch: false },
    { ...valid, snpSearch: { species: "homo_sapiens", assembly: "GRCh38" } },
    { ...valid, snpSearch: { species: "invalid species", assembly: "../38" } },
    { ...valid, cytobands: { chr1: [{ chromEnd: -1, gieStain: "unknown" }] } },
    valid,
  ]) {
    expect(built(input)).toBe(source(input));
    expect(built.errors).toEqual(source.errors);
  }
});
