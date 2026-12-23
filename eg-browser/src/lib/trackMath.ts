import type { IChromosomeInterval, NumericalFeature } from "wuepgg3-track";

export type Operation = "subtract" | "ratio" | "log2" | "mean" | "normalize" | "smooth";

export interface Segment extends IChromosomeInterval {
  value: number;
}

export class TrackMathError extends Error {}

type Options = { operation: Operation; pseudocount?: number; binSize?: number };
type ScoredRecord = NumericalFeature & { value: number };

function valid({ chr, start, end }: IChromosomeInterval) {
  return chr && !/\s/.test(chr) && Number.isSafeInteger(start) && Number.isSafeInteger(end) &&
    start >= 0 && end > start;
}

// Check each track independently. A gap in a different input must not mask bad scores.
function orderedRecords(records: NumericalFeature[], window: IChromosomeInterval, track: number) {
  const unsorted = records.some((r, i) => i > 0 && r.locus.start < records[i - 1].locus.start);
  const ordered = unsorted ? [...records].sort((a, b) => a.locus.start - b.locus.start) : records;
  let previousEnd = window.start;
  for (const { locus, value } of ordered) {
    if (locus.chr !== window.chr || !valid(locus) || !Number.isFinite(value)) {
      throw new TrackMathError(`Invalid signal in input ${track} on ${window.chr}. Check the coordinates and score.`);
    }
    if (locus.end <= window.start || locus.start >= window.end) continue;
    const start = Math.max(locus.start, window.start);
    if (start < previousEnd) {
      throw new TrackMathError(`Overlapping scores in input ${track} at ${window.chr}:${start + 1}. Use one score per base.`);
    }
    previousEnd = locus.end;
  }
  return ordered as ScoredRecord[];
}

type Emit = (start: number, end: number, value: number) => void;

// Intersect the current records. When the shortest one ends, advance all
// cursors ending there. Both gaps and long constant runs cost one step.
function combine(window: IChromosomeInterval, rows: ScoredRecord[][], { operation, pseudocount = 0 }: Options, emit: Emit) {
  const positions = rows.map(() => 0);
  const values = rows.map(() => 0);
  while (true) {
    let start = window.start;
    let end = window.end;
    for (let i = 0; i < rows.length; i++) {
      const record = rows[i][positions[i]];
      if (!record || record.locus.start >= window.end) return;
      start = Math.max(start, record.locus.start);
      end = Math.min(end, record.locus.end);
      values[i] = record.value;
    }
    if (start < end) {
      if (operation === "mean") {
        emit(start, end, values.reduce((s, v) => s + v, 0) / values.length);
      } else if (operation === "subtract") {
        emit(start, end, values[0] - values[1]);
      } else {
        const a = values[0] + pseudocount;
        const b = values[1] + pseudocount;
        if (operation === "ratio") {
          if (b !== 0) emit(start, end, a / b);
        } else if (a > 0 && b > 0) {
          const ratio = a / b;
          emit(start, end, ratio > 0 && Number.isFinite(ratio)
            ? Math.log2(ratio) : Math.log2(a) - Math.log2(b));
        }
      }
    }
    if (end === window.end) return;
    for (let i = 0; i < rows.length; i++) {
      if (rows[i][positions[i]].locus.end === end) positions[i]++;
    }
  }
}

// Only the final, incomplete bin of a record can contain another score.
// Skip full bins in constant runs, including chromosome-length records.
function smooth(window: IChromosomeInterval, row: ScoredRecord[], width: number, emit: Emit) {
  let left = 0, right = 0, mean = 0;
  function flush() {
    if (left < right) emit(left, right, mean);
    left = right;
  }
  for (const { locus, value } of row) {
    let start = Math.max(window.start, locus.start);
    const end = Math.min(window.end, locus.end);
    if (start >= end) continue;
    if (right !== start) flush();
    if (left < right) {
      const edge = right + (width - right % width);
      right = Math.min(edge, end);
      mean += (value - mean) * ((right - start) / (right - left));
      if (right === edge) flush();
      start = right;
    }
    if (start === end) continue;
    const lastBin = end - end % width;
    if (lastBin > start) emit(start, lastBin, value);
    left = Math.max(start, lastBin);
    right = end;
    mean = value;
  }
  flush();
}

// Center first so a large signal offset does not erase a small variance.
// Each covered base has equal weight, even across different chromosomes.
function normalize(segments: Segment[]) {
  if (!segments.length) return;
  const origin = segments[0].value;
  let bases = 0, mean = 0, sumSquares = 0;
  for (const { start, end, value } of segments) {
    const length = end - start;
    const delta = (value - origin) - mean;
    bases += length;
    mean += delta * (length / bases);
    sumSquares += delta * ((value - origin) - mean) * length;
  }
  const sd = Math.sqrt(sumSquares / bases);
  if (!Number.isFinite(sd)) throw new TrackMathError("The scores are too large to normalize.");
  if (!sd) throw new TrackMathError("Cannot normalize constant signal. Choose a track or region with varying scores.");
  for (const segment of segments) segment.value = ((segment.value - origin) - mean) / sd;
}

/** Use 0-based half-open windows in genome order. Inputs are indexed by track, then window. */
export function calculateSignal(intervals: IChromosomeInterval[], inputs: NumericalFeature[][][], options: Options): Segment[] {
  const { operation, binSize, pseudocount = 0 } = options;
  const expected = operation === "smooth" || operation === "normalize" ? 1 : 2;
  if (operation === "mean" ? inputs.length < 2 : inputs.length !== expected) {
    throw new TrackMathError(operation === "mean" ? "Select at least two replicates." :
      expected === 1 ? "Select one numerical track." : "Select two numerical tracks.");
  }
  if (inputs.some(track => track.length !== intervals.length)) {
    throw new TrackMathError("Missing input intervals. Reload the source tracks and try again.");
  }
  if ((operation === "ratio" || operation === "log2") && (!Number.isFinite(pseudocount) || pseudocount < 0)) {
    throw new TrackMathError("Use a nonnegative pseudocount.");
  }
  const result: Segment[] = [];
  const ends = new Map<string, number>();
  intervals.forEach((window, i) => {
    const { chr, start, end } = window;
    if (!valid(window) || start < (ends.get(chr) ?? 0)) {
      throw new TrackMathError("Use valid, sorted windows without overlaps.");
    }
    ends.set(chr, end);
    const rows = inputs.map((track, j) => orderedRecords(track[i], window, j + 1));
    let previous: Segment | undefined;
    function emit(start: number, end: number, value: number) {
      if (!Number.isFinite(value)) throw new TrackMathError("The calculated signal is outside the numeric range.");
      if (previous && previous.end === start && previous.value === value) previous.end = end;
      else {
        previous = { chr, start, end, value: value === 0 ? 0 : value };
        result.push(previous);
      }
    }
    if (operation === "smooth") {
      if (!binSize || !Number.isSafeInteger(binSize) || binSize < 1) {
        throw new TrackMathError("Use a positive whole number of bases for the bin size.");
      }
      smooth(window, rows[0], binSize, emit);
    } else if (operation === "normalize") {
      for (const { locus, value } of rows[0]) {
        if (locus.end > start && locus.start < end) emit(Math.max(locus.start, start), Math.min(locus.end, end), value);
      }
    } else {
      combine(window, rows, options, emit);
    }
  });
  if (operation === "normalize") normalize(result);
  return result;
}
