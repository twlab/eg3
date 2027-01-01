import { pathKey, type Locus, type Mode } from "./comparison";
import type { GraphSummary } from "./gbz/client";

// HPRC release 2, Minigraph-Cactus v2.1. Only the index is served by WashU.
export const hprcSource = {
  url: "https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/hprc-v2.1-mc-grch38.gbz.db",
  indexUrl: "https://washu-track-host.s3.amazonaws.com/public/hg38/pangenome/hprc/v2.1/a5d9a9ec9f4e/f2-4a39f72e897c/hprc-v2.1-mc-grch38.pathindex.db",
};

export const ptprn2Example = {
  label: "PTPRN2 · AluYb8",
  locus: { contig: "chr7", start: 157_557_783, end: 157_558_383 },
  lanes: ["HG00438#2", "HG00438#1"],
  mode: "epigenome" as const,
  ref1: 157_558_159,
};

// Derive the shortcut from the view so shared links work and panning clears it.
export function atPtprn2Example(locus: Locus | undefined, mode: Mode, lanes: string[]) {
  const { locus: target, lanes: pair } = ptprn2Example;
  return mode === ptprn2Example.mode && locus?.contig === target.contig &&
    locus.start === target.start && locus.end === target.end &&
    lanes.length === pair.length && lanes.every((lane, i) => lane === pair[i]);
}

// Auto-link only this known graph. Manually supplied pairs always use the
// reference chooser, even if their path names look like the ones below.
export function hprcPreset({ sourceHash, haplotypes }: GraphSummary) {
  const reference = "GRCh38#0";
  const lanes = ["HG00438#1", "HG00438#2"];
  if (sourceHash !== "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd" ||
      !haplotypes.some(h => h.isReference && h.contig === "chr6" && pathKey(h) === reference) ||
      !lanes.every(key => haplotypes.some(h => pathKey(h) === key))) {
    throw new Error("The graph or index does not match HPRC v2.1 for GRCh38. Try again or choose another graph.");
  }
  return { reference, lanes, kind: "hprc" as const };
}
