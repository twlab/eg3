import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { summarize } from "./hprc-overview.mjs";

const root = new URL("../../eg-browser/src/components/pangenome/", import.meta.url);
const json = path => JSON.parse(readFileSync(new URL(path, root), "utf8"));
const data = json("example/hprc-overview.json");

test("bins follow reference visits, including repeats, node ends, N gaps and trailing fragments", () => {
  const record = (sequence, edges, successor) => ({
    sequence, successors: () => edges,
    lf(offset) {
      const next = successor(offset);
      return next ? { node: next, offset: offset + 1 } : null;
    },
  });
  const records = [
    record("ANC", [2, 3, 4], offset => offset ? 4 : 2),
    record("NNN", [3, 4], () => 3),
    record("A", [1], () => 1),
    record("T", [], () => null),
  ];
  const make = length => summarize("chr", length, { node: 1, offset: 0 }, id => records[id - 1], 3);
  assert.deepEqual(make(11), {
    name: "chr", length: 11,
    branches: [1, 0, 0, 1], nodes: [1, 0, 1, 2], called: [2, 0, 2, 2],
  });
  assert.throws(() => make(12), /Incomplete path/);
  assert.throws(() => make(10), /Bad path length/);
});

test("the pinned graph overview includes every canonical hg38 chromosome in order", () => {
  assert.equal(data.version, 1);
  assert.equal(data.reference, "GRCh38#0");
  assert.equal(data.sourceHash, json("gbz/hprc-picker.json").sha256);
  assert.equal(data.binSize, 100_000);
  const names = [...Array.from({ length: 22 }, (_, i) => i + 1), "X", "Y", "M"].map(n => "chr" + n);
  assert.deepEqual(data.chromosomes.map(chr => chr.name), names);
  let total = 0;
  for (const { length, nodes, branches, called } of data.chromosomes) {
    total += length;
    for (const series of [nodes, branches, called]) {
      assert.equal(series.length, Math.ceil(length / data.binSize));
      assert(series.every(Number.isSafeInteger));
    }
    for (let i = 0; i < nodes.length; i++) {
      const width = Math.min(data.binSize, length - i * data.binSize);
      assert(0 <= branches[i] && branches[i] <= nodes[i] && nodes[i] <= called[i] && called[i] <= width);
    }
  }
  assert.equal(total, 3_088_286_401);
});

test("independent ReferenceIndex checkpoint walks agree at MICB, KIR and chromosome edges", () => {
  const bin = (name, i) => {
    const { branches, nodes, called } = data.chromosomes.find(row => row.name === name);
    return [branches[i], nodes[i], called[i]];
  };
  assert.deepEqual(bin("chr1", 0), [1120, 2147, 90000]);
  assert.deepEqual(bin("chr1", 2489), [1495, 2722, 46422]);
  assert.deepEqual(bin("chr6", 315), [1556, 3058, 100000]);
  assert.deepEqual(bin("chr19", 548), [3843, 7458, 100000]);
  assert.deepEqual(bin("chrX", 800), [1115, 2196, 100000]);
  assert.deepEqual(bin("chrY", 572), [0, 0, 0]);
  assert.deepEqual(bin("chrM", 0), [1688, 3105, 16568]);
});
