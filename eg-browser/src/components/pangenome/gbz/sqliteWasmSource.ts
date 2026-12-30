import type {
  Database,
  PreparedStatement,
  Sqlite3Static,
} from "@sqlite.org/sqlite-wasm";

import { GbzRecord } from "./record";
import { readIndexManifest } from "./sidecar";
import type {
  GbzPath,
  GbzSource,
  HaplotypeRow,
  IndexedPosition,
} from "./store";
import type { FileVfs, SliceReader } from "./fileVfs";
import { buildAnchors } from "./anchors";
import type { PathStarts } from "./anchors";
import { decodePathAnchors, type PathAnchor } from "./codec";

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

// A graph with embedded positions must contain populated anchors. Probe a
// bounded prefix so an unusable file never triggers a scan of a large graph.
const PROBE_INDEX = `SELECT handle FROM (SELECT handle, path_handles FROM Nodes LIMIT 8192)
  WHERE length(path_handles) > 2 LIMIT 1`;

function* pathStarts(db: Database): Generator<PathStarts> {
  const stmt = db.prepare("SELECT handle, fw_node, fw_offset, rev_node, rev_offset FROM Paths");
  try {
    while (stmt.step()) yield {
      handle: Number(stmt.get(0)),
      forward: { node: Number(stmt.get(1)), offset: Number(stmt.get(2)) },
      reverse: { node: Number(stmt.get(3)), offset: Number(stmt.get(4)) },
    };
  } finally {
    stmt.finalize();
  }
}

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
  handle: Number(statement.get(0)),
  sample: String(statement.getString(1)),
  contig: String(statement.getString(2)),
  haplotype: Number(statement.get(3)),
  fragment: Number(statement.get(4)),
  isIndexed: Number(statement.get(5)) !== 0,
  fwNode: Number(statement.get(6)),
  fwOffset: Number(statement.get(7)),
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

// Sparse indexes omit unsampled nodes. A row that exists must decode to
// at least one visit, even if the embedded format permits empty blobs.
function sparseAnchors(value: unknown): PathAnchor[] {
  if (value instanceof Uint8Array) {
    const anchors = decodePathAnchors(value);
    if (anchors.length) return anchors;
  }
  throw new Error("Empty or invalid path index. Rebuild the sidecar.");
}

export class SqliteWasmGbzSource implements GbzSource {
  readonly anchorLimit: 100 | 512;
  private readonly findPathStmt: PreparedStatement;
  private readonly getPathStmt: PreparedStatement;
  private readonly listPathsStmt: PreparedStatement;
  private readonly haplotypeRowsStmt: PreparedStatement;
  private readonly pathsNamedStmt: PreparedStatement;
  private readonly handlesStmt: PreparedStatement;
  private readonly lengthStmt?: PreparedStatement;
  private readonly indexedStmt: PreparedStatement;
  private readonly recordStmt: PreparedStatement;
  private readonly anchorStmt?: PreparedStatement;
  private readonly anchors?: Map<number, PathAnchor[]>;

