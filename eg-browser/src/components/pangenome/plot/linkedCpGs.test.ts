import { expect, it } from "vitest";
import { indexCpGs, linkedIndices, methylationDifference } from "./linkedCpGs";
import type { CpG } from "./profileProjection";

const view = { start: 0, end: 100 };
function lane(sites: CpG[], keys: [number, string][] = [], scores: [number, number][] = [], reverse = false) {
  return indexCpGs({ sites, range: view, ribbons: [], reverse }, view, new Map(keys), new Map(scores));
}

it("compares the same projected pair from either side of an insertion, including a reverse traversal", () => {
  const first = lane([{ kind: "gain", c: 0, ref: 0, site: 1 }, { kind: "native", c: 20 },
    { kind: "shared", c: 60, ref: 40 }], [], [[60, 87.0999984741211]]);
  const second = lane([{ kind: "shared", c: 58, ref: 40 }, { kind: "gain", c: 98, ref: 0, site: 1 }],
    [], [[58, 50]], true);
  for (const cursor of [{ row: 0, index: 2 }, { row: 1, index: 1 }]) {
    const [i, j] = linkedIndices([first, second], cursor);
    expect([first.data[i!].at, second.data[j!].at]).toEqual([610, 410]);
    expect(methylationDifference(first.data[i!].score, second.data[j!].score)).toBe("+37.1 pp");
  }
  expect(linkedIndices([first, second], { row: 1, index: 0 })).toEqual([0, 0]);
  expect(linkedIndices([first, second], { row: 0, index: 1 })).toEqual([1, undefined]);
  expect(linkedIndices([first, second])).toEqual([undefined, undefined]);
});

it("never links by the changed base, a nearby base or identical drawn positions", () => {
  const a = lane([{ kind: "gain", ref: 10, site: 11, c: 20 }]);
  const b = lane([{ kind: "gain", ref: 11, site: 11, c: 20 }]);
  const c = lane([{ kind: "native", c: 20 }], [[20, "10"]]);
  expect(linkedIndices([a, b, c], { row: 0, index: 0 })).toEqual([0, undefined, undefined]);
});

it("requires a unique exact two-base key in each native-only row", () => {
  const native = (c: number): CpG => ({ c, kind: "native" });
  const key = "a+:14/b−:1";
  const first = lane([native(8)], [[8, key]]);
  const second = lane([native(8), native(90)], [[8, "a+:14/c−:1"], [90, key]]);
  const repeated = lane([native(20), native(30)], [[20, key], [30, key]]);
  const rows = [first, second, undefined, repeated, lane([native(8)])];
  expect(linkedIndices(rows, { row: 0, index: 0 })).toEqual([0, 1, undefined, undefined, undefined]);
  expect(linkedIndices(rows, { row: 3, index: 1 })).toEqual([undefined, undefined, undefined, 1, undefined]);
  expect(linkedIndices(rows, { row: 4, index: 0 })).toEqual([undefined, undefined, undefined, undefined, 0]);
});

it("marks a loss at the reference midpoint and never assigns a methylation value to absent or unscored sites", () => {
  const first = lane([{ kind: "shared", ref: 7, c: 30 }], [], [[30, 0]]);
  const loss = lane([{ kind: "loss", ref: 7 }], [], [[7, 45]]);
  const missing = lane([{ kind: "shared", ref: 7, c: 30 }]);
  expect(linkedIndices([first, loss, missing], { row: 1, index: 0 })).toEqual([0, 0, 0]);
  expect(loss.data[0].at).toBe(80);
  for (const row of [loss, missing]) {
    expect(row.data[0].score).toBeUndefined();
    expect(methylationDifference(first.data[0].score, row.data[0].score)).toBeUndefined();
  }
  expect(methylationDifference(first.data[0].score, 17.25)).toBe("-17.25 pp");
  expect(methylationDifference(0, 0)).toBe("0 pp");
  expect(methylationDifference(33.329999, 33.33)).toBe("0 pp");
  expect(methylationDifference(80.006, 10.004)).toBe("+70 pp");
});
