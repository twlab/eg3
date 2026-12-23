// Prepare a regional GBZ-base v4 SQLite database for EG3. Run from the EG3
// workspace with Node 22.16+ and dependencies installed. No network access.
import assert from "node:assert/strict";
import { existsSync, linkSync, mkdtempSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

const [input, output, ...extra] = process.argv.slice(2);
if (!input || !output || extra.length) throw new Error("Usage: node scripts/index-pangenome.mjs input.gbz.db output.gbz.db");
if (existsSync(output)) throw new Error("Output already exists. Choose a new file.");
const stride = 100;
const cacheLimit = 64 * 1024 * 1024;

// Use the same traversal and anchor decoding as the browser.
async function loadReader(dir) {
  const source = new URL("../eg-browser/src/components/pangenome/gbz/record.ts", import.meta.url);
  const outfile = join(dir, "record.mjs");
  buildSync({ entryPoints: [fileURLToPath(source)], outfile, bundle: true, format: "esm" });
  return (await import(pathToFileURL(outfile).href)).GbzRecord;
}

function nodeReader(db, GbzRecord) {
  const select = db.prepare("SELECT handle, edges, bwt, sequence FROM Nodes WHERE handle = ?");
  const cache = new Map();
  let bytes = 0;
  return handle => {
    if (cache.has(handle)) return cache.get(handle);
    const row = select.get(handle);
    if (!row) throw new Error("Missing graph node " + handle);
    const record = new GbzRecord(row);
    const count = record.runsInto([], []);
    if (!Number.isSafeInteger(count) || count > 1_000_000 || record.bytes > cacheLimit) {
      throw new Error("Record exceeds the supported size at node " + handle);
    }
    while (bytes + record.bytes > cacheLimit) {
      const oldest = cache.keys().next().value;
      bytes -= cache.get(oldest).record.bytes;
      cache.delete(oldest);
    }
    bytes += record.bytes;
    cache.set(handle, { record, count });
    return cache.get(handle);
  };
}

// Store only sampled positions on disk. The primary key sorts each node's
// occurrences and rejects duplicate walks and cycles.
function walkPaths(db, GbzRecord) {
  const read = nodeReader(db, GbzRecord);
  const insert = db.prepare("INSERT INTO scratch.anchors VALUES (?, ?, ?, ?)");
  const reference = db.prepare(`SELECT path_offset, node_handle, node_offset FROM ReferenceIndex
    WHERE path_handle = ? ORDER BY path_offset`);
  let paths = 0, visits = 0, anchors = 0, references = 0;
  for (const path of db.prepare("SELECT * FROM Paths ORDER BY handle").iterate()) {
    const id = path.handle;
    assert.ok(Number.isInteger(id) && id >= 0 && id <= 0x7fffffff, "Invalid path handle");
    const index = path.is_indexed ? reference.iterate(id) : undefined;
    let anchor = index?.next().value;
    if (index) {
      assert.equal(anchor?.path_offset, 0, "Missing reference start on path " + id);
      references++;
    }
    let bp = 0;
    for (const reverse of [false, true]) {
      let pos = reverse ? { node: path.rev_node, offset: path.rev_offset }
        : { node: path.fw_node, offset: path.fw_offset };
      let step = 0;
      while (pos) {
        const { node, offset } = pos;
        const { record, count } = read(node);
        if (!Number.isInteger(offset) || offset < 0 || offset >= count) {
          throw new Error("Invalid visit offset on path " + id);
        }
        if (!reverse && anchor?.path_offset === bp) {
          assert.ok(node === anchor.node_handle && offset === anchor.node_offset,
            "Reference index mismatch on path " + id);
          anchor = index.next().value;
        }
        pos = record.lf(offset);
        // Reverse walks count back from the length found on the forward pass.
        if (reverse) bp -= record.sequenceLength;
        if (step++ % stride === 0 || !pos) {
          insert.run(node, offset, id * 2 + Number(reverse), bp);
          anchors++;
        }
        if (!reverse) bp += record.sequenceLength;
        visits++;
      }
      assert.ok(!anchor, "Unreachable reference position on path " + id);
    }
    assert.equal(bp, 0, "Inconsistent forward and reverse lengths on path " + id);
    paths++;
  }
  assert.ok(references > 0, "An indexed reference path is required");
  return { paths, visits, anchors };
}

// IntegratePb layout. Use zero as the varint base and fixed-width fields.
// Four bytes for node offset and sequence ID, four or six for bp.
function encode(entries) {
  const width = entries.some(a => a.bpOffset > 0xffffffff) ? 6 : 4;
  const bytes = Buffer.alloc(4 + entries.length * (8 + width));
  bytes.writeUInt16LE(entries.length);
  bytes[2] = 15 | ((width - 1) << 4);
  let at = 4;
  for (const { nodeOffset, seqId, bpOffset } of entries) {
    at = bytes.writeUInt32LE(nodeOffset, at);
    at = bytes.writeUInt32LE(seqId, at);
    at = bytes.writeUIntLE(bpOffset, at, width);
  }
  return bytes;
}

function writeIndex(db, GbzRecord) {
  db.exec("ALTER TABLE Nodes ADD COLUMN path_handles BLOB");
  const put = db.prepare("UPDATE Nodes SET path_handles = ? WHERE handle = ?");
  const get = db.prepare("SELECT *, path_handles AS pathHandles FROM Nodes WHERE handle = ?");
  let handle, entries = [];
  function flush() {
    if (!entries.length) return;
    put.run(encode(entries), handle);
    const record = new GbzRecord(get.get(handle));
    assert.deepEqual(record.pathAnchors, entries, "Invalid path index at node " + handle);
    entries = [];
  }
  for (const row of db.prepare("SELECT * FROM scratch.anchors ORDER BY node, nodeOffset").iterate()) {
    if (row.node !== handle) flush();
    handle = row.node;
    if (entries.length >= 65535) throw new Error("Too many anchors for node " + handle);
    entries.push({ nodeOffset: row.nodeOffset, seqId: row.seqId, bpOffset: row.bpOffset });
  }
  flush();
}

async function prepare(dir) {
  const copy = join(dir, "indexed.db");
  const source = new DatabaseSync(input, { readOnly: true });
  try {
    source.exec("PRAGMA trusted_schema=OFF");
    assert.equal(source.prepare("SELECT value FROM Tags WHERE key='version'").get()?.value,
      "GBZ-base version 4", "Expected a GBZ-base version 4 database");
    assert.ok(!source.prepare("SELECT 1 FROM pragma_table_info('Nodes') WHERE name='path_handles'").get(),
      "Input already has path_handles. Start from the original GBZ-base file.");
    assert.ok(!source.prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger', 'view')").get(),
      "Unexpected triggers or views in input");
    await backup(source, copy);
  } finally {
    source.close();
  }

  const GbzRecord = await loadReader(dir);
  const db = new DatabaseSync(copy);
  let stats;
  try {
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA cache_size=-16384");
    db.prepare("ATTACH DATABASE ? AS scratch").run(join(dir, "positions.db"));
    db.exec(`PRAGMA scratch.cache_size=-16384;
      CREATE TABLE scratch.anchors (node INTEGER, nodeOffset INTEGER, seqId INTEGER, bpOffset INTEGER,
        PRIMARY KEY (node, nodeOffset)) WITHOUT ROWID;
      BEGIN`);
    stats = walkPaths(db, GbzRecord);
    writeIndex(db, GbzRecord);
    // Cover the picker and seek straight to the selected reference fragment on pan.
    db.exec("CREATE INDEX eg3_path_lookup ON Paths(sample, haplotype, contig, fragment, is_indexed)");
    db.exec("COMMIT");
  } finally {
    db.close();
  }
  // A hard link publishes the closed, self-contained database atomically.
  // Staging beside the target keeps both paths on the same filesystem.
  linkSync(copy, output);
  console.log(`Verified ${stats.anchors} anchors over ${stats.visits} visits on ${stats.paths} paths. Wrote ${output}`);
}

const dir = mkdtempSync(join(dirname(output), ".eg3-index-"));
try {
  await prepare(dir);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
