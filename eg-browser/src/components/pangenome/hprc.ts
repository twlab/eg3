import type { ComparisonView, SharedComparison } from "./sharedView";
import { displayRegion, pathKey, type Locus, type Mode } from "./comparison";
import type { GraphSummary } from "./gbz/client";

// HPRC release 2, Minigraph-Cactus v2.1. Only the index is served by WashU.
export const hprcSource = {
  url: "https://s3-us-west-2.amazonaws.com/human-pangenomics/pangenomes/freeze/release2/minigraph-cactus/v2.1/hprc-v2.1-mc-grch38/hprc-v2.1-mc-grch38.gbz.db",
  indexUrl: "https://washu-track-host.s3.amazonaws.com/public/hg38/pangenome/hprc/v2.1/a5d9a9ec9f4e/f2-4a39f72e897c/hprc-v2.1-mc-grch38.pathindex.db",
};

const defaultLanes = ["HG00438#1", "HG00438#2"];
export const micbInsertion = { contig: "chr6", start: 31_498_400, end: 31_498_900 };

export const ptprn2Example = {
  label: "PTPRN2 · AluYb8",
  locus: { contig: "chr7", start: 157_557_783, end: 157_558_383 },
  lanes: ["HG00438#2", "HG00438#1"],
  mode: "epigenome" as const,
  ref1: 157_558_159,
};

// Use the same initial state as a reopened comparison. Walks derives its
// insertion boundary from the interval. The pin must resolve on the donor.
export function hprcStart(id: "insertion" | "ptprn2"): { locus: Locus; shared: SharedComparison<ComparisonView> } {
  const pin = id === "ptprn2" ? ptprn2Example : undefined;
  const locus = pin?.locus ?? micbInsertion;
  return { locus, shared: { custom: [], view: {
    graph: "hprc-2.1", assembly: "hg38", position: displayRegion(locus),
    lanes: pin?.lanes ?? defaultLanes, mode: pin?.mode ?? "walks", overlay: true, layers: [],
    cpg: pin && { row: 0, key: pin.ref1 - 1 },
  } } };
}

export const cpgExamples = {
  ptprn2: ptprn2Example,
  aluya5: {
    label: "chr5 · AluYa5",
    locus: { contig: "chr5", start: 3_994_780, end: 3_995_380 },
    lanes: ["HG00621#1", "HG00621#2"],
    mode: "epigenome" as const,
    ref1: 3_995_205,
  },
};

// Derive the shortcut from the view so shared links work and panning clears it.
export function cpgExample(locus: Locus | undefined, mode: Mode, lanes: string[]) {
  return Object.values(cpgExamples).find(({ locus: target, lanes: pair, mode: display }) =>
    mode === display && locus?.contig === target.contig &&
    locus.start === target.start && locus.end === target.end &&
    lanes.length === pair.length && lanes.every((lane, i) => lane === pair[i]));
}

// Auto-link only this known graph. Manually supplied pairs always use the
// reference chooser, even if their path names look like the ones below.
export function hprcPreset({ sourceHash, haplotypes }: GraphSummary) {
  const reference = "GRCh38#0";
  const lanes = defaultLanes;
  if (sourceHash !== "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd" ||
      !haplotypes.some(h => h.isReference && h.contig === "chr6" && pathKey(h) === reference) ||
      !lanes.every(key => haplotypes.some(h => pathKey(h) === key))) {
    throw new Error("The graph or index does not match HPRC v2.1 for GRCh38. Try again or choose another graph.");
  }
  return { reference, lanes, kind: "hprc" as const };
}
