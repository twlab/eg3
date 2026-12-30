// Prepare a GBZ-base v4 SQLite database for EG3. Run from the EG3
// workspace with Node 22.16+ and dependencies installed. No network access.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { closeSync, existsSync, linkSync, mkdtempSync, openSync, readSync, realpathSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { fileURLToPath, pathToFileURL } from "node:url";
import { buildSync } from "esbuild";

const [input, output, ...flags] = process.argv.slice(2);
const sidecar = flags.includes("--sidecar");
const native = flags.includes("--native");
const compact = flags.includes("--compact");
const cache = flags.find(arg => arg.startsWith("--cache-mib="));
const mib = cache ? Number(/^--cache-mib=(\d+)$/.exec(cache)?.[1]) : 64;
const etag = flags.find(arg => arg.startsWith("--etag="))?.slice("--etag=".length) ?? null;
const count = [sidecar, native, compact, cache, etag !== null].filter(Boolean).length;
if (!input || !output || input.startsWith("--") || output.startsWith("--") || flags.length !== count ||
    !Number.isInteger(mib) || mib < 1 || mib > 64 || (native && (!sidecar || cache)) || (compact && !native) ||
    (etag !== null && (!sidecar || !/^"[!#-~]{1,256}"$/.test(etag)))) {
  throw new Error(`Usage: node scripts/index-pangenome.mjs input.gbz.db output.db [--cache-mib=1..64]
       node scripts/index-pangenome.mjs input.gbz.db output.pathindex.db --sidecar [--native [--compact] | --cache-mib=1..64] [--etag='"strong"']
--native requires --sidecar and cannot be combined with --cache-mib.`);
}
if (existsSync(output)) throw new Error("Output already exists. Choose a new file.");
const stride = 100;
const cacheLimit = mib * 1024 * 1024;

// Use the same traversal and anchor decoding as the browser.
async function loadReader(dir) {
  const source = new URL("../eg-browser/src/components/pangenome/gbz/", import.meta.url);
  const outfile = join(dir, "record.mjs");
  buildSync({ stdin: {
    contents: 'export { GbzRecord } from "./record"; export { decodePathAnchors } from "./codec";',
    resolveDir: fileURLToPath(source),
  }, outfile, bundle: true, format: "esm" });
  return import(pathToFileURL(outfile).href);
}

function nodeReader(db, GbzRecord) {
  const select = db.prepare("SELECT handle, edges, bwt, sequence FROM Nodes WHERE handle = ?");
  const cache = new Map();
  // A live iterator visits each inserted entry once. Starting at the beginning
  // on every eviction can rescan hundreds of thousands of deleted slots.
  const oldest = cache.entries();
  let bytes = 0;
  return handle => {
    if (cache.has(handle)) return cache.get(handle);
    const row = select.get(handle);
    if (!row) throw new Error("Missing graph node " + handle);
    const record = new GbzRecord(row);
    const count = record.runsInto([], []);
    if (!Number.isSafeInteger(count) || count > 1_000_000 || record.bytes > 64 * 1024 * 1024) {
      throw new Error("Record exceeds the supported size at node " + handle);
    }
    if (record.bytes > cacheLimit) return { record, count };
    while (bytes + record.bytes > cacheLimit) {
      const [id, entry] = oldest.next().value;
      bytes -= entry.record.bytes;
      cache.delete(id);
    }
    bytes += record.bytes;
    cache.set(handle, { record, count });
    return cache.get(handle);
  };
}

