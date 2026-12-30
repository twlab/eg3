// Offline builder for the GRCh38 overview. Node 22, local inputs, stdout JSON.
// node scripts/benchmarks/hprc-overview.mjs GRAPH.gbz.db INDEX.pathindex.db > overview.json
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { createReadStream, statSync } from "node:fs";
import { availableParallelism } from "node:os";
import { DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parentPort, Worker, workerData } from "node:worker_threads";
import { buildSync } from "esbuild";

const binSize = 100_000;
const names = [...Array.from({ length: 22 }, (_, i) => i + 1), "X", "Y", "M"].map(n => "chr" + n);

function open(file) {
  const db = new DatabaseSync(file, { readOnly: true });
  db.exec("PRAGMA trusted_schema=OFF; PRAGMA cache_size=-8192; BEGIN");
  return db;
}

// Each traversal contributes at its own reference offset, even if a handle
// repeats. A node ending exactly on a bin boundary belongs to the left bin.
// Exclude N padding from the denominator and from endpoint counts.
export function summarize(name, length, cursor, lookup, width = binSize) {
  const bins = () => new Array(Math.ceil(length / width)).fill(0);
  const branches = bins(), nodes = bins(), called = bins();
  let pos = 0;
  while (cursor) {
    const record = lookup(cursor.node);
    assert(record.sequence.length && pos + record.sequence.length <= length, "Bad path length on " + name);
    for (const base of record.sequence) {
      if (base !== "N") called[Math.floor(pos / width)]++;
      pos++;
    }
    if (!record.sequence.endsWith("N")) {
      const i = Math.floor((pos - 1) / width);
      nodes[i]++;
      // successors() strips GBWT endmarkers. A terminating path by itself
      // does not add a continuation. Count a multiway fork only once.
      const next = record.successors();
      if (next.length >= 2 && next.some(handle => handle !== next[0])) branches[i]++;
    }
    cursor = record.lf(cursor.offset);
  }
  assert.equal(pos, length, "Incomplete path on " + name);
  return { name, length, branches, nodes, called };
}

function getPaths(graph, index) {
  const db = open(graph);
  const sidecar = open(index);
  try {
    const manifest = sidecar.prepare("SELECT sha256, byte_size FROM eg3_manifest").get();
    assert.equal(statSync(graph).size, manifest.byte_size);
    const path = db.prepare("SELECT handle, fragment, fw_node, fw_offset, is_indexed FROM Paths " +
      "WHERE sample='GRCh38' AND haplotype=0 AND contig=?");
    const match = sidecar.prepare("SELECT handle, fragment, fw_node, fw_offset, is_indexed, length_bp " +
      "FROM Paths JOIN eg3_path_lengths ON handle=path_handle WHERE sample='GRCh38' AND haplotype=0 AND contig=?");
    const paths = names.map(name => {
      const refs = path.all(name);
      const indexed = match.all(name);
      assert(refs.length === 1 && indexed.length === 1, "Expected a single complete path on " + name);
      const { length_bp, ...row } = indexed[0];
      assert.deepEqual({ ...refs[0] }, row, "Path index mismatch on " + name);
      assert(row.fragment === 0 && row.is_indexed === 1 && length_bp > 0);
      return { name, length: length_bp, node: row.fw_node, offset: row.fw_offset };
    });
    return { paths, sourceHash: manifest.sha256 };
  } finally {
    db.close();
    sidecar.close();
  }
}

async function verify(graph, sourceHash) {
  const hash = createHash("sha256");
  for await (const bytes of createReadStream(graph, { highWaterMark: 2 ** 20 })) hash.update(bytes);
  assert.equal(hash.digest("hex"), sourceHash, "Graph and index differ");
}

async function generate(graph, index) {
  const { paths, sourceHash } = getPaths(graph, index);
  const entry = new URL("../../eg-browser/src/components/pangenome/gbz/record.ts", import.meta.url);
  const { outputFiles } = buildSync({
    entryPoints: [fileURLToPath(entry)], bundle: true, write: false, format: "esm",
  });
  const reader = "data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64");
  const chromosomes = [];
  const groups = Math.min(4, availableParallelism());
  const jobs = Array.from({ length: groups }, (_, i) => new Promise((resolve, reject) => {
    const part = paths.filter((_, j) => j % groups === i);
    const worker = new Worker(new URL(import.meta.url), { workerData: { graph, reader, part } });
    worker.on("message", chrom => {
      console.error(chrom.name, chrom.length, "bp");
      chromosomes.push(chrom);
    });
    worker.on("error", reject);
    worker.on("exit", code => code ? reject(new Error("Worker exited " + code)) : resolve());
  }));
  await Promise.all([verify(graph, sourceHash), ...jobs]);
  assert.equal(chromosomes.length, names.length);
  chromosomes.sort((a, b) => names.indexOf(a.name) - names.indexOf(b.name));
  return { version: 1, sourceHash, reference: "GRCh38#0", binSize, chromosomes };
}

if (parentPort && workerData?.reader) {
  const { graph, reader, part } = workerData;
  const { GbzRecord } = await import(reader);
  const db = open(graph);
  try {
    const query = db.prepare("SELECT handle, bwt, edges, sequence FROM Nodes WHERE handle=?");
    const lookup = handle => new GbzRecord(query.get(handle));
    for (const { name, length, ...cursor } of part) {
      parentPort.postMessage(summarize(name, length, cursor, lookup));
    }
  } finally {
    db.close();
  }
} else if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  assert(process.argv.length === 4, "Usage: node scripts/benchmarks/hprc-overview.mjs GRAPH.gbz.db INDEX.pathindex.db");
  console.log(JSON.stringify(await generate(process.argv[2], process.argv[3])));
}
