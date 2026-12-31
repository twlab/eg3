import type { ProfileMap } from "./profileProjection";
import type { Span } from "./projection";

export interface SignalInterval extends Span {
  value: number;
}

export interface SignalBin extends SignalInterval {
  covered: number;
}

// BigWig intervals are sorted, non-overlapping and half-open on the donor.
// Visit them in reference order without reversing the input or the scores.
function visitNative(records: SignalInterval[], { range, reverse }: ProfileMap,
    visit: (start: number, end: number, value: number) => void) {
  for (let i = 0; i < records.length; i++) {
    const record = records[reverse ? records.length - 1 - i : i];
    const start = Math.max(record.start, range.start);
    const end = Math.min(record.end, range.end);
    if (start >= end) continue;
    if (reverse) visit(range.end - end, range.end - start, record.value);
    else visit(start - range.start, end - range.start, record.value);
  }
}

// Oriented offsets on the donor axis include inserted and replaced sequence.
export function nativeSignal(records: SignalInterval[], map: ProfileMap): SignalInterval[] {
  const result: SignalInterval[] = [];
  visitNative(records, map, (start, end, value) => result.push({ start, end, value }));
  return result;
}

// Sweep ordered one-to-one ribbons and signal intervals together. Keep a
// split at each insertion even when its two reference pieces are adjacent.
export function projectSignal(records: SignalInterval[], map: ProfileMap, view: Span): SignalInterval[] {
  const result: SignalInterval[] = [];
  const { ribbons } = map;
  let index = 0;
  visitNative(records, map, (from, to, value) => {
    while (index < ribbons.length && ribbons[index].left < to) {
      const ribbon = ribbons[index];
      const offset = view.start + ribbon.start - ribbon.left;
      const start = offset + Math.max(from, ribbon.left);
      const end = Math.min(view.end, offset + Math.min(to, ribbon.right));
      if (start < end) result.push({ start, end, value });
      if (ribbon.right > to) break;
      index++;
    }
  });
  return result;
}

// Each base belongs to one whole-base bin. A measured zero contributes to
// coverage and the mean. Missing bases contribute to neither.
export function binSignal(records: SignalInterval[], view: Span, pixels: number): SignalBin[] {
  const result: SignalBin[] = [];
  const width = view.end - view.start;
  const count = Math.min(width, Math.floor(pixels));
  let index = 0;
  let start = view.start;
  for (let i = 1; i <= count && index < records.length; i++) {
    const end = view.start + Math.floor(i * width / count);
    let sum = 0, covered = 0;
    while (index < records.length && records[index].start < end) {
      const record = records[index];
      const length = Math.min(record.end, end) - Math.max(record.start, start);
      if (length > 0) {
        sum += length * record.value;
        covered += length;
      }
      if (record.end > end) break;
      index++;
    }
    if (covered) result.push({ start, end, value: sum / covered, covered });
    start = end;
  }
  return result;
}