// Store only sampled positions on disk. The primary key sorts each node's
// occurrences and rejects duplicate walks and cycles.
function walkPaths(graph, db, GbzRecord) {
  const read = nodeReader(graph, GbzRecord);
  const insert = db.prepare("INSERT INTO scratch.anchors VALUES (?, ?, ?, ?)");
  const saveLength = db.prepare("INSERT INTO eg3_path_lengths VALUES (?, ?)");
  const reference = graph.prepare(`SELECT path_offset, node_handle, node_offset FROM ReferenceIndex
    WHERE path_handle = ? ORDER BY path_offset`);
  let paths = 0, visits = 0, anchors = 0, references = 0;
  for (const path of graph.prepare("SELECT * FROM Paths ORDER BY handle").iterate()) {
    const id = path.handle;
    assert.ok(Number.isInteger(id) && id >= 0 && id <= 0x7fffffff, "Invalid path handle");
    const index = path.is_indexed ? reference.iterate(id) : undefined;
    let anchor = index?.next().value;
    if (index) {
      assert.equal(anchor?.path_offset, 0, "Missing reference start on path " + id);
      references++;
    }
    let bp = 0, length = 0;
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
      if (!reverse) length = bp;
    }
    assert.equal(bp, 0, "Inconsistent forward and reverse lengths on path " + id);
    // Keep this result so opening the picker never has to read the tail of each path.
    assert.ok(Number.isSafeInteger(length) && length > 0 &&
      Number.isSafeInteger(path.fragment) && path.fragment >= 0 &&
      Number.isSafeInteger(path.fragment + length), "Invalid path bounds on path " + id);
    saveLength.run(id, length);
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

function writeIndex(db, decodePathAnchors) {
  if (!sidecar) db.exec("ALTER TABLE Nodes ADD COLUMN path_handles BLOB");
  const put = db.prepare(sidecar ? "INSERT INTO eg3_anchors (path_handles, handle) VALUES (?, ?)"
    : "UPDATE Nodes SET path_handles = ? WHERE handle = ?");
  const get = db.prepare(`SELECT path_handles FROM ${sidecar ? "eg3_anchors" : "Nodes"} WHERE handle = ?`);
  let handle, entries = [];
  function flush() {
    if (!entries.length) return;
    put.run(encode(entries), handle);
    const decoded = decodePathAnchors(get.get(handle).path_handles);
    assert.deepEqual(decoded, entries, "Invalid path index at node " + handle);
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

// An external index describes the bytes of one closed SQLite file. WAL pages
// and hot journals could make the path traversal see different bytes.
function identity() {
  const file = realpathSync(input);
  const { dev, ino, size, ctimeNs, mtimeNs } = statSync(file, { bigint: true });
  assert.ok(size > 0n && size <= 32n * 1024n ** 3n, "Sidecar input must be between 1 byte and 32 GiB");
  assert.ok(!existsSync(file + "-wal") && !existsSync(file + "-journal"),
    "Close the graph and checkpoint its journal before indexing.");
  return { dev, ino, size, ctimeNs, mtimeNs };
}

function writeChecksums(db, fd, size) {
  const blockSize = 65536;
  const block = Buffer.allocUnsafe(blockSize);
  const digests = Buffer.allocUnsafe(2048 * 32);
  const hash = createHash("sha256");
  const insert = db.prepare("INSERT INTO eg3_checksums VALUES (?, ?)");
  let part = 0, used = 0;
  for (let start = 0; start < size; start += blockSize) {
    const bytes = block.subarray(0, Math.min(blockSize, size - start));
    let offset = 0;
    while (offset < bytes.length) {
      const count = readSync(fd, bytes, offset, bytes.length - offset, start + offset);
      assert.ok(count, "Graph changed while indexing.");
      offset += count;
    }
    hash.update(bytes);
    used += createHash("sha256").update(bytes).digest().copy(digests, used);
    if (used === digests.length || start + bytes.length === size) {
      insert.run(part++, digests.subarray(0, used));
      used = 0;
    }
  }
  // Older readers stop after 100 visits, so they must reject a sparser index.
  db.prepare("INSERT INTO eg3_manifest VALUES (?, ?, ?, ?, ?)").run(compact ? 2 : 1, size, blockSize, hash.digest("hex"), etag);
}

// Build both tools before starting a potentially long traversal. Only the
// closed, unpublished copy is opened for writing by the packer.
function buildNative(dir) {
  const compiler = process.env.CXX || "c++";
  for (const name of ["walk", "pack"]) {
    const source = fileURLToPath(new URL(`./pangenome/${name}.cpp`, import.meta.url));
    execFileSync(compiler, ["-O3", "-std=c++17", "-pthread", source, "-lsqlite3", "-o", join(dir, name)],
      { stdio: "inherit" });
  }
}

function runNative(dir, copy, paths) {
  function run(name, file) {
    const args = name === "walk" && compact ? [file, dir, "--compact"] : [file, dir];
    return JSON.parse(execFileSync(join(dir, name), args,
      { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] }));
  }
  const stats = run("walk", input);
  assert.equal(stats.paths, paths, "Native walk path count mismatch");
  assert.ok(Number.isSafeInteger(stats.anchors) && stats.anchors >= 2 * paths &&
    Number.isSafeInteger(stats.visits) && stats.visits >= stats.anchors, "Invalid native walk counts");
  const packed = run("pack", copy);
  assert.equal(packed.paths, paths, "Native path count mismatch");
  assert.equal(packed.anchors, stats.anchors, "Native anchor count mismatch");
  assert.ok(Number.isSafeInteger(packed.nodes) && packed.nodes > 0 && packed.nodes <= stats.anchors,
    "Invalid native node count");
  return { ...stats, nodes: packed.nodes };
}

async function prepare(dir) {
  const copy = join(dir, "indexed.db");
  const before = sidecar && identity();
  const fd = sidecar ? openSync(input, "r") : undefined;
  let source, db, stats;
  try {
    if (sidecar) {
      const modes = Buffer.alloc(2);
      assert.ok(readSync(fd, modes, 0, 2, 18) === 2 && !modes.includes(2),
        "Use a standalone graph with SQLite journal_mode=DELETE instead of WAL.");
    }
    source = new DatabaseSync(input, { readOnly: true });
    source.exec("PRAGMA trusted_schema=OFF");
    if (sidecar) source.exec("BEGIN");
    assert.equal(source.prepare("SELECT value FROM Tags WHERE key='version'").get()?.value,
      "GBZ-base version 4", "Expected a GBZ-base version 4 database");
    assert.ok(!source.prepare("SELECT 1 FROM pragma_table_info('Nodes') WHERE name='path_handles'").get(),
      "Input already has path_handles. Start from the original GBZ-base file.");
    assert.ok(!source.prepare("SELECT 1 FROM sqlite_schema WHERE type IN ('trigger', 'view')").get(),
      "Unexpected triggers or views in input");
    if (native) buildNative(dir);
    if (!sidecar) await backup(source, copy);
    db = new DatabaseSync(copy);
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA journal_mode=DELETE; PRAGMA cache_size=-16384");
    if (!native) {
      db.prepare("ATTACH DATABASE ? AS scratch").run(join(dir, "positions.db"));
      db.exec(`PRAGMA scratch.cache_size=-16384;
        CREATE TABLE scratch.anchors (node INTEGER, nodeOffset INTEGER, seqId INTEGER, bpOffset INTEGER,
          PRIMARY KEY (node, nodeOffset)) WITHOUT ROWID`);
    }
    db.exec(`BEGIN;
      CREATE TABLE eg3_path_lengths (path_handle INTEGER PRIMARY KEY,
        length_bp INTEGER NOT NULL CHECK (length_bp > 0)) STRICT`);
    if (sidecar) {
      db.exec(`CREATE TABLE Paths (handle INTEGER PRIMARY KEY, sample TEXT NOT NULL, contig TEXT NOT NULL,
          haplotype INTEGER NOT NULL, fragment INTEGER NOT NULL, is_indexed INTEGER NOT NULL,
          fw_node INTEGER NOT NULL, fw_offset INTEGER NOT NULL) STRICT;
        CREATE TABLE eg3_anchors (handle INTEGER PRIMARY KEY, path_handles BLOB NOT NULL) STRICT;
        CREATE TABLE eg3_manifest (format INTEGER PRIMARY KEY, byte_size INTEGER NOT NULL,
          block_size INTEGER NOT NULL, sha256 TEXT NOT NULL, etag TEXT) STRICT;
        CREATE TABLE eg3_checksums (part INTEGER PRIMARY KEY, digests BLOB NOT NULL) STRICT`);
      writeChecksums(db, fd, Number(before.size));
      const insert = db.prepare("INSERT INTO Paths VALUES (?, ?, ?, ?, ?, ?, ?, ?)");
      for (const path of source.prepare("SELECT * FROM Paths ORDER BY handle").iterate()) {
        insert.run(path.handle, path.sample, path.contig, path.haplotype,
          path.fragment, path.is_indexed, path.fw_node, path.fw_offset);
      }
    }
    if (native) {
      const paths = db.prepare("SELECT COUNT(*) AS n FROM Paths").get().n;
      assert.ok(paths > 0, "No paths to index");
      db.exec("COMMIT");
      db.close();
      db = undefined;
      // Keep source's read transaction open until the index is complete.
      stats = runNative(dir, copy, paths);
      db = new DatabaseSync(copy);
      db.exec("PRAGMA trusted_schema=OFF; BEGIN");
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM eg3_path_lengths JOIN Paths ON path_handle=handle").get().n,
        paths, "Missing native path lengths");
      assert.equal(db.prepare("SELECT COUNT(*) AS n FROM eg3_anchors").get().n,
        stats.nodes, "Missing native anchor rows");
    } else {
      const { GbzRecord, decodePathAnchors } = await loadReader(dir);
      stats = walkPaths(sidecar ? source : db, db, GbzRecord);
      writeIndex(db, decodePathAnchors);
    }
    // Cover the picker and seek straight to the selected reference fragment on pan.
    db.exec("CREATE INDEX eg3_path_lookup ON Paths(sample, haplotype, contig, fragment, is_indexed)");
    db.exec("COMMIT");
  } finally {
    db?.close();
    source?.close();
    if (fd !== undefined) closeSync(fd);
  }
  if (sidecar) assert.deepEqual(identity(), before, "Graph changed while indexing. Rebuild the sidecar.");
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
