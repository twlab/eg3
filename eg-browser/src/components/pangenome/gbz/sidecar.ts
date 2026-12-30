import { sha256 } from "@noble/hashes/sha2";
import type { Database, Sqlite3Static } from "@sqlite.org/sqlite-wasm";
import { BLOCK_SIZE, type FileVfs, type SliceReader } from "./fileVfs";
import { indexMismatch } from "./remote";

const invalid = "Invalid or unsupported EG3 path index. Rebuild it from the original graph.";
const PART_SIZE = 2048 * 32;

export function readIndexManifest(db: Database) {
  const rows = db.exec({
    sql: "SELECT format, byte_size, block_size, sha256, etag FROM eg3_manifest LIMIT 2",
    rowMode: "object", returnValue: "resultRows",
  });
  const row = rows[0];
  if (rows.length !== 1 || (row.format !== 1 && row.format !== 2) || row.block_size !== BLOCK_SIZE ||
      typeof row.byte_size !== "number" || !Number.isSafeInteger(row.byte_size) ||
      row.byte_size < 100 || row.byte_size > 32 * 1024 ** 3 ||
      typeof row.sha256 !== "string" || !/^[0-9a-f]{64}$/.test(row.sha256) ||
      (row.etag !== null && (typeof row.etag !== "string" || !/^"[!#-~]{1,256}"$/.test(row.etag)))) {
    throw new Error(invalid);
  }
  return { format: row.format, size: row.byte_size, etag: row.etag, sourceHash: row.sha256 };
}

// A part covers 128 MiB of graph data. Load only the parts touched by
// the current view when the two databases have independent Wasm heaps.
// A shared SQLite engine must never run another query from inside xRead.
function checksums(db: Database, size: number, lazy: boolean) {
  const length = Math.ceil(size / BLOCK_SIZE) * 32;
  const parts = new Map<number, Uint8Array>();
  function read(part: number) {
    const cached = parts.get(part);
    if (cached) return cached;
    const bytes = db.selectValue(
      "SELECT digests FROM eg3_checksums WHERE part = ? AND length(digests) = ?",
      [part, Math.min(PART_SIZE, length - part * PART_SIZE)],
    );
    if (!(bytes instanceof Uint8Array)) throw new Error(invalid);
    if (lazy && parts.size >= 8) parts.delete(parts.keys().next().value!);
    parts.set(part, bytes);
    return bytes;
  }
  if (!lazy) {
    const count = Math.ceil(length / PART_SIZE);
    if (db.selectValue("SELECT count(*) FROM eg3_checksums") !== count) throw new Error(invalid);
    for (let i = 0; i < count; i++) read(i);
  }
  return (at: number) => {
    const bytes = read(Math.floor(at / PART_SIZE));
    const offset = at % PART_SIZE;
    return bytes.subarray(offset, offset + 32);
  };
}

export function openSidecar(sqlite: Sqlite3Static, vfs: FileVfs, reader: SliceReader) {
  const path = vfs.add(reader);
  let connection: Database | undefined;
  const close = () => {
    connection?.close();
    vfs.remove(path);
  };
  try {
    const db = connection = new sqlite.oo1.DB({ filename: path, flags: "r", vfs: vfs.name });
    db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA cache_size=-4096");
    const version = readIndexManifest(db);
    return {
      db, reader, version, close,
      verify(graph: SliceReader, graphEngine = sqlite): SliceReader {
        if (graph.size !== version.size) throw new Error(indexMismatch);
        const hashes = checksums(db, graph.size, graphEngine !== sqlite);
        function block(offset: number) {
          const length = Math.min(BLOCK_SIZE, graph.size - offset);
          const data = graph.read(offset, length);
          const expected = hashes(offset / BLOCK_SIZE * 32);
          if (data.length !== length || !sha256(data).every((b, i) => b === expected[i])) {
            throw new Error(indexMismatch);
          }
          return data;
        }
        // The signature check reads 16 bytes. Verify and reuse the entire
        // first block. Subsequent VFS reads are always block aligned.
        const first = block(0);
        return {
          size: graph.size,
          read(offset, length) {
            if (offset + length <= first.length) return first.subarray(offset, offset + length);
            if (offset % BLOCK_SIZE || length !== Math.min(BLOCK_SIZE, graph.size - offset)) throw new Error(invalid);
            return block(offset);
          },
        };
      },
    };
  } catch {
    close();
    throw reader.failure ?? new Error(invalid);
  }
}
