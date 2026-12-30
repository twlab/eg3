// Compare the same rendered lanes as GraphPlot with two local indexes.
// The optional one-index run reports a baseline only. No network requests.
import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import assert from "node:assert/strict";
import { closeSync } from "node:fs";
import { sqlite, vfs, local, openSidecar, SqliteWasmGbzSource, listHaplotypes, pathBounds, queryInterval, project } from "./hprc-reader.mjs";

const [graphPath, indexPath, candidate, mode, ...extra] = process.argv.slice(2);
assert(graphPath && indexPath && !extra.length && (!mode || mode === "--broad"),
  "Usage: node scripts/benchmarks/hprc-compare.mjs GRAPH.gbz.db BASELINE.pathindex.db [CANDIDATE.pathindex.db [--broad]]");

// Zero-based, half-open windows. The one-base case issues its own query.
// Repeated windows check a change of donor pair while the graph stays open.
const fixed = [
  ["chr6", 31502000, 31505200, "HG00438#1", "HG00438#2"], // MICB
  ["chr6", 31502370, 31502371, "HG00438#1", "HG00438#2"],
  ["chr6", 31502000, 31505200, "HG002#1", "HG00733#2"],
  ["chr19", 54821000, 54824200, "HG00438#1", "HG00438#2"], // KIR3DL1
  ["chr19", 54821000, 54824200, "HG005#1", "HG03579#2"],
  ["chr6", 29942000, 29945000, "HG002#1", "HG002#2"], // HLA
  ["chr7", 27080000, 27105000, "HG00097#1", "HG00097#2"],
  ["chr17", 7668401, 7675493, "HG00438#1", "HG00438#2"],
  ["chr11", 5225000, 5227000, "HG02572#1", "HG02572#2"],
  ["chr8", 8300000, 8305000, "HG00733#1", "HG00733#2"],
  ["chr1", 0, 1000, "HG002#1", "HG002#2"], // reference boundary
  ["chr22", 50697000, 50702000, "HG03579#1", "HG00097#2"],
  ["chrX", 153290000, 153293000, "HG002#1", "HG002#2"],
  ["chrM", 1, 501, "HG00438#1", "HG00438#2"],
  ["chr6", 31504253, 31504254, "HG00438#1", "HG00438#2"], // inside a replacement
  ["chr22", 50697545, 50697555, "HG03579#1", "HG00097#2"],
  ["chr6", 31940000, 31946400, "HG00733#1", "HG00438#2"],
  ["chr17", 43044294, 43125483, "HG002#1", "HG02572#2"],
  ["chr4", 3074400, 3075300, "HG005#1", "HG005#2"],
  ["chr7", 117559200, 117560800, "HG002#1", "HG002#2"],
  ["chr8", 10500000, 10509000, "HG00733#1", "HG00733#2"],
  ["chr1", 119998000, 120001000, "HG00438#1", "HG00438#2"],
  ["chr16", 172000, 181000, "HG005#1", "HG03579#2"],
  ["chr17", 45400000, 45401000, "HG02572#1", "HG02572#2"],
];

// Choose reproducible windows from the original file so a missing donor or
// different path length in the candidate cannot silently change the test.
function broad(graph, names) {
  const donors = [...names].filter(k => k.endsWith("#1") && names.has(k.slice(0, -1) + "2"))
    .map(k => k.slice(0, -2)).sort();
  assert.equal(donors.length, 231);
  const windows = [];
  for (const chr of [...Array.from({ length: 22 }, (_, i) => i + 1), "X", "Y"]) {
    const contig = "chr" + chr;
    const bounds = pathBounds(graph, { sample: "GRCh38", haplotype: 0, contig });
    const { start, end } = bounds.fragments.sort((a, b) => (b.end - b.start) - (a.end - a.start))[0];
    for (let i = 0; i < 12; i++) {
      const length = [1, 100, 1000, 3200, 12000, 25000][i % 6];
      const seed = createHash("sha256").update(contig + "-" + i).digest().readUInt32LE();
      const from = start + seed % (end - start - length + 1);
      const donor = donors[windows.length % donors.length];
      windows.push([contig, from, from + length, donor + "#1", donor + "#2"]);
    }
  }
  return windows;
}

