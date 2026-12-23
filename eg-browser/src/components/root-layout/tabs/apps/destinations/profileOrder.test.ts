import { describe, expect, it } from "vitest";
import { orderProfiles } from "./profileOrder";

describe("signal profile ordering", () => {
  it("uses covered bases for weighted means and equal bin weights for legacy rows", () => {
    const rows = [[0, 8], [3, 3], [null, null], [null, -1], [0, 0], [2, 2]];
    const bases = [[3, 1], [2, 2], [0, 0], [0, 1], [2, 2], [2, 2]];
    expect(orderProfiles(rows, bases, "high", 3)).toEqual({
      indices: [1, 0, 5, 4, 3, 2], groups: [0, 0, 0, 0, 0, 0],
    });
    expect(orderProfiles(rows, bases, "low", 3).indices).toEqual([3, 4, 0, 5, 1, 2]);
    expect(orderProfiles(rows, undefined, "high", 3).indices).toEqual([0, 1, 5, 4, 3, 2]);
    expect(orderProfiles(rows, bases, "original", 3).indices).toEqual([0, 1, 2, 3, 4, 5]);
  });

  it("orders by the first highest displayed bin even for tied or negative scores", () => {
    const rows = [[null, -2, -2], [null, null], [0, -3], [-7, -6, -5], [1, 1], [null, 0]];
    expect(orderProfiles(rows, undefined, "peak", 3).indices).toEqual([2, 4, 0, 5, 3, 1]);
  });
});

describe("signal clustering", () => {
  it("groups similar profiles and sorts clusters and their members by signal without changing source rows", () => {
    const rows = [[0, 7], [8, 0], [1, 6], [7, 2]];
    const before = structuredClone(rows);
    const expected = { indices: [3, 1, 0, 2], groups: [2, 1, 2, 1] };
    expect(orderProfiles(rows, undefined, "cluster", 2)).toEqual(expected);
    expect(orderProfiles(rows, undefined, "cluster", 2)).toEqual(expected);
    expect(rows).toEqual(before);
  });

  it("preserves absolute signal and stable ties, including extreme finite ranges", () => {
    for (const scale of [1e-200, 1, 1e200]) {
      const rows = [[-1, 0], [4, 5], [0, 1], [6, 7]].map(row => row.map(v => v * scale));
      expect(orderProfiles(rows, undefined, "cluster", 2).groups).toEqual([2, 1, 2, 1]);
    }
    const ties = [[0, 2], [2, 0], [0, 2], [2, 0]];
    expect(orderProfiles(ties, undefined, "cluster", 6)).toEqual({ indices: [0, 2, 1, 3], groups: [1, 2, 1, 2] });
  });

  it("leaves gaps and unmatched lengths unassigned, preferring longer complete rows on a width tie", () => {
    const rows = [[9], [null, 0], [0, 0], [0], [8, 8], [0, 0, 0]];
    const coverage = [[1], [0, 1], [1, 1], [1], [1, 1], [1, 1, 1]];
    expect(orderProfiles(rows, coverage, "cluster", 3)).toEqual({
      indices: [4, 2, 0, 1, 3, 5], groups: [0, 0, 2, 0, 1, 0],
    });
    expect(orderProfiles([...rows, [3]], undefined, "cluster", 2).groups).toEqual([1, 0, 0, 2, 0, 0, 2]);
  });

  it("handles no comparable rows, a single distinct profile and invalid cluster counts", () => {
    expect(orderProfiles([[null], [null, 4], []], undefined, "cluster", 3)).toEqual({
      indices: [0, 1, 2], groups: [0, 0, 0],
    });
    expect(orderProfiles([[0], [0]], undefined, "cluster", 3).groups).toEqual([1, 1]);
    for (const k of [0, 1, 2.5, 7, Infinity]) expect(() => orderProfiles([[0]], undefined, "cluster", k)).toThrow();
  });
});
