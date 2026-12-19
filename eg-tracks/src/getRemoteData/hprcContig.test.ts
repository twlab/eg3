import { expect, it } from "vitest";
import { hprcContig, isHprcTrack } from "./hprcContig";

it("recognizes native UCSC HPRC tracks even when live views drop track options", () => {
  const base = "https://hgdownload.soe.ucsc.edu/hubs/GCA/018/471/515/GCA_018471515.2/contrib/hprc2annot/";
  expect(isHprcTrack(base + "liftoffGenes.bb", "biggenepred")).toBe(true);
  expect(isHprcTrack(base + "methylation.bw", "bigwig")).toBe(true);
  expect(isHprcTrack(base + "methylation.bw", "biggenepred")).toBe(false);
  expect(isHprcTrack(base.replace("515/", "516/") + "catGenes.bb", "biggenepred")).toBe(false);
  expect(isHprcTrack(base.replace("ucsc.edu", "example.org") + "catGenes.bb", "biggenepred")).toBe(false);
});

it("matches the full versioned HPRC sequence only when unambiguous", () => {
  const chr = "CM089186.1";
  const ref = "HG00438#2#" + chr;
  const refs = { [ref]: 0 };
  expect(hprcContig(chr, refs)).toBe(ref);
  expect(hprcContig(chr, { ...refs, [chr]: 1 })).toBe(chr);
  expect(hprcContig("CM089186.2", refs)).toBeUndefined();
  expect(hprcContig("chr1", { "HG00438#2#chr1": 1 })).toBeUndefined();
  expect(() => hprcContig(chr, { ...refs, ["HG00438#1#" + chr]: 1 })).toThrow("Ambiguous");
});
