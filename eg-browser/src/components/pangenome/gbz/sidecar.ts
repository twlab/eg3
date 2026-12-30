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

// Read before SQLite enters the graph's synchronous VFS callback. Running a
// second SQL query from inside xRead would re-enter the same Wasm instance.
function checksums(db: Database, size: number) {
  const result = new Uint8Array(Math.ceil(size / BLOCK_SIZE) * 32);
  const parts = db.prepare("SELECT part, length(digests), digests FROM eg3_checksums ORDER BY part");
  try {
    for (let at = 0; at < result.length; at += PART_SIZE) {
      if (!parts.step() || parts.get(0) !== at / PART_SIZE ||
          parts.get(1) !== Math.min(result.length - at, PART_SIZE)) throw new Error(invalid);
      const bytes = parts.get(2);
      if (!(bytes instanceof Uint8Array)) throw new Error(invalid);
      result.set(bytes, at);
    }
    if (parts.step()) throw new Error(invalid);
  } finally {
    parts.finalize();
  }
  return result;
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
      verify(graph: SliceReader): SliceReader {
        if (graph.size !== version.size) throw new Error(indexMismatch);
        const hashes = checksums(db, graph.size);
        function block(offset: number) {
          const length = Math.min(BLOCK_SIZE, graph.size - offset);
          const data = graph.read(offset, length);
          const at = offset / BLOCK_SIZE * 32;
          if (data.length !== length || !sha256(data).every((b, i) => b === hashes[at + i])) {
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
