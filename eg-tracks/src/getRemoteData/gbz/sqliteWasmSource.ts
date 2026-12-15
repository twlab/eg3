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

/* ── A record read without the library's call wrappers ─────────────────
   Every C function the library's API calls goes through a wrapper that
   opens an allocation scope and converts each argument and the result
   (xWrap). A band is some twenty thousand records, each a dozen such calls,
   and the wrappers were over half of what reading them took (2026-12-15).
   A record needs seven functions, all taking and giving plain numbers, so
   they are called as the WASM module exports them. Nothing else is read
   this way, and where the module does not have them as expected - or a row
   holds a column of a type this does not know - the library's own way is
   taken (getRecordByLibrary).

   A call that fails does what the library's did, to the letter (the
   review of 2026-12-15: a first version read the record again by the
   library's way, so a read that failed once was quietly tried again, and
   the call after a failed one no longer failed as it had): a step that is
   neither a row nor the end warns and throws the library's error and
   leaves the statement as it is, and the reset that begins the next call
   then gives that error's code and throws it too, with nothing read
   (`failed`). */
interface RawCalls {
  reset(statement: number): number;
  bindInt(statement: number, index: number, value: number): number;
  step(statement: number): number;
  columnType(statement: number, column: number): number;
  columnBytes(statement: number, column: number): number;
  columnBlob(statement: number, column: number): number;
  columnDouble(statement: number, column: number): number;
  heap(): Uint8Array;
}
const SQLITE_OK = 0;
const SQLITE_ROW = 100;
const SQLITE_DONE = 101;
const SQLITE_INTEGER = 1;
const SQLITE_BLOB = 4;
const SQLITE_NULL = 5;
/** A column this cannot read: the library reads the row instead. */
const UNKNOWN = Symbol("unknown column type");

