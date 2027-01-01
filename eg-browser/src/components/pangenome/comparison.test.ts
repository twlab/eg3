import { expect, it } from "vitest";
import { checkCoverage, coveredWindow, displayRegion, examplesFor, graphChoices, initialLanes, narrowerWindow } from "./comparison";
import { hprcPicker } from "./gbz/hprcPicker";
import { cpgExample, cpgExamples, hprcPreset, hprcSource, ptprn2Example } from "./hprc";

const bounds = { contig: "chr6", sample: "S", haplotype: 1, start: 10, end: 10000,
  fragments: [{ start: 10, end: 40 }, { start: 80, end: 10000 }] };
const at = (start: number, end: number) => ({ contig: "chr6", start, end });

it("narrows the failed interval without leaving its fragment or repeating the same request", () => {
  expect(narrowerWindow(at(175000, 325000))).toEqual(at(245000, 255000));
  expect(narrowerWindow(at(225000, 275000))).toEqual(at(245000, 255000));
  expect(narrowerWindow(at(245000, 255000))).toEqual(at(247500, 252500));
  expect(narrowerWindow(at(10, 15))).toEqual(at(11, 13));
  expect(narrowerWindow(at(0, 2))).toEqual(at(0, 1));
  expect(narrowerWindow(at(10, 11))).toBeUndefined();
});

it("distinguishes reference haplotypes and requires exact contig names", () => {
  const path = { sample: "S", contig: "chr6", haplotype: 1, isReference: true, fragments: 1 };
  const { refs } = graphChoices([path, { ...path, haplotype: 0 }, { ...path, contig: "6" }],
    new Map([["chr6", 10000]]));
  expect(refs.get("S#1")?.get("chr6")).toBe(path);
  expect(refs.get("S#0")?.get("chr6")?.haplotype).toBe(0);
  expect(refs.get("S#1")?.has("6")).toBe(false);
  expect(initialLanes(["HG1#1", "HG11#1", "HG1#2"])).toEqual(["HG1#1", "HG1#2"]);
  expect(initialLanes(["S#1", "T#2"])).toEqual(["S#1"]);
});

it("does not treat gaps, partial views or mismatched assemblies as mapped", () => {
  expect(checkCoverage(at(40, 80), bounds, 10000)).toMatch(/outside/);
  expect(checkCoverage(at(39, 81), bounds, 10000)).toMatch(/boundary/);
  expect(checkCoverage(at(10, 40), bounds, 10000)).toBeUndefined();
  expect(checkCoverage(at(80, 81), bounds, 9999)).toMatch(/assembly/);
  expect(checkCoverage(at(0, 150001), bounds, 160000)).toMatch(/Zoom/);
  expect(coveredWindow(bounds, at(42, 43))).toEqual(at(10, 40));
  expect(displayRegion(at(0, 1))).toBe("chr6:1-1");
});

it("offers built-in coordinates only for the corresponding reference", () => {
  expect(examplesFor("hg38", true)).toBeUndefined();
  expect(examplesFor("hg19", false)).toBeUndefined();
  expect(examplesFor("t2t-chm13-v2.0", false)?.sample).toBe("CHM13");
  expect(displayRegion(examplesFor("hg38", false)!.MICB)).toBe("chr6:31502001-31505200");
});

it("auto-links only a known HPRC graph with GRCh38 and both HG00438 paths", () => {
  const ref = { sample: "GRCh38", haplotype: 0, contig: "chr6", fragments: 1, isReference: true };
  const first = { ...ref, sample: "HG00438", haplotype: 1, isReference: false, contig: "CM089172.1" };
  const second = { ...first, haplotype: 2, contig: "CM089191.1" };
  const summary = { name: "Remote graph", haplotypes: [ref, second, first],
    sourceHash: "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd" };
  expect(hprcPreset(summary)).toEqual({ kind: "hprc", reference: "GRCh38#0", lanes: ["HG00438#1", "HG00438#2"] });
  expect(() => hprcPreset({ ...summary, sourceHash: summary.sourceHash.slice(0, 12) })).toThrow(/HPRC/);
  expect(() => hprcPreset({ ...summary, haplotypes: [ref, first] })).toThrow(/HPRC/);
  expect(() => hprcPreset({ ...summary, haplotypes: [{ ...ref, isReference: false }, first, second] })).toThrow(/HPRC/);
});

it("uses the abbreviated HPRC menu only for the pinned release", () => {
  const etag = '"c7d88717c83a48d41f55948fc5e79469"';
  const hash = "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd";
  const { indexUrl } = hprcSource;
  const rows = hprcPicker(indexUrl, etag, hash)!;
  const choices = graphChoices(rows, new Map([["chr6", 170805979], ["chr7", 159345973], ["chr5", 181538259]]));
  expect(choices.all).toHaveLength(464);
  expect(choices.refs.get("GRCh38#0")?.has("chr6")).toBe(true);
  expect(choices.refs.get("CHM13#0")?.has("chr6")).toBe(true);
  expect(choices.refs.get("GRCh38#0")?.has(ptprn2Example.locus.contig)).toBe(true);
  for (const { locus, lanes } of Object.values(cpgExamples)) {
    expect(choices.refs.get("GRCh38#0")?.has(locus.contig)).toBe(true);
    expect(choices.all).toEqual(expect.arrayContaining(lanes));
  }
  expect(hprcPicker(indexUrl, null, hash)).toBeUndefined();
  expect(hprcPicker(indexUrl, '"changed"', hash)).toBeUndefined();
  expect(hprcPicker(indexUrl, etag, "0".repeat(64))).toBeUndefined();
  expect(hprcPicker("https://example.org/other.db", etag, hash)).toBeUndefined();
});

it("shows the PTPRN2 shortcut only for the matching native comparison, including restored views", () => {
  const { locus, lanes, mode, ref1 } = ptprn2Example;
  expect(displayRegion(locus)).toBe("chr7:157557784-157558383");
  expect(ref1).toBe(157558159);
  expect(mode).toBe("epigenome");
  expect(lanes).toEqual(["HG00438#2", "HG00438#1"]);
  expect(cpgExample({ ...locus }, mode, [...lanes])).toEqual(ptprn2Example);
});

it.each(Object.values(cpgExamples))("only offers the $label shortcut in its exact comparison", example => {
  const { locus, mode, lanes, ref1 } = example;
  expect(ref1).toBeGreaterThan(locus.start);
  expect(ref1).toBeLessThan(locus.end);
  expect(cpgExample(locus, mode, lanes)).toBe(example);
  expect(cpgExample(undefined, mode, lanes)).toBeUndefined();
  expect(cpgExample({ ...locus, start: locus.start + 1 }, mode, lanes)).toBeUndefined();
  expect(cpgExample(locus, "sequence", lanes)).toBeUndefined();
  expect(cpgExample(locus, mode, lanes.slice(0, 1))).toBeUndefined();
  expect(cpgExample(locus, mode, [...lanes].reverse())).toBeUndefined();
});
