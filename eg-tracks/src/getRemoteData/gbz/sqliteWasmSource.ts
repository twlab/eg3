import type {
  Database,
  PreparedStatement,
  Sqlite3Static,
} from "@sqlite.org/sqlite-wasm";

import { GbzRecord } from "./record";
import type {
  GbzPath,
  GbzSource,
  HaplotypeRow,
  IndexedPosition,
} from "./store";
import type { FileVfs, FileVfsStats, SliceReader } from "./fileVfs";

/* ══════════════════════════════════════════════════════════════════════════
   A GbzSource over the official SQLite wasm build, reading through a
   `SliceReader` rather than from a copy of the database in memory.

   The statements are the same five as every other source - they mirror what
   gbz-base prepares in db.rs - and this class exists for one reason: SQLite's
   `oo1` API is synchronous, so `GbzSource` stays synchronous and the reader
   above it is untouched. wa-sqlite would have been the more obvious choice and
   is not usable here: its JS API returns promises throughout, which would
   have meant making `queryInterval` and the whole walk async.
   ══════════════════════════════════════════════════════════════════════════ */

const FIND_PATH = `SELECT handle, sample, contig, haplotype, fragment, is_indexed, fw_node, fw_offset
  FROM Paths WHERE sample = ? AND contig = ? AND haplotype = ? AND fragment <= ?
  ORDER BY fragment DESC LIMIT 1`;

const GET_PATH = `SELECT handle, sample, contig, haplotype, fragment, is_indexed, fw_node, fw_offset
  FROM Paths WHERE handle = ?`;

const LIST_PATHS = `SELECT handle, sample, contig, haplotype, fragment, is_indexed, fw_node, fw_offset
  FROM Paths ORDER BY handle`;

/* The start page's list, grouped where the rows are. In the order of each
   haplotype's first path, which is the order grouping LIST_PATHS's rows one
   by one gives. */
const HAPLOTYPE_ROWS = `SELECT sample, contig, haplotype, MAX(is_indexed), COUNT(*)
  FROM Paths GROUP BY sample, haplotype, contig ORDER BY MIN(handle)`;

const PATHS_NAMED = `SELECT handle, sample, contig, haplotype, fragment, is_indexed, fw_node, fw_offset
  FROM Paths WHERE sample = ? AND contig = ? AND haplotype = ? ORDER BY fragment`;

const INDEXED_POSITION = `SELECT path_offset, node_handle, node_offset FROM ReferenceIndex
  WHERE path_handle = ? AND path_offset <= ? ORDER BY path_offset DESC LIMIT 1`;

const GET_RECORD = `SELECT edges, bwt, sequence, path_handles, next FROM Nodes WHERE handle = ?`;

type Row = Record<string, unknown>;

const toPath = (row: Row): GbzPath => ({
  handle: Number(row.handle),
  sample: String(row.sample),
  contig: String(row.contig),
  haplotype: Number(row.haplotype),
  fragment: Number(row.fragment),
  isIndexed: Number(row.is_indexed) !== 0,
  fwNode: Number(row.fw_node),
  fwOffset: Number(row.fw_offset),
});

/** The row a path statement stands on, read by column number: reading it
    by column name (`get({})`) asks SQLite for every column's name again at
    every row, which for the 94,554 paths of HPRC v2 was most of the time the
    list took. The columns are LIST_PATHS's, in its order. */
const pathAt = (statement: PreparedStatement): GbzPath => ({
  handle: Number(statement.getInt(0)),
  sample: String(statement.getString(1)),
  contig: String(statement.getString(2)),
  haplotype: Number(statement.getInt(3)),
  fragment: Number(statement.getInt(4)),
  isIndexed: Number(statement.getInt(5)) !== 0,
  fwNode: Number(statement.getInt(6)),
  fwOffset: Number(statement.getInt(7)),
});

/** Runs a prepared statement for one row, or null when there is none. */
function one(
  statement: PreparedStatement,
  params: readonly (string | number)[],
): Row | null {
  statement.reset();
  statement.bind(params);
  const row = statement.step() ? (statement.get({}) as Row) : null;
  statement.reset();
  return row;
}

export class SqliteWasmGbzSource implements GbzSource {
  private readonly statements: PreparedStatement[] = [];
  private readonly findPathStmt: PreparedStatement;
  private readonly getPathStmt: PreparedStatement;
  private readonly listPathsStmt: PreparedStatement;
  private readonly haplotypeRowsStmt: PreparedStatement;
  private readonly pathsNamedStmt: PreparedStatement;
  private readonly indexedStmt: PreparedStatement;
  private readonly recordStmt: PreparedStatement;

