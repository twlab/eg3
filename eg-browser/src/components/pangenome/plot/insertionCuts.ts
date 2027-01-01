export interface InsertionCuts {
  // Shifts and cytosine positions are signed offsets from the original
  // insertion start on the forward native path. Both shift bounds are valid.
  lo: number;
  hi: number;
  sites: number[];
}

export class InsufficientFlankError extends Error {}

// Removing [start,end) and removing [start+1,end+1) yield the same DNA
// exactly when sequence[start] === sequence[end]. For larger shifts every
// intervening pair must match, so the first mismatches bound all solutions.
export function insertionCuts(sequence: string, start: number, end: number): InsertionCuts {
  if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
    start < 0 || end <= start || end > sequence.length) {
    throw new Error("Choose a nonempty insertion within the donor sequence.");
  }
  const dna = sequence.replace(/[acgt]/g, base => base.toUpperCase());
  const width = end - start;
  let first = start, last = start;
  while (first > 0 && dna[first - 1] === dna[first - 1 + width]) first--;
  while (last + width < dna.length && dna[last] === dna[last + width]) last++;

  // Both stopping bases must be known, even if the ambiguous base appears
  // to disagree with its partner. Distant ambiguity is irrelevant.
  if (/[^ACGT]/.test(dna.slice(Math.max(0, first - 1), last + width + 1))) {
    throw new Error("Ambiguous bases prevent a boundary check. Choose another donor path.");
  }
  if (!first || last + width === dna.length) {
    throw new InsufficientFlankError("The available donor sequence ends before both boundaries can be resolved.");
  }

  const sites: number[] = [];
  if (width >= 2) {
    for (let i = first; i + 1 < last + width; i++) {
      if (dna[i] === "C" && dna[i + 1] === "G") sites.push(i - start);
    }
  }
  return { lo: first - start, hi: last - start, sites };
}

export function summarizeCut({ lo, hi, sites }: InsertionCuts, width: number, shift: number,
  values: ReadonlyMap<number, number>) {
  if (!Number.isSafeInteger(width) || width <= 0 || !Number.isSafeInteger(shift) || shift < lo || shift > hi) {
    throw new Error("Choose a valid insertion length and an equivalent boundary.");
  }
  const included: number[] = [];
  const stable: number[] = [];
  let complete = true, sum = 0;
  for (const c of sites) {
    // Both bases must fit. The intersection is bounded by the latest start
    // and earliest end, even when the extreme intervals are disjoint.
    if (c >= hi && c + 1 < lo + width) stable.push(c);
    const value = values.get(c);
    if (value === undefined || !Number.isFinite(value) || value < 0 || value > 100) complete = false;
    if (c >= shift && c + 1 < shift + width) {
      included.push(c);
      sum += value ?? 0;
    }
  }
  // Require the same measurement coverage across all candidate placements.
  const mean = complete && included.length ? sum / included.length : undefined;
  return { included, stable, mean };
}
