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