let cases = fixed;
function measure(filename, baseline) {
  const descriptors = [];
  let index, graph, verified;
  const queries = [], projections = [], mismatches = [];
  try {
    const data = local(graphPath, descriptors);
    const side = local(filename, descriptors);
    let startTime = performance.now(), graphBytes = 0, indexBytes = 0;
    // Actual local VFS bytes, including repeat reads after cache eviction.
    // The HTTP reader can fetch extra blocks ahead of the query.
    function cost() {
      const result = { ms: +(performance.now() - startTime).toFixed(1),
        graphBytes: data.stats.bytes - graphBytes, indexBytes: side.stats.bytes - indexBytes };
      graphBytes = data.stats.bytes;
      indexBytes = side.stats.bytes;
      return result;
    }
    index = openSidecar(sqlite, vfs, side);
    assert.equal(index.version.sourceHash, "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd",
      "Expected the HPRC v2.1 GRCh38 graph");
    verified = index.verify(data);
    graph = SqliteWasmGbzSource.open(sqlite, vfs, verified, index.db);
    const picker = listHaplotypes(graph);
    const names = new Set(picker.map(entry => entry.sample + "#" + entry.haplotype));
    if (mode === "--broad" && !baseline) cases = broad(graph, names);
    const open = cost();
    for (const [contig, start, end, ...haplotypes] of cases) {
      const locus = contig + ":" + (start + 1) + "-" + end;
      for (const key of haplotypes) assert(names.has(key), "Missing sample " + key);
      startTime = performance.now();
      const ref = { sample: "GRCh38", haplotype: 0, contig };
      const bounds = pathBounds(graph, ref);
      assert(bounds?.fragments.some(f => f.start <= start && f.end >= end), "Missing coverage for " + locus);
      const result = queryInterval(graph, { ...ref, start, end, context: 32, walkOn: true, haplotypes });
      const lanes = project(result, { start, end }, "GRCh38#0#" + contig, haplotypes);
      const timing = cost();
      assert.deepEqual(lanes[0]?.range, { start, end }, "Missing reference for " + locus);
      for (const key of haplotypes) assert(lanes.some(l => l.label === key), "Missing lane for " + key);
      const query = { locus, haplotypes };
      const previous = baseline?.[queries.length];
      if (previous && !isDeepStrictEqual(previous, lanes)) {
        const i = previous.findIndex((lane, n) => !isDeepStrictEqual(lane, lanes[n]));
        const mismatch = i < 0 ? previous.length : i;
        const fields = ["label", "contig", "range", "partial", "blocks", "changes", "color"]
          .filter(field => !isDeepStrictEqual(previous[mismatch]?.[field], lanes[mismatch]?.[field]));
        mismatches.push({ ...query, lane: mismatch, fields });
      }
      projections.push(lanes);
      queries.push({ ...query, ...timing, changes: lanes.reduce((sum, l) => sum + l.changes.length, 0),
        unmapped: lanes.filter(l => !l.blocks.length).length, partial: lanes.filter(l => l.partial).length,
        reverse: lanes.filter(l => l.blocks.some(b => b.reverse)).length });
    }
    const projectionSha256 = createHash("sha256").update(JSON.stringify(projections)).digest("hex");
    return { projections, report: { open, indexSize: side.stats.size, graphBytes, indexBytes, projectionSha256, mismatches, queries } };
  } catch (e) {
    throw new Error([cases[queries.length]?.slice(0, 3).join(" "), verified?.failure?.message ?? index?.reader.failure?.message ?? e.message]
      .filter(Boolean).join(" — "));
  } finally {
    graph?.close();
    index?.close();
    for (const fd of descriptors) closeSync(fd);
  }
}

const { projections, report: baseline } = measure(indexPath);
const output = { baseline };
if (candidate) {
  output.candidate = measure(candidate, projections).report;
  if (output.candidate.mismatches.length) process.exitCode = 1;
}
console.log(JSON.stringify(output));