  private constructor(
    private readonly db: Database,
    private readonly vfs: FileVfs,
    private readonly path: string,
  ) {
    const prepare = (sql: string) => {
      const statement = db.prepare(sql);
      this.statements.push(statement);
      return statement;
    };
    this.findPathStmt = prepare(FIND_PATH);
    this.getPathStmt = prepare(GET_PATH);
    this.listPathsStmt = prepare(LIST_PATHS);
    this.haplotypeRowsStmt = prepare(HAPLOTYPE_ROWS);
    this.pathsNamedStmt = prepare(PATHS_NAMED);
    this.indexedStmt = prepare(INDEXED_POSITION);
    this.recordStmt = prepare(GET_RECORD);
  }

  /**
   * create a connection between sqlite and the db file uploaded by the user
   *
   * also able to cache the fetched region and save it in the storage layer (OPFS) private to website
   */
  static open(
    sqlite3: Sqlite3Static,
    vfs: FileVfs,
    reader: SliceReader,
  ): SqliteWasmGbzSource {
    const path = vfs.add(reader);
    const db = new sqlite3.oo1.DB({
      filename: path,
      flags: "r",
      vfs: vfs.name,
    });
    try {
      db.exec("PRAGMA cache_size = -32768");
      return new SqliteWasmGbzSource(db, vfs, path);
    } catch (error) {
      db.close();
      vfs.remove(path);
      throw error;
    }
  }

  findPath(
    sample: string,
    contig: string,
    haplotype: number,
    fragment: number,
  ): GbzPath | null {
    const row = one(this.findPathStmt, [sample, contig, haplotype, fragment]);
    return row ? toPath(row) : null;
  }

  getPath(handle: number): GbzPath | null {
    const row = one(this.getPathStmt, [handle]);
    return row ? toPath(row) : null;
  }

  listPaths(): GbzPath[] {
    const rows: GbzPath[] = [];
    this.listPathsStmt.reset();
    while (this.listPathsStmt.step()) rows.push(pathAt(this.listPathsStmt));
    this.listPathsStmt.reset();
    return rows;
  }

  haplotypeRows(): HaplotypeRow[] {
    const statement = this.haplotypeRowsStmt;
    const rows: HaplotypeRow[] = [];
    statement.reset();
    while (statement.step()) {
      rows.push({
        sample: String(statement.getString(0)),
        contig: String(statement.getString(1)),
        haplotype: Number(statement.getInt(2)),
        isIndexed: Number(statement.getInt(3)) !== 0,
        fragments: Number(statement.getInt(4)),
      });
    }
    statement.reset();
    return rows;
  }

  pathsNamed(sample: string, contig: string, haplotype: number): GbzPath[] {
    const statement = this.pathsNamedStmt;
    const rows: GbzPath[] = [];
    statement.reset();
    statement.bind([sample, contig, haplotype]);
    while (statement.step()) rows.push(pathAt(statement));
    statement.reset();
    return rows;
  }

  indexedPosition(
    pathHandle: number,
    pathOffset: number,
  ): IndexedPosition | null {
    const row = one(this.indexedStmt, [pathHandle, pathOffset]);
    if (!row) return null;
    return {
      pathOffset: Number(row.path_offset),
      node: Number(row.node_handle),
      offset: Number(row.node_offset),
    };
  }

  getRecord(handle: number): GbzRecord | null {
    const row = one(this.recordStmt, [handle]);
    if (!row) return null;
    return new GbzRecord({
      handle,
      edges: row.edges as Uint8Array,
      bwt: row.bwt as Uint8Array,
      sequence: row.sequence as Uint8Array,
      pathHandles: (row.path_handles as Uint8Array | null) ?? null,
      next: row.next === null || row.next === undefined ? null : Number(row.next),
    });
  }

  /** Free the prepared statements, close the database, drop what was read. */
  close(): void {
    for (const statement of this.statements) statement.finalize();
    this.db.close();
    this.vfs.remove(this.path);
  }

  /** The `Tags` table, which carries the graph's own metadata. */
  tags(): Record<string, string> {
    const tags: Record<string, string> = {};
    const statement = this.db.prepare("SELECT key, value FROM Tags");
    try {
      while (statement.step()) {
        const row = statement.get({}) as Row;
        tags[String(row.key)] = String(row.value);
      }
    } finally {
      statement.finalize();
    }
    return tags;
  }

  /** How much of the file has actually been read, for anyone measuring. */
  stats(): FileVfsStats | null {
    return this.vfs.stats(this.path);
  }
}
