// Local HPRC v2.1 MICB smoke test. No output files, network, or writable database handles.
import assert from "node:assert/strict";
import { closeSync, fstatSync, openSync, readSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

const [graphPath, indexPath, ...extra] = process.argv.slice(2);
assert(graphPath && indexPath && !extra.length, "Usage: node scripts/benchmarks/hprc-projection.mjs GRAPH.gbz.db INDEX.pathindex.db");
const root = new URL("../../", import.meta.url);
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { installFileVfs } from "./gbz/fileVfs";
      export { openSidecar } from "./gbz/sidecar";
      export { SqliteWasmGbzSource } from "./gbz/sqliteWasmSource";
      export { listHaplotypes, pathBounds } from "./gbz/bounds";
      export { queryInterval } from "./gbz/subgraph";
      export { project } from "./plot/projection";
    `,
    resolveDir: fileURLToPath(new URL("eg-browser/src/components/pangenome/", root)),
  },
  bundle: true, format: "esm", write: false, platform: "browser",
});
const { installFileVfs, openSidecar, SqliteWasmGbzSource, listHaplotypes, pathBounds, queryInterval, project } =
  await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

const descriptors = [];
function local(path) {
  const fd = openSync(path, "r");
  descriptors.push(fd);
  const stats = { size: fstatSync(fd).size, calls: 0, bytes: 0 };
  return {
    size: stats.size, stats,
    read(offset, length) {
      assert(offset >= 0 && length > 0 && offset + length <= stats.size);
      const data = new Uint8Array(length);
      for (let at = 0; at < length;) {
        const n = readSync(fd, data, at, length - at, offset + at);
        assert(n, "Unexpected EOF in " + path);
        at += n;
      }
      ++stats.calls;
      stats.bytes += length;
      return data;
    },
  };
}

const ref = { sample: "GRCh38", haplotype: 0, contig: "chr6" };
const region = { start: 31502000, end: 31505200 };
const point = { start: 31502370, end: 31502371 };
const samples = ["HG00438#1", "HG00438#2"];
const expected = [
  ["GRCh38#0", "chr6", 31502371, "G"],
  ["HG00438#1", "CM089172.1", 31454265, "A"],
  ["HG00438#2", "CM089191.1", 31430910, "G"],
];
const complement = b => ({ A: "T", T: "A", C: "G", G: "C", N: "N" })[b];

// Read the base from the raw subgraph steps in contig order independently
// of the browser's difference labels, checking both node and lane strands.
function baseAt(subgraph, lane) {
  assert.equal(lane.range?.end, lane.range?.start + 1, "Expected unique one-base projection for " + lane.label);
  const at = lane.range.start;
  const paths = subgraph.paths.filter(p =>
    p.sample + "#" + p.haplotype === lane.label && p.contig === lane.contig &&
    p.interval?.start <= at && at < p.interval?.end);
  assert.equal(paths.length, 1, "Expected one path through " + lane.label);
  const path = paths[0];
  let pos = path.interval.start;
  for (const step of path.path) {
    const seq = subgraph.nodes[step.id] ?? subgraph.beyond?.nodes[step.id];
    assert(seq, "Missing node " + step.id);
    const i = at - pos;
    if (i < seq.length) {
      const forward = step.is_reverse ? complement(seq[seq.length - i - 1]) : seq[i];
      assert.equal(lane.blocks.length, 1);
      const reverse = lane.blocks[0].reverse;
      return { label: lane.label, contig: lane.contig, position: at + 1, strand: reverse ? "-" : "+",
        node: step.id, forward, base: reverse ? complement(forward) : forward, changes: lane.changes };
    }
    pos += seq.length;
  }
  throw new Error("Position outside path sequence for " + lane.label);
}

const sqlite = await sqlite3InitModule();
const vfs = installFileVfs(sqlite);
let index, graph, verified;
try {
  const data = local(graphPath);
  const side = local(indexPath);
  const start = performance.now();
  const snapshots = {};
  function snap(stage) {
    snapshots[stage] = { elapsedMs: Math.round(performance.now() - start), graph: { ...data.stats }, index: { ...side.stats } };
  }
  index = openSidecar(sqlite, vfs, side);
  verified = index.verify(data);
  graph = SqliteWasmGbzSource.open(sqlite, vfs, verified, index.db);
  const rows = listHaplotypes(graph);
  snap("open");
  const bounds = pathBounds(graph, ref);
  assert(bounds?.fragments.some(f => f.start <= region.start && f.end >= region.end), "GRCh38#0 chr6 MICB coverage missing");
  snap("bounds");
  const subgraph = queryInterval(graph, { ...ref, ...region, context: 32, walkOn: true, haplotypes: samples });
  const lanes = project(subgraph, point, "GRCh38#0#chr6", samples);
  const observations = lanes.map(lane => baseAt(subgraph, lane));
  snap("query");
  console.log(JSON.stringify({ manifest: index.version, pickerEntries: rows.length,
    bounds: [bounds.start, bounds.end], paths: subgraph.paths.map(p => p.name),
    oneBased: observations, cumulative: snapshots }, null, 2));
  assert.deepEqual(observations.map(o => [o.label, o.contig, o.position, o.base]), expected);
  assert.deepEqual(observations[1].changes, [{ ...point, kind: "substitution", ref: "G", alt: "A" }]);
  assert.deepEqual(observations[2].changes, []);
  console.error("PASS: GRCh38 and both HG00438 one-based MICB positions and bases verified");
} catch (error) {
  console.error(verified?.failure?.message ?? index?.reader.failure?.message ?? error.message);
  process.exitCode = 1;
} finally {
  graph?.close();
  index?.close();
  for (const fd of descriptors) closeSync(fd);
}
