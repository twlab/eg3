import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { copyFileSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import sqlite3InitModule, { type Database } from "@sqlite.org/sqlite-wasm";
import { expect, it, vi } from "vitest";
import { compactIndex, copyEmbeddedExample, example, originalIndex } from "../../../../../scripts/fixtures/pangenome/files.mjs";
import { exampleRegions } from "../comparison";
import { buildAnchors, MAX_UNINDEXED_BYTES } from "./anchors";
import { listHaplotypes, pathBounds, pathLength } from "./bounds";
import { decodePathAnchors, type Pos } from "./codec";
import { BLOCK_SIZE, installFileVfs } from "./fileVfs";
import { openSidecar } from "./sidecar";
import { GbzRecord } from "./record";
import { SqliteWasmGbzSource } from "./sqliteWasmSource";
import { RecordCache, type GbzSource } from "./store";
import { queryInterval } from "./subgraph";
import { VisitLimitError } from "./visitLimit";

function reader(file: string) {
  const bytes = readFileSync(file);
  return { size: bytes.length, read: (start: number, size: number) => bytes.subarray(start, start + size) };
}

it("distinguishes a visit budget stop from an invalid graph and keeps the reader usable", async () => {
  const sqlite3 = await sqlite3InitModule();
  const graph = SqliteWasmGbzSource.open(sqlite3, installFileVfs(sqlite3), reader(example));
  const runs = vi.spyOn(GbzRecord.prototype, "runsInto");
  const query = () => queryInterval(graph, { sample: "GRCh38", haplotype: 0, ...exampleRegions.hg38.MICB });
  try {
    runs.mockReturnValueOnce(8_000_001);
    expect(query).toThrow(VisitLimitError);
    runs.mockReturnValueOnce(Number.NaN);
    expect(query).toThrow("Invalid graph visit count");
    expect(query().paths.length).toBeGreaterThan(0);
  } finally {
    runs.mockRestore();
    graph.close();
  }
});

function edit(file: string, sql: string) {
  // Tests use Node 22's SQLite module, absent from the app's Node 20 types.
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
  const db = new DatabaseSync(file);
  try { db.exec(sql); } finally { db.close(); }
}

it("reads the upstream GBZ-base example in place with temporary path positions", async () => {
  const sqlite3 = await sqlite3InitModule();
  const graph = SqliteWasmGbzSource.open(sqlite3, installFileVfs(sqlite3), reader(example));
  try {
    const ref = { sample: "CHM13", contig: "chr6", haplotype: 0 };
    expect(listHaplotypes(graph).filter(row => row.isReference)).toHaveLength(4);
    expect(pathBounds(graph, ref)?.fragments).toEqual([{ start: 31350872, end: 31363898 }]);
    expect(pathBounds(graph, { ...ref, haplotype: 1 })).toBeNull();
    const request = {
      ...ref, start: 31355500, end: 31358700,
      context: 32, walkOn: true, haplotypes: ["HG00438#1", "HG00438#2"],
    };
    const result = queryInterval(graph, request);
    // Expected intervals also checked against the separately indexed copy.
    expect(result.paths.map(p => p.name).sort()).toEqual([
      "CHM13#0#chr6[31355396-31358793]",
      "HG00438#1#JAHBCB010000040.1[24786229-24789616]",
      "HG00438#2#JAHBCA010000042.1[24915097-24918487]",
    ]);
    expect(() => queryInterval(graph, { ...request, haplotype: 1 })).toThrow("CHM13#1#chr6");
    expect(graph.haplotypeHandles("HG00438", 1)).toEqual(new Set([2, 93]));
    const list = vi.spyOn(graph, "listPaths");
    const handles = vi.spyOn(graph, "haplotypeHandles");
    const missing = { ...request, haplotypes: ["unknown#sample#1", "HG00438#01", "bad"] };
    queryInterval(graph, missing);
    queryInterval(graph, missing);
    expect(list).not.toHaveBeenCalled();
    expect(handles).toHaveBeenCalledExactlyOnceWith("unknown#sample", 1);
  } finally {
    graph.close();
  }
});

it("reads verified fragment lengths without walking nodes and falls back for older indexed files", async () => {
  const sqlite3 = await sqlite3InitModule();
  const vfs = installFileVfs(sqlite3);
  const dir = mkdtempSync(join(tmpdir(), "eg3-lengths-"));
  const output = join(dir, "indexed.db");
  const open = () => SqliteWasmGbzSource.open(sqlite3, vfs, reader(output));
  const ref = { sample: "CHM13", contig: "chr6", haplotype: 0 };
  try {
    copyEmbeddedExample(output);
    const indexed = open();
    let lengths: number[];
    try {
      const records = vi.spyOn(indexed, "getRecord");
      const checkpoints = vi.spyOn(indexed, "indexedPosition");
      expect(pathBounds(indexed, ref)?.end).toBe(31363898);
      lengths = indexed.listPaths().map(path => pathLength(indexed, path));
      expect(records).not.toHaveBeenCalled();
      expect(checkpoints).not.toHaveBeenCalled();
    } finally { indexed.close(); }

    edit(output, `DELETE FROM eg3_path_lengths WHERE path_handle=0;
      UPDATE eg3_path_lengths SET length_bp=9007199254740991 WHERE path_handle=1`);
    const partial = open();
    try {
      expect(() => pathBounds(partial, ref)).toThrow(/path length/);
      expect(() => pathBounds(partial, { ...ref, sample: "GRCh38" })).toThrow(/path length/);
    } finally { partial.close(); }

    edit(output, "DROP TABLE eg3_path_lengths");
    const legacy = open();
    try {
      expect(legacy.listPaths().map(path => pathLength(legacy, path))).toEqual(lengths);
    } finally { legacy.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

it("matches both embedded and temporary indexes using only the sidecar for path lookup", async () => {
  const sqlite3 = await sqlite3InitModule();
  const vfs = installFileVfs(sqlite3);
  const dir = mkdtempSync(join(tmpdir(), "eg3-sidecar-"));
  const embedded = join(dir, "embedded.db");
  const external = join(dir, "external.pathindex.db");
  function withIndex(check: (db: Database) => void) {
    const filename = vfs.add(reader(external));
    const db = new sqlite3.oo1.DB({ filename, flags: "r", vfs: vfs.name });
    try {
      check(db);
      expect(db.isOpen()).toBe(true);
      expect(db.openStatementCount()).toBe(0);
    } finally {
      db.close();
      vfs.remove(filename);
    }
  }
  const open = (file: string, index?: Database) => SqliteWasmGbzSource.open(sqlite3, vfs, reader(file), index);
  function compare(graph: SqliteWasmGbzSource) {
    try {
      const list = vi.spyOn(graph, "listPaths");
      const haplotypes = listHaplotypes(graph);
      const ref = { sample: "GRCh38", haplotype: 0 };
      const windows = [exampleRegions.hg38.MICB, exampleRegions.hg38.KIR3DL1].map(locus => ({
        bounds: pathBounds(graph, { ...ref, contig: locus.contig }),
        result: queryInterval(graph, { ...ref, ...locus, context: 32, walkOn: true, haplotypes: ["HG00438#1", "HG00438#2"] }),
      }));
      expect(list).not.toHaveBeenCalled();
      return { haplotypes, windows };
    } finally { graph.close(); }
  }
  try {
    copyEmbeddedExample(embedded);
    copyFileSync(originalIndex, external);
    const expected = compare(open(example));
    expect(compare(open(embedded))).toEqual(expected);
    withIndex(db => {
      expect(() => open(embedded, db)).toThrow(/original GBZ-base version 4/);
      const records = vi.spyOn(SqliteWasmGbzSource.prototype, "getRecord");
      try {
        const graph = open(example, db);
        expect(graph.anchorLimit).toBe(100);
        expect(records).not.toHaveBeenCalled();
        expect(compare(graph)).toEqual(expected);
      } finally { records.mockRestore(); }
    });
    copyFileSync(compactIndex, external);
    withIndex(db => {
      const graph = open(example, db);
      expect(graph.anchorLimit).toBe(512);
      expect(compare(graph)).toEqual(expected);
    });
    edit(external, "UPDATE eg3_anchors SET path_handles=x'0100' WHERE handle=(SELECT min(handle) FROM eg3_anchors)");
    withIndex(db => expect(() => open(example, db)).toThrow(/path_handles/));
    edit(external, "DELETE FROM eg3_anchors");
    withIndex(db => expect(() => open(example, db)).toThrow(/invalid path index/));
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}, 20000);

it("validates the index format, every fetched graph block and the short last block", async () => {
  const sqlite = await sqlite3InitModule();
  const vfs = installFileVfs(sqlite);
  const dir = mkdtempSync(join(tmpdir(), "eg3-versions-"));
  const output = join(dir, "example.pathindex.db");
  const original = reader(example);
  try {
    copyFileSync(originalIndex, output);
    const open = () => openSidecar(sqlite, vfs, reader(output));
    const index = open();
    try {
      expect(index.version.etag).toBe('"one"');
      expect(() => index.verify({ ...original, size: original.size + 1 })).toThrow(/do not match/);
      const last = Math.floor(original.size / BLOCK_SIZE) * BLOCK_SIZE;
      const tail = original.size - last;
      expect(index.verify(original).read(last, tail)).toEqual(original.read(last, tail));
      const changed = (at: number) => ({
        size: original.size,
        read(start: number, size: number) {
          const bytes = Uint8Array.from(original.read(start, size));
          if (start === at) bytes[size - 1] ^= 1;
          return bytes;
        },
      });
      expect(() => index.verify(changed(0))).toThrow(/do not match/);
      const later = index.verify(changed(last));
      expect(() => later.read(last, tail)).toThrow(/do not match/);
    } finally { index.close(); }
    copyFileSync(compactIndex, output);
    const compact = open();
    try {
      expect(compact.version.format).toBe(2);
      expect(compact.verify(original).read(0, 16)).toEqual(original.read(0, 16));
    } finally { compact.close(); }
    edit(output, "DELETE FROM eg3_checksums");
    const incomplete = open();
    try {
      expect(() => incomplete.verify(original)).toThrow(/unsupported EG3/);
    } finally { incomplete.close(); }
    edit(output, "UPDATE eg3_manifest SET etag='*'");
    expect(open).toThrow(/unsupported EG3/);
    edit(output, "UPDATE eg3_manifest SET etag=NULL, format=3");
    expect(open).toThrow(/unsupported EG3/);
  } finally { rmSync(dir, { recursive: true, force: true }); }
});

// Test the browser decoder against real outputs of the standalone tool.
// Start both walks from the graph itself so the index cannot supply the answer.
it.each([
  [1, originalIndex, 3588],
  [2, compactIndex, 1376],
] as const)("decodes all sampled positions in both directions for format %i", async (format, file, expected) => {
  const sqlite = await sqlite3InitModule();
  const vfs = installFileVfs(sqlite);
  const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
  const source = new DatabaseSync(example, { readOnly: true });
  const index = openSidecar(sqlite, vfs, reader(file));
  try {
    expect(index.version.format).toBe(format);
    const graph = SqliteWasmGbzSource.open(sqlite, vfs, index.verify(reader(example)), index.db);
    try {
      const records = new RecordCache(graph);
      const paths = source.prepare("SELECT * FROM Paths").all();
      expect(paths).toHaveLength(169);
      let seen = 0, visits = 0, longest = 0;
      for (const path of paths) {
        const length = graph.storedPathLength(path.handle)!;
        for (const reverse of [0, 1]) {
          const key = reverse ? "rev" : "fw";
          let pos: Pos | null = { node: path[key + "_node"], offset: path[key + "_offset"] };
          let bp = reverse ? length : 0, step = 0, last = 0;
          while (pos) {
            assert(++visits <= 307248, "unexpected visit or cycle");
            const record: GbzRecord = records.get(pos.node)!;
            if (reverse) bp -= record.sequenceLength;
            const next: Pos | null = record.lf(pos.offset);
            const anchor = record.anchorAt(pos.offset);
            if (!step || !next || (path.is_indexed && step % 100 === 0)) assert.ok(anchor);
            if (anchor) {
              assert.equal(anchor.seqId, path.handle * 2 + reverse);
              assert.equal(anchor.bpOffset, bp);
              longest = Math.max(longest, step - last);
              last = step;
              ++seen;
            }
            assert(step - last < (path.is_indexed ? 100 : graph.anchorLimit));
            if (!reverse) bp += record.sequenceLength;
            pos = next;
            ++step;
          }
          expect(bp).toBe(reverse ? 0 : length);
        }
      }
      expect(visits).toBe(307248);
      expect(seen).toBe(expected);
      expect(longest).toBeLessThanOrEqual(graph.anchorLimit);
      if (format === 2) expect(longest).toBeGreaterThan(100);
    } finally { graph.close(); }
  } finally {
    index.close();
    source.close();
  }
});

it("names both donor orientations past a narrow window within the compact sampling bound", () => {
  // Three paths share one-base nodes. The window starts just after a donor
  // sample, so the next one can be 511 visits past the visible node.
  const paths = [0, 1, 2].map(handle => ({
    sample: handle ? "donor" : "ref", contig: "chr1", haplotype: handle, handle,
    fragment: 0, isIndexed: handle === 0, fwNode: 2, fwOffset: handle,
  }));
  function query(distance: number, anchorLimit?: 100 | 512) {
    const graph: GbzSource = {
      anchorLimit,
      findPath: () => paths[0],
      getPath: id => paths[id] ?? null,
      listPaths: () => paths,
      indexedPosition: () => ({ node: 2, offset: 0, pathOffset: 0 }),
      getRecord(handle) {
        const step = (handle - 2) / 2;
        const next = handle === 3 || step === distance ? 0 : handle + 2;
        const encoded = next < 128 ? [next] : [128 | (next & 127), next >> 7];
        return new GbzRecord({
          handle, edges: Uint8Array.of(1, ...encoded, 0), bwt: Uint8Array.of(2),
          sequence: Uint8Array.of(1), pathHandles: null,
        }, step === 0 ? [{ nodeOffset: 0, seqId: 0, bpOffset: 0 }] : step === distance ? [
          { nodeOffset: 1, seqId: 2, bpOffset: 10 + distance },
          { nodeOffset: 2, seqId: 5, bpOffset: 800 - distance },
        ] : []);
      },
    };
    return queryInterval(graph, { ...paths[0], start: 0, end: 1 }).paths.slice(1);
  }
  const expected = [
    expect.objectContaining({ name: "donor#1#chr1[10-11]", backward: false }),
    expect.objectContaining({ name: "donor#2#chr1[800-801]", backward: true }),
  ];
  expect(query(99)).toEqual(expected);
  expect(query(511, 512)).toEqual(expected);
  for (const anonymous of [query(511, 100), query(513, 512)]) {
    expect(anonymous.map(p => p.path_handle)).toEqual([undefined, undefined]);
  }
});

it("decodes sampled path positions and rejects a truncated index instead of dropping samples", () => {
  expect(decodePathAnchors(Uint8Array.of(1, 0, 0, 130, 1, 4, 10, 33))).toEqual([
    { nodeOffset: 4, seqId: 10, bpOffset: 163 },
  ]);
  expect(() => decodePathAnchors(Uint8Array.of(2, 0, 0, 0, 4, 10, 33))).toThrow(/path_handles/);
});

function node(handle: number, next: number, length: number) {
  return new GbzRecord({
    handle, edges: Uint8Array.of(1, next, 0), bwt: Uint8Array.of(0),
    sequence: Uint8Array.of(length === 2 ? 7 : 1), pathHandles: null,
  });
}

const path = { handle: 7, forward: { node: 2, offset: 0 }, reverse: { node: 5, offset: 0 } };

it("indexes both terminal visits and stores reverse positions on the forward axis", () => {
  const records = [node(2, 4, 1), node(4, 0, 2), node(5, 3, 2), node(3, 0, 1)];
  const lookup = (id: number) => records.find(r => r.handle === id) ?? null;
  const index = buildAnchors(1024, [path], lookup);
  expect(index.get(2)).toEqual([{ nodeOffset: 0, seqId: 14, bpOffset: 0 }]);
  expect(index.get(4)).toEqual([{ nodeOffset: 0, seqId: 14, bpOffset: 1 }]);
  expect(index.get(5)).toEqual([{ nodeOffset: 0, seqId: 15, bpOffset: 1 }]);
  expect(index.get(3)).toEqual([{ nodeOffset: 0, seqId: 15, bpOffset: 0 }]);
  expect(() => buildAnchors(1024, [path, path], lookup)).toThrow(/Multiple walks/);
});

it("rejects oversized, empty and broken paths before reporting absent haplotypes", () => {
  const read = vi.fn(() => null);
  expect(() => buildAnchors(MAX_UNINDEXED_BYTES + 1, [path], read)).toThrow(/too large/);
  expect(() => buildAnchors(0, [], read)).toThrow(/no graph paths/);
  expect(read).not.toHaveBeenCalled();
  expect(() => buildAnchors(1024, [path], read)).toThrow(/missing node/);
});

it("loads only touched checksum parts across independent SQLite engines and verifies late reads", async () => {
  const graphEngine = await sqlite3InitModule();
  const indexEngine = await sqlite3InitModule();
  const dir = mkdtempSync(join(tmpdir(), "eg3-lazy-"));
  const output = join(dir, "two-parts.db");
  // Simulate a graph just over 128 MiB without allocating the whole file.
  const last = 2048 * BLOCK_SIZE;
  const first = Buffer.alloc(BLOCK_SIZE, 1);
  const tail = Buffer.alloc(29, 2);
  const digest = (data: Buffer) => createHash("sha256").update(data).digest("hex");
  const graph = {
    size: last + tail.length,
    read(offset: number) { return offset === 0 ? first : tail; },
  };
  try {
    copyFileSync(compactIndex, output);
    edit(output, `UPDATE eg3_manifest SET byte_size=${graph.size};
      UPDATE eg3_checksums SET digests=x'${digest(first)}${"00".repeat(2047 * 32)}';
      INSERT INTO eg3_checksums VALUES(1,x'${digest(tail)}')`);
    const vfs = installFileVfs(indexEngine);
    const open = () => openSidecar(indexEngine, vfs, reader(output));
    const index = open();
    try {
      const fetchPart = vi.spyOn(index.db, "selectValue");
      const verified = index.verify(graph, graphEngine);
      expect(fetchPart).toHaveBeenCalledTimes(1);
      expect(verified.read(last, tail.length)).toEqual(tail);
      expect(fetchPart).toHaveBeenCalledTimes(2);
      tail[1] ^= 1;
      expect(() => verified.read(last, tail.length)).toThrow(/do not match/);
      expect(fetchPart).toHaveBeenCalledTimes(2);
    } finally { index.close(); }
    edit(output, "DELETE FROM eg3_checksums WHERE part=1");
    const broken = open();
    try {
      const verified = broken.verify(graph, graphEngine);
      expect(() => verified.read(last, tail.length)).toThrow(/unsupported EG3/);
      expect(() => broken.verify(graph)).toThrow(/unsupported EG3/);
    } finally { broken.close(); }
  } finally { rmSync(dir, { recursive: true, force: true }); }
});
