// Offline sequence regression. The bundled release 1 graph is always tested.
// Pass the HPRC release 2 GRCh38 graph and matching index to check both.
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { closeSync } from "node:fs";
import {
  sqlite, vfs, local, openSidecar, SqliteWasmGbzSource, queryInterval,
  traceSequence, baseSite, positionOf, allele, contextAt, nativePosition, nativeBases,
} from "./hprc-reader.mjs";

const [graphPath, indexPath] = process.argv.slice(2);
assert(process.argv.length === 2 || (process.argv.length === 4 && graphPath && indexPath),
  "Usage: node scripts/benchmarks/hprc-sequence.mjs [GRAPH.gbz.db INDEX.pathindex.db]");
const view = { start: 31502000, end: 31505200 };
const haplotypes = ["HG00438#1", "HG00438#2"];
const hash = s => createHash("sha256").update(s).digest("hex");

// One-based start and SHA-256 of uppercase NCBI FASTA in native order,
// plus the reference-oriented digest for reverse-strand intervals.
// https://github.com/twlab/eg-pangenome-demo/blob/ce96e4252490c06efe1a8aeaf6a403f5682bdc6a/data/verification.tsv
const reference = ["chr6", 31502001, "1538bc71eb2e2dd1e35542c543dedad7d4bc58fbb93cbee6f2bd17fed25bdd61"];
const expected = {
  1: [reference,
    ["JAHBCB010000040.1", 24787096, "ff5fb293834316ecd32b7d8522b09c78f2aa5fedc9380cd5a20af9a761363e91",
      "a1d9b988cf299daef514b37e3b04dd852653ec039e8934801210a9ef4a471cef"],
    ["JAHBCA010000042.1", 24915964, "2974b42a9f8eeb63ebdebd7baef9eeeeb1110e0a73c2627d0449dac44bcb2e34",
      "51de068fa5dac3820cf3e6e25ed2a2d2572bba37ee7d87e10ab42a84727994c4"]],
  2: [reference,
    ["CM089172.1", 31453895, "4bf7a1a7fb976388f663ffbf3965e3999280fb1379d1e84bb9e4462e61f265e4"],
    ["CM089191.1", 31430540, "51de068fa5dac3820cf3e6e25ed2a2d2572bba37ee7d87e10ab42a84727994c4"]],
};

function verifyRow(row, [contig, first, digest, orientedDigest]) {
  const reverse = !!orientedDigest;
  const calls = [];
  for (let site = baseSite(view.start) - 1; site <= baseSite(view.end - 1); ++site) {
    const call = allele(row, site);
    if (call.kind === "gap" || call.kind === "deletion") continue;
    assert.ok(call.native, "Missing mapping at " + site);
    assert.equal(call.reverse, reverse);
    // Every covered reference column of an unequal replacement points to
    // the same complete allele. Count that sequence exactly once.
    if (call.kind === "replacement" && calls.at(-1)?.native.start === call.native.start) continue;
    calls.push(call);
  }
  const oriented = calls.map(c => c.text).join("");
  assert.equal(hash(oriented), orientedDigest ?? digest, contig);
  if (reverse) calls.reverse();
  let start = first - 1;
  for (const call of calls) {
    assert.deepEqual(call.native, { start, end: start + call.text.length });
    start = call.native.end;
  }
  assert.equal(row.lane.contig, contig);
  assert.deepEqual(row.lane.range, { start: first - 1, end: start });
  assert.equal(hash(calls.map(nativeBases).join("")), digest, contig);
  return oriented;
}

function check(release, input, sidecar) {
  const descriptors = [];
  let index, graph;
  try {
    const data = local(input, descriptors);
    if (sidecar) index = openSidecar(sqlite, vfs, local(sidecar, descriptors));
    graph = SqliteWasmGbzSource.open(sqlite, vfs, index ? index.verify(data) : data, index?.db);
    const window = queryInterval(graph, {
      sample: "GRCh38", haplotype: 0, contig: "chr6", ...view, context: 32, walkOn: true, haplotypes,
    });
    const { rows, cpg } = traceSequence(window, view, "GRCh38#0#chr6", haplotypes);
    assert.deepEqual(rows.map(row => row.lane.label), ["GRCh38#0", ...haplotypes]);
    assert.deepEqual(cpg.map(site => positionOf(site) + 1), [31502371, 31503445, 31504024, 31505169]);
    for (const [i, site] of cpg.entries()) {
      assert.deepEqual(contextAt(rows, site, view), {
        left: positionOf(site) - 1, pairs: i ? ["CA", "CG", "CA"] : ["CG", "CA", "CG"], changed: true,
      });
    }
    const first = rows.map(row => allele(row, cpg[0]));
    assert.deepEqual(first.map(c => c.text), ["G", "A", "G"]);
    assert.deepEqual(first.map(nativeBases), release === 1 ? ["G", "T", "C"] : ["G", "A", "G"]);
    assert.deepEqual(rows.map((row, i) => nativePosition(row, first[i])), release === 1
      ? ["chr6:31502371", "JAHBCB010000040.1:24789924", "JAHBCA010000042.1:24918795"]
      : ["chr6:31502371", "CM089172.1:31454265", "CM089191.1:31430910"]);
    assert.equal(allele(rows[1], baseSite(31504635)).kind, "deletion");
    const inserted = allele(rows[2], baseSite(release === 1 ? 31504249 : 31504248) - 1);
    assert.equal(inserted.kind, "insertion");
    assert.equal(inserted.text, release === 1 ? "CTT" : "T");
    const sequences = rows.map((row, i) => verifyRow(row, expected[release][i]));
    assert.deepEqual(sequences.map(s => s.match(/CG/g).length), [29, 31, 29]);
    console.log("PASS: release", release, "MICB positions, strand, four CpG changes and three NCBI intervals");
    return sequences;
  } finally {
    graph?.close();
    index?.close();
    for (const fd of descriptors) closeSync(fd);
  }
}

const bundled = new URL("../../eg-browser/src/components/pangenome/example/micb-kir3dl1.gbz.db", import.meta.url);
const r1 = check(1, bundled);
if (graphPath) {
  const r2 = check(2, graphPath, indexPath);
  assert.equal(r1[2], r2[2]);
  assert.equal(r1[1].replace("T".repeat(32), "T".repeat(31)), r2[1]);
  console.log("PASS: both releases match on #2 and differ by one T on #1");
}
