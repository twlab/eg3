import { afterEach, expect, it, vi } from "vitest";
import Chromosome from "../models/Chromosome";
import Genome from "../models/Genome";
import { lookupSnp, snpTarget } from "./variation";

const genome = new Genome("mm39", [new Chromosome("chr1", 100), new Chromosome("chrM", 20)]);
const mouse = { genome, snpSearch: { species: "mus_musculus", assembly: "GRCm39" } };
const signal = new AbortController().signal;
const mapping = (seq: string, start: number, end = start, assembly = "GRCm39") =>
  ({ seq_region_name: seq, start, end, assembly_name: assembly, strand: 1, allele_string: "A/T" });

afterEach(() => { vi.unstubAllGlobals(); });

it("never sends the query without a valid assembly opt-in", async () => {
  const request = vi.fn();
  vi.stubGlobal("fetch", request);
  for (const snpSearch of [undefined, false as const, { species: "../human", assembly: "GRCm39" }]) {
    await expect(lookupSnp({ genome, snpSearch }, "rs1", signal)).rejects.toThrow(/unavailable/);
  }
  await expect(lookupSnp(mouse, "rs1?other", signal)).rejects.toThrow(/variant ID/);
  expect(request).not.toHaveBeenCalled();
});

it("queries an opted-in species and jumps to exact single bases, including mitochondrial insertions", async () => {
  const request = vi.fn(async () => Response.json({
    mappings: [mapping("1", 1), mapping("chr1", 100), mapping("MT", 11, 10)],
  }));
  vi.stubGlobal("fetch", request);
  const { mappings } = await lookupSnp(mouse, " rs1 ", signal);
  expect(request).toHaveBeenCalledWith(
    "https://rest.ensembl.org/variation/mus_musculus/rs1?content-type=application/json",
    expect.objectContaining({ signal, credentials: "omit" }),
  );
  const nav = genome.makeNavContext();
  const targets = mappings.map(hit => snpTarget(nav, hit));
  expect(targets).toEqual(["chr1:1-1", "chr1:100-100", "chrM:10-10"]);
  // The first 100 bases of this navigation context belong to chr1.
  expect(nav.parse(targets[2]!)).toMatchObject({ start: 109, end: 110 });
});

it("rejects mappings from other assemblies, unknown chromosomes or invalid spans", async () => {
  vi.stubGlobal("fetch", async () => Response.json({ mappings: [
    mapping("1", 10, 10, "GRCm38"), mapping("2", 1), mapping("1", 0),
    mapping("1", 90, 101), mapping("1", 8, 6), mapping("1", 1.5, 2),
  ] }));
  await expect(lookupSnp(mouse, "rs1", signal)).rejects.toThrow(/No matching location/);
});
