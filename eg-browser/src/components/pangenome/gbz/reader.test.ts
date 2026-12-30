import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { expect, it, vi } from "vitest";
import { buildAnchors, MAX_UNINDEXED_BYTES } from "./anchors";
import { listHaplotypes, pathBounds, pathLength } from "./bounds";
import { decodePathAnchors } from "./codec";
import { installFileVfs } from "./fileVfs";
import { GbzRecord } from "./record";
import { SqliteWasmGbzSource } from "./sqliteWasmSource";
import { queryInterval } from "./subgraph";

it("reads the upstream GBZ-base example in place with temporary path positions", async () => {
  const input = readFileSync(new URL("../example/micb-kir3dl1.gbz.db", import.meta.url));
  const sqlite3 = await sqlite3InitModule();
  const graph = SqliteWasmGbzSource.open(sqlite3, installFileVfs(sqlite3), {
    size: input.byteLength,
    read: (start, size) => input.subarray(start, start + size),
  });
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
  function open() {
    const data = readFileSync(output);
    return SqliteWasmGbzSource.open(sqlite3, vfs, {
      size: data.length, read: (start, size) => data.subarray(start, start + size),
    });
  }
  function edit(sql: string) {
    // The CLI uses Node 22's SQLite module, absent from the app's Node 20 types.
    const { DatabaseSync } = createRequire(import.meta.url)("node:sqlite");
    const db = new DatabaseSync(output);
    try { db.exec(sql); } finally { db.close(); }
  }
  const ref = { sample: "CHM13", contig: "chr6", haplotype: 0 };
  try {
    execFileSync(process.execPath, [
      fileURLToPath(new URL("../../../../../scripts/index-pangenome.mjs", import.meta.url)),
      fileURLToPath(new URL("../example/micb-kir3dl1.gbz.db", import.meta.url)), output,
    ]);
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

    edit(`DELETE FROM eg3_path_lengths WHERE path_handle=0;
      UPDATE eg3_path_lengths SET length_bp=9007199254740991 WHERE path_handle=1`);
    const partial = open();
    try {
      expect(() => pathBounds(partial, ref)).toThrow(/path length/);
      expect(() => pathBounds(partial, { ...ref, sample: "GRCh38" })).toThrow(/path length/);
    } finally { partial.close(); }

    edit("DROP TABLE eg3_path_lengths");
    const legacy = open();
    try {
      expect(legacy.listPaths().map(path => pathLength(legacy, path))).toEqual(lengths);
    } finally { legacy.close(); }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

const path = { handle: 7, forward: { node: 2, offset: 0 }, reverse: { node: 5, offset: 0 } };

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
