import { expect, it } from "vitest";
import { localPairs } from "./localPairs";

it.each([".tbi", ".bai"])("uses the data filename when %s is selected first", suffix => {
  const data = new File([], "sample" + suffix + ".v2.gz");
  const other = new File([], "other.gz");
  const index = new File([], data.name + suffix);
  const pairs = localPairs([index, other, data], suffix);
  expect(pairs).toHaveLength(1);
  expect(pairs[0][0]).toBe(data);
  expect(pairs[0][1]).toBe(index);
});

it("matches multiple tracks by full filename", () => {
  const files = ["a.gz", "b.gz.tbi", "a.gz.tbi", "b.gz"].map(name => new File([], name));
  const pairs = localPairs(files, ".tbi");
  expect(pairs.map(pair => pair.map(f => f.name))).toEqual([
    ["a.gz", "a.gz.tbi"], ["b.gz", "b.gz.tbi"],
  ]);
});

it("matches optional refBed name indexes by the full data filename in any order", () => {
  const files = ["a.gz.tbi", "b.gz.names.tsv.gz", "b.gz", "a.gz", "b.gz.tbi"].map(name => new File([], name));
  expect(localPairs(files, ".tbi", true)).toEqual([
    [files[2], files[4], files[1]], [files[3], files[0]],
  ]);
  expect(localPairs(files, ".tbi").every(pair => pair.length === 2)).toBe(true);
});

it("rejects ambiguous local refBed filenames", () => {
  const files = ["a.gz", "a.gz", "a.gz.tbi"].map(name => new File([], name));
  expect(localPairs(files, ".tbi", true)).toEqual([]);
});
