import { expect, it } from "vitest";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import { NumericalFeature } from "wuepgg3-track/src/models/Feature";
import { calculateSignal, TrackMathError, type Segment } from "./trackMath";

const window = (start: number, end: number, chr = "chr1") => ({ chr, start, end });
const signal = (start: number, end: number, value: number, chr = "chr1") =>
  new NumericalFeature("", new ChromosomeInterval(chr, start, end)).withValue(value);
const segment = (start: number, end: number, value: number, chr = "chr1") => ({ chr, start, end, value });

it("clips, intersects and coalesces records without mutating unsorted inputs or filling gaps", () => {
  const a = [signal(8, 15, 2), signal(3, 8, 0), signal(0, 3, 100)];
  const b = [signal(4, 6, 2), signal(7, 8, 1), signal(8, 10, 3), signal(10, 11, 2), signal(11, 14, 0)];
  const before = [...a];
  expect(calculateSignal([window(3, 12)], [[a], [b]], { operation: "subtract" })).toEqual([
    segment(4, 6, -2), segment(7, 10, -1), segment(10, 11, 0), segment(11, 12, 2),
  ]);
  expect(a).toEqual(before);
  expect(calculateSignal([window(0, 4)], [[a], [b]], { operation: "subtract" })).toEqual([]);
});

it("uses neutral ratios and measured zeros, excluding undefined division or log₂ scores", () => {
  const a = [signal(0, 2, 0), signal(2, 4, -4), signal(4, 6, 4), signal(7, 8, 0)];
  const b = [signal(0, 1, 2), signal(1, 2, 0), signal(2, 3, -2), signal(3, 5, 2), signal(5, 8, 0)];
  const run = (operation: "ratio" | "log2", pseudocount = 0) =>
    calculateSignal([window(0, 8)], [[a], [b]], { operation, pseudocount });
  expect(run("ratio")).toEqual([segment(0, 1, 0), segment(2, 3, 2), segment(3, 4, -2), segment(4, 5, 2)]);
  expect(run("log2")).toEqual([segment(4, 5, 1)]);
  expect(run("ratio", 2)).toEqual([
    segment(0, 1, 0.5), segment(1, 2, 1), segment(3, 4, -0.5),
    segment(4, 5, 1.5), segment(5, 6, 3), segment(7, 8, 1),
  ]);
  const adjusted = run("log2", 2);
  expect(adjusted[0]).toEqual(segment(0, 1, -1));
  expect(adjusted[adjusted.length - 1]).toEqual(segment(7, 8, 0));
  expect(adjusted[2].value).toBeCloseTo(Math.log2(1.5), 12);
  expect(adjusted).toHaveLength(5);
});

it("includes each replicate once where all tracks have signal, independently of file segmentation", () => {
  const a = [signal(0, 10, 2), signal(10, 17, 5)];
  const b = [signal(0, 9, 4), signal(9, 18, 4)];
  const c = [signal(0, 3, 0), signal(8, 11, 6), signal(11, 16, 6)];
  const result = calculateSignal([window(1, 17)], [[a], [b], [c]], { operation: "mean" });
  expect(result).toEqual([segment(1, 3, 2), segment(8, 10, 4), segment(10, 16, 5)]);
  expect(calculateSignal([window(1, 17)], [[a], [[]], [c]], { operation: "mean" })).toEqual([]);
});

it("normalizes over covered bases across chromosomes with a large baseline and a small spread", () => {
  const base = 1e12;
  const windows = [window(0, 5, "chr10"), window(8, 30, "contig:3")];
  const data = [[signal(0, 6, base, "chr10")], [signal(15, 32, base + 1, "contig:3")]];
  const [a, b] = calculateSignal(windows, [data], { operation: "normalize" });
  expect(a).toMatchObject(windows[0]);
  expect(b).toMatchObject(window(15, 30, "contig:3"));
  expect(a.value).toBeCloseTo(-Math.sqrt(3), 12);
  expect(b.value).toBeCloseTo(1 / Math.sqrt(3), 12);
  expect(() => calculateSignal(windows, [[data[0], []]], { operation: "normalize" })).toThrow(/constant/);
  expect(calculateSignal(windows, [[[], []]], { operation: "normalize" })).toEqual([]);
});

