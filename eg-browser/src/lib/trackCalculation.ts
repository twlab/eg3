import type { IChromosomeInterval, ITrackModel } from "wuepgg3-track";
import type { Operation, Segment } from "./trackMath";

export interface Calculation {
  windows: IChromosomeInterval[];
  tracks: (ITrackModel & { type: "bigwig" | "bedgraph" })[];
  operation: Operation;
  pseudocount?: number;
  binSize?: number;
}

export interface CalculationResult {
  data: Blob;
  covered: number;
  min: number;
  max: number;
  count: number;
  preview: Segment[];
}

export type CalculationMessage = CalculationResult | { progress: string } | { error: string };

// Viewer fetches coalesce nearby loci to save network requests. A bedGraph
// must contain only requested bases, with at most one score at each position.
export function calculationWindows(loci: IChromosomeInterval[]) {
  const windows: IChromosomeInterval[] = [];
  const sorted = [...loci].sort((a, b) => a.chr === b.chr ? a.start - b.start : a.chr < b.chr ? -1 : 1);
  for (const { chr, start, end } of sorted) {
    const last = windows.at(-1);
    if (last && last.chr === chr && last.end > start) last.end = Math.max(end, last.end);
    else windows.push({ chr, start, end });
  }
  return windows;
}

// Build the local track and download from the same bytes. Flush incrementally
// so a large result does not need both a full string and an array of lines.
export function bedGraphResult(segments: Segment[]): CalculationResult {
  const chunks: string[] = [];
  let chunk = "";
  let covered = 0, min = Infinity, max = -Infinity;
  for (const { chr, start, end, value } of segments) {
    covered += end - start;
    min = Math.min(value, min);
    max = Math.max(value, max);
    chunk += chr + "\t" + start + "\t" + end + "\t" + value + "\n";
    if (chunk.length >= 65536) {
      chunks.push(chunk);
      chunk = "";
    }
  }
  if (chunk) chunks.push(chunk);
  const data = new Blob(chunks, { type: "text/plain" });
  return { data, covered, min, max, count: segments.length, preview: segments.slice(0, 4) };
}