function rawCallsOf(sqlite3: Sqlite3Static, statement: PreparedStatement): { calls: RawCalls; pointer: number } | null {
  const wasm = (sqlite3 as unknown as { wasm?: { exports?: Record<string, unknown>; heap8u?: () => Uint8Array } }).wasm;
  const exports = wasm?.exports;
  const pointer = (statement as unknown as { pointer?: unknown }).pointer;
  /* A pointer that is not a plain number is a build this was not written for. */
  if (!exports || typeof wasm?.heap8u !== "function" || typeof pointer !== "number") return null;
  const names = ["sqlite3_reset", "sqlite3_bind_int", "sqlite3_step", "sqlite3_column_type", "sqlite3_column_bytes", "sqlite3_column_blob", "sqlite3_column_double"] as const;
  for (const name of names) if (typeof exports[name] !== "function") return null;
  const call = (name: (typeof names)[number]) => exports[name] as (...args: number[]) => number;
  return {
    pointer,
    calls: {
      reset: call("sqlite3_reset"),
      bindInt: call("sqlite3_bind_int"),
      step: call("sqlite3_step"),
      columnType: call("sqlite3_column_type"),
      columnBytes: call("sqlite3_column_bytes"),
      columnBlob: call("sqlite3_column_blob"),
      columnDouble: call("sqlite3_column_double"),
      heap: () => wasm.heap8u!(),
    },
  };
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
  /* The record statement's functions as the module exports them, and its
     pointer; null where a record is read the library's way. */
  private readonly rawRecord: { calls: RawCalls; pointer: number } | null;
  private readonly sqlite3: Sqlite3Static;

  private constructor(
    private readonly db: Database,
    private readonly vfs: FileVfs,
    private readonly path: string,
    sqlite3: Sqlite3Static,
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
    this.rawRecord = rawCallsOf(sqlite3, this.recordStmt);
    this.sqlite3 = sqlite3;
  }

  /** Throws what the library throws for a result code that is not OK
      (its checkRc: the code and the database's own message). */
  private failed(code: number): never {
    (this.sqlite3.oo1.DB as unknown as { checkRc(db: Database, code: number): unknown }).checkRc(this.db, code);
    throw new Error(`sqlite3 result code ${code}`);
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
      return new SqliteWasmGbzSource(db, vfs, path, sqlite3);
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
    const raw = this.rawRecord;
    /* A handle that binds as a 32-bit integer; any other is left to the library. */
    if (!raw || !Number.isInteger(handle) || handle < 0 || handle > 0x7fffffff) return this.getRecordByLibrary(handle);
    const { calls, pointer } = raw;
    /* As the library's reset, bind and step do (Stmt.reset, bindOne,
       Stmt.step): each throws on a code that is not its own good one. A
       reset after a step that failed gives that step's code. */
    const begun = calls.reset(pointer);
    if (begun !== SQLITE_OK) this.failed(begun);
    const bound = calls.bindInt(pointer, 1, handle);
    if (bound !== SQLITE_OK) this.failed(bound);
    const stepped = calls.step(pointer);
    if (stepped === SQLITE_DONE) {
      const ended = calls.reset(pointer);
      if (ended !== SQLITE_OK) this.failed(ended);
      return null;
    }
    if (stepped !== SQLITE_ROW) {
      /* The library's own warning, then its error; the statement is not
         reset, as it was not. */
      const { capi, config } = this.sqlite3 as unknown as {
        capi: { sqlite3_js_rc_str(code: number): string; sqlite3_sql(statement: number): string };
        config: { warn(...words: unknown[]): void };
      };
      config.warn("sqlite3_step() rc=", stepped, capi.sqlite3_js_rc_str(stepped), "SQL =", capi.sqlite3_sql(pointer));
      this.failed(stepped);
    }
    /* A blob as the library gives it: its bytes copied out of the module's
       memory (an empty one an empty array), null for NULL. */
    const blob = (column: number): Uint8Array | null | typeof UNKNOWN => {
      const type = calls.columnType(pointer, column);
      if (type === SQLITE_NULL) return null;
      if (type !== SQLITE_BLOB) return UNKNOWN;
      const length = calls.columnBytes(pointer, column);
      const at = calls.columnBlob(pointer, column);
      const out = new Uint8Array(length);
      if (length) out.set(calls.heap().subarray(at, at + length), 0);
      return out;
    };
    const edges = blob(0);
    const bwt = blob(1);
    const sequence = blob(2);
    const pathHandles = blob(3);
    const nextType = calls.columnType(pointer, 4);
    const next = nextType === SQLITE_NULL ? null : nextType === SQLITE_INTEGER ? calls.columnDouble(pointer, 4) : UNKNOWN;
    const ended = calls.reset(pointer);
    if (ended !== SQLITE_OK) this.failed(ended);
    if (edges === UNKNOWN || bwt === UNKNOWN || sequence === UNKNOWN || pathHandles === UNKNOWN || next === UNKNOWN || (next !== null && !Number.isSafeInteger(next))) {
      return this.getRecordByLibrary(handle);
    }
    return new GbzRecord({
      handle,
      edges: edges as Uint8Array,
      bwt: bwt as Uint8Array,
      sequence: sequence as Uint8Array,
      pathHandles: pathHandles ?? null,
      next,
    });
  }

  /** A record read through the library's own API: what getRecord gives
      wherever it cannot read the module directly, and what the tests hold
      it to (testing/tools/perf/recordCheck.ts). */
  getRecordByLibrary(handle: number): GbzRecord | null {
    /* Read by column number, as pathAt is: by name (`get({})`) SQLite is
       asked for every column's name again at every row, and a band is
       twenty thousand records (2026-12-15). The columns are GET_RECORD's,
       in its order; each value is what the row by name held. */
    const statement = this.recordStmt;
    statement.reset();
    statement.bind([handle]);
    if (!statement.step()) {
      statement.reset();
      return null;
    }
    const edges = statement.get(0) as Uint8Array;
    const bwt = statement.get(1) as Uint8Array;
    const sequence = statement.get(2) as Uint8Array;
    const pathHandles = statement.get(3) as Uint8Array | null;
    const next = statement.get(4) as number | bigint | null | undefined;
    statement.reset();
    return new GbzRecord({
      handle,
      edges,
      bwt,
      sequence,
      pathHandles: pathHandles ?? null,
      next: next === null || next === undefined ? null : Number(next),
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