it("smooths in chromosome-anchored bins clipped to each window and contiguous run", () => {
  const row = [signal(0, 4, 9), signal(4, 14, 0), signal(14, 15, 5), signal(16, 28, 8)];
  const result = calculateSignal([window(2, 27)], [[row]], { operation: "smooth", binSize: 10 });
  expect(result).toEqual([segment(2, 10, 2.25), segment(10, 15, 1), segment(16, 27, 8)]);
  expect(calculateSignal([window(0, 13)], [[[signal(0, 13, 0.1)]]], { operation: "smooth", binSize: 10 }))
    .toEqual([segment(0, 13, 0.1)]);
  const windows = [window(0, 4), window(4, 7), window(7, 9)];
  expect(calculateSignal(windows, [[row, row, row]], { operation: "smooth", binSize: 10 })).toEqual([
    segment(0, 4, 9), segment(4, 7, 0), segment(7, 9, 0),
  ]);
});

it("skips whole runs without walking billions of empty bases or constant bins", () => {
  const end = 3_000_000_000;
  const a = [signal(1, end - 1, 0.1)];
  const b = [signal(end - 2, end, 1)];
  expect(calculateSignal([window(0, end)], [[a]], { operation: "smooth", binSize: 1 }))
    .toEqual([segment(1, end - 1, 0.1)]);
  expect(calculateSignal([window(0, end)], [[a], [b]], { operation: "subtract" }))
    .toEqual([segment(end - 2, end - 1, -0.9)]);
});

it("rejects ambiguous or invalid records, even if the second track has no coverage", () => {
  for (const row of [
    [signal(8, 15, 1), signal(7, 12, 0)], [signal(0, 4, NaN)], [signal(1, 2, Infinity)],
    [signal(4, 4, 1)], [signal(0.5, 5, 1)], [signal(0, 1, 2, "chr2")],
  ]) {
    expect(() => calculateSignal([window(0, 10)], [[row], [[]]], { operation: "subtract" }))
      .toThrow(TrackMathError);
  }
});

it("reports invalid track counts, windows and options", () => {
  const windows = [window(0, 3)];
  const track = [[signal(0, 3, 1)]];
  expect(() => calculateSignal(windows, [track], { operation: "mean" })).toThrow(/replicates/);
  expect(() => calculateSignal(windows, [track, track, track], { operation: "subtract" })).toThrow(/two/);
  expect(() => calculateSignal(windows, [track, []], { operation: "subtract" })).toThrow(/interval/);
  expect(() => calculateSignal([window(0, 3), window(2, 6)], [[[], []]], { operation: "normalize" }))
    .toThrow(/overlap/);
  for (const binSize of [0, 1.5, -1, Infinity, NaN]) {
    expect(() => calculateSignal(windows, [track], { operation: "smooth", binSize })).toThrow(/bin size/);
  }
  for (const pseudocount of [-1, NaN, Infinity]) {
    expect(() => calculateSignal(windows, [track, track], { operation: "ratio", pseudocount })).toThrow(/pseudocount/);
  }
});

// A small independent per-base oracle exercises many crossing boundaries and gap patterns.
it("matches per-base arithmetic across mixed bins, gaps, zeros and replicate boundaries", () => {
  let seed = 37;
  function random(n: number) {
    seed = (seed * 16807) % 2147483647;
    return seed % n;
  }
  function expand(row: Segment[]) {
    const scores = Array<number | null>(40).fill(null);
    for (const { start, end, value } of row) scores.fill(value, start, end);
    return scores;
  }
  for (let trial = 0; trial < 50; trial++) {
    const rows = [0, 1, 2].map(() => {
      const row: Segment[] = [];
      for (let i = 0; i < 40;) {
        const end = i + 1 + random(12);
        row.push(segment(i, end, random(10)));
        i = end + random(4);
      }
      return row;
    });
    const [a, b, c] = rows.map(expand);
    const tracks = rows.map(row => [row.map(r => signal(r.start, r.end, r.value))]);
    const binSize = random(10) + 1;
    const result = expand(calculateSignal([window(0, 40)], [tracks[0]], { operation: "smooth", binSize }));
    const mean = expand(calculateSignal([window(0, 40)], tracks, { operation: "mean" }));
    for (let i = 0; i < 40; i++) {
      const x = a[i], y = b[i], z = c[i];
      expect(mean[i]).toBe(x === null || y === null || z === null ? null : (x + y + z) / 3);
      if (x === null) {
        expect(result[i]).toBeNull();
        continue;
      }
      let l = i, r = i + 1;
      while (l % binSize && a[l - 1] != null) l--;
      while (r % binSize && a[r] != null) r++;
      const expected = a.slice(l, r).reduce<number>((sum, score) => sum + Number(score), 0) / (r - l);
      expect(result[i]).toBeCloseTo(expected, 12);
    }
  }
});