  private constructor(
    private readonly db: Database,
    private readonly vfs: FileVfs,
    private readonly path: string,
    size: number,
    private readonly statements: PreparedStatement[],
    sidecar?: Database,
  ) {
    const version = db.selectValue("SELECT value FROM Tags WHERE key = 'version'");
    if (typeof version !== "string" || !version.startsWith("GBZ-base")) {
      throw new Error("Choose a GBZ-base graph database (.gbz.db).");
    }
    if (!db.selectValue("SELECT 1 FROM ReferenceIndex LIMIT 1")) {
      throw new Error("The reference index is empty. Rebuild this graph with an indexed reference path.");
    }
    const indexed = !!db.selectValue("SELECT 1 FROM pragma_table_info('Nodes') WHERE name = 'path_handles'");
    if (sidecar && (indexed || version !== "GBZ-base version 4")) {
      throw new Error("A separate path index requires the original GBZ-base version 4 database without path_handles.");
    }
    // Map only known formats to fixed bounds. Never take a walk length from the file.
    this.anchorLimit = sidecar && readIndexManifest(sidecar).format === 2 ? 512 : 100;
    // The sidecar holds the compact Paths table and all path lookups.
    // Reference checkpoints and node records always come from the original.
    const prepare = (sql: string, source = sidecar ?? db) => {
      const statement = source.prepare(sql);
      this.statements.push(statement);
      return statement;
    };
    this.findPathStmt = prepare(FIND_PATH);
    this.getPathStmt = prepare(GET_PATH);
    this.listPathsStmt = prepare(LIST_PATHS);
    this.haplotypeRowsStmt = prepare(HAPLOTYPE_ROWS);
    this.pathsNamedStmt = prepare(PATHS_NAMED);
    this.handlesStmt = prepare("SELECT handle FROM Paths WHERE sample = ? AND haplotype = ?");
    if (sidecar || (indexed && db.selectValue("SELECT 1 FROM sqlite_schema WHERE type='table' AND name='eg3_path_lengths'"))) {
      this.lengthStmt = prepare("SELECT length_bp FROM eg3_path_lengths WHERE path_handle = ?");
    }
    this.indexedStmt = prepare(INDEXED_POSITION, db);
    this.recordStmt = prepare(`SELECT edges, bwt, sequence, ${indexed ? "path_handles" : "NULL"}
      FROM Nodes WHERE handle = ?`, db);
    if (sidecar) {
      sparseAnchors(sidecar.selectValue("SELECT path_handles FROM eg3_anchors ORDER BY handle LIMIT 1"));
      this.anchorStmt = prepare("SELECT path_handles FROM eg3_anchors WHERE handle = ?");
    } else if (!indexed) {
      this.anchors = buildAnchors(size, pathStarts(db), id => this.getRecord(id));
    } else {
      const probe = db.selectValue(PROBE_INDEX);
      if (probe == null || !this.getRecord(Number(probe))?.pathAnchors.length) {
        throw new Error("The path_handles index is empty or unsupported. Open the original small GBZ-base file or rebuild the path index.");
      }
    }
  }

  /** The caller owns the optional sidecar and verifies the graph version before opening. */
  static open(sqlite3: Sqlite3Static, vfs: FileVfs, reader: SliceReader, sidecar?: Database): SqliteWasmGbzSource {
    const path = vfs.add(reader);
    const statements: PreparedStatement[] = [];
    let db: Database | undefined;
    try {
      db = new sqlite3.oo1.DB({ filename: path, flags: "r", vfs: vfs.name });
      db.exec("PRAGMA trusted_schema = OFF; PRAGMA query_only = ON; PRAGMA cache_size = -8192");
      return new SqliteWasmGbzSource(db, vfs, path, reader.size, statements, sidecar);
    } catch (error) {
      for (const statement of statements) statement.finalize();
      db?.close();
      vfs.remove(path);
      if (error instanceof Error && /SQLITE_|no such (column|table)/i.test(error.message)) {
        if (sidecar) throw new Error("Cannot read the graph and path index tables. Check both files.");
        throw new Error("This file does not have the expected GBZ-base graph tables. Choose an intact .gbz.db file.");
      }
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
        haplotype: Number(statement.get(2)),
        isIndexed: Number(statement.get(3)) !== 0,
        fragments: Number(statement.get(4)),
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

  haplotypeHandles(sample: string, haplotype: number): Set<number> {
    const statement = this.handlesStmt;
    const handles = new Set<number>();
    statement.reset();
    statement.bind([sample, haplotype]);
    while (statement.step()) handles.add(Number(statement.get(0)));
    statement.reset();
    return handles;
  }

  storedPathLength(handle: number): number | undefined {
    if (!this.lengthStmt) return undefined;
    const length = one(this.lengthStmt, [handle])?.length_bp;
    if (typeof length !== "number") {
      throw new Error("Missing or invalid path length. Rebuild the graph index.");
    }
    return length;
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
    statement.reset();
    if (!(edges instanceof Uint8Array && bwt instanceof Uint8Array && sequence instanceof Uint8Array) ||
        (pathHandles != null && !(pathHandles instanceof Uint8Array))) {
      throw new Error("Unsupported GBZ-base node encoding.");
    }
    const row = this.anchorStmt && one(this.anchorStmt, [handle]);
    return new GbzRecord({
      handle,
      edges,
      bwt,
      sequence,
      pathHandles: pathHandles ?? null,
    }, row ? sparseAnchors(row.path_handles) : this.anchors?.get(handle));
  }

  /** Free the prepared statements, close the database, drop what was read. */
  close(): void {
    for (const statement of this.statements) statement.finalize();
    this.db.close();
    this.vfs.remove(this.path);
  }
}
