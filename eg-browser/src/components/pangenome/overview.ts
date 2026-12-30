import type { Locus } from "./comparison";

export type Metric = "branches" | "nodes";
export interface ChromosomeSummary {
  name: string;
  length: number;
  branches: number[];
  nodes: number[];
  called: number[];
}
export interface OverviewData {
  version: number;
  sourceHash: string;
  reference: string;
  binSize: number;
  chromosomes: ChromosomeSummary[];
}

// Rebin by adding numerators and denominators. Averaging rates would
// overweight partial bins at gaps and chromosome ends.
export function density(chr: ChromosomeSummary, metric: Metric, first: number, end: number) {
  let count = 0, bases = 0;
  for (let i = first; i < end; i++) {
    count += chr[metric][i];
    bases += chr.called[i];
  }
  return bases ? 1000 * count / bases : null;
}

// A partial terminal bin occupies only its fraction of the chromosome strip.
export function overviewBin(length: number, size: number, fraction: number) {
  const bin = Math.floor(fraction * length / size);
  return Math.min(Math.ceil(length / size) - 1, Math.max(0, bin));
}

export function overviewWindow(chr: ChromosomeSummary, size: number, bin: number, width: number): Locus {
  const lo = bin * size, hi = Math.min(chr.length, lo + size);
  const span = Math.min(width, hi - lo);
  const start = lo + Math.floor((hi - lo - span) / 2);
  return { contig: chr.name, start, end: start + span };
}

export function densityScale(data: OverviewData, metric: Metric) {
  const rates = data.chromosomes.flatMap(chr => chr.called.flatMap((count, i) =>
    count ? [1000 * chr[metric][i] / count] : []));
  rates.sort((a, b) => a - b);
  return rates[Math.floor(.99 * rates.length)] || rates[rates.length - 1] || 1;
}
