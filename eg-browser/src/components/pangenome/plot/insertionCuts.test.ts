import { expect, it } from "vitest";
import { insertionCuts, InsufficientFlankError, summarizeCut } from "./insertionCuts";

it("tracks an equal-count CpG swap by native position and keeps measured zeros", () => {
  const cuts = insertionCuts("AcgCCGcGT", 2, 7);
  expect(cuts).toEqual({ lo: -1, hi: 1, sites: [-1, 2, 4] });
  const values = new Map([[-1, 0], [2, 10], [4, 100]]);
  expect(summarizeCut(cuts, 5, -1, values)).toEqual({ included: [-1, 2], stable: [2], mean: 5 });
  expect(summarizeCut(cuts, 5, 0, values)).toEqual({ included: [2], stable: [2], mean: 10 });
  expect(summarizeCut(cuts, 5, 1, values)).toEqual({ included: [2, 4], stable: [2], mean: 55 });
});

it("withholds means for missing or invalid values even outside the selected cut", () => {
  const cuts = insertionCuts("ACGCCGCGT", 2, 7);
  for (const invalid of [undefined, NaN, Infinity, -1, 101]) {
    const values = new Map([[2, 0], [4, 15]]);
    if (invalid !== undefined) values.set(-1, invalid);
    expect(summarizeCut(cuts, 5, 1, values)).toEqual({ included: [2, 4], stable: [2], mean: undefined });
  }
});

it("handles a unique placement and excludes pairs straddling an endpoint", () => {
  for (const dna of ["NCGCGATN", "NATCGCGN"]) {
    expect(insertionCuts(dna, 2, 6)).toEqual({ lo: 0, hi: 0, sites: [1] });
  }
  const single = insertionCuts("ACGT", 1, 2);
  expect(single).toEqual({ lo: 0, hi: 0, sites: [] });
  expect(summarizeCut(single, 1, 0, new Map())).toEqual({ included: [], stable: [], mean: undefined });
});

it("keeps all equivalent cuts even when the displacement exceeds the insertion length", () => {
  const cuts = insertionCuts("A" + "CG".repeat(501) + "T", 501, 503);
  expect([cuts.lo, cuts.hi, cuts.sites.length]).toEqual([-500, 500, 501]);
  const scores = new Map(cuts.sites.map(c => [c, 0]));
  expect(summarizeCut(cuts, 2, 500, scores)).toEqual({ included: [500], stable: [], mean: 0 });
  expect(summarizeCut(cuts, 2, -499, scores)).toEqual({ included: [], stable: [], mean: undefined });
});

it("requires two known stopping mismatches and only requests more context for clipped flanks", () => {
  for (const dna of ["ACGGAT", "TACGCA"]) {
    expect(() => insertionCuts(dna, 1, 5)).toThrow(InsufficientFlankError);
  }
  for (const dna of ["NCGT", "ACNT", "ACGR", "AXGT"]) {
    expect(() => insertionCuts(dna, 1, 3)).toThrow(/Ambiguous/);
  }
  expect(insertionCuts("NACGTN", 2, 4)).toEqual({ lo: 0, hi: 0, sites: [0] });
});

it("rejects malformed coordinates and non-equivalent choices", () => {
  for (const [a, b] of [[-1, 2], [1, 1], [2, 1], [1, 5], [NaN, 2], [1, 2.5]]) {
    expect(() => insertionCuts("ACGT", a, b)).toThrow(/insertion/);
  }
  const cuts = insertionCuts("ACGT", 1, 3);
  for (const [width, shift] of [[0, 0], [2, 1], [2, -1], [2, NaN], [2.5, 0]]) {
    expect(() => summarizeCut(cuts, width, shift, new Map())).toThrow(/equivalent/);
  }
});

it("agrees with exhaustive deletion and direct CpG enumeration on short sequences", () => {
  // Independent oracle, including shifts that run all the way to an edge.
  for (let code = 0; code < 4 ** 5; code++) {
    const dna = Array.from({ length: 5 }, (_, i) => "ACGT"[(code >> (2 * i)) & 3]).join("");
    for (let start = 1; start < 4; start++) {
      for (let end = start + 1; end < 5; end++) {
        const width = end - start;
        const remove = (i: number) => dna.slice(0, i) + dna.slice(i + width);
        const valid = Array.from({ length: dna.length - width + 1 }, (_, i) => i)
          .filter(i => remove(i) === remove(start));
        if (valid[0] === 0 || valid[valid.length - 1] + width === dna.length) {
          expect(() => insertionCuts(dna, start, end)).toThrow(InsufficientFlankError);
          continue;
        }
        const sets = valid.map(i => Array.from(dna.slice(i, i + width).matchAll(/CG/g),
          m => i + m.index! - start));
        const sites = [...new Set(sets.flat())];
        const stable = sites.filter(c => sets.every(set => set.includes(c)));
        const cuts = insertionCuts(dna, start, end);
        expect(cuts).toEqual({ lo: valid[0] - start, hi: valid[valid.length - 1] - start, sites });
        valid.forEach((i, k) => {
          expect(summarizeCut(cuts, width, i - start, new Map())).toEqual({
            included: sets[k], stable, mean: undefined,
          });
        });
      }
    }
  }
});
