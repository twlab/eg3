import { GbzRecord } from "./record";

/* ══════════════════════════════════════════════════════════════════════════
   The four SQL statements the interval query needs, behind an interface so
   the same query code runs over node:sqlite (for the parity test) and over
   sql.js or wa-sqlite (in a worker).

   Only `Nodes` holds encoded blobs. `Paths` and `ReferenceIndex` are plain
   columns, which is what makes this tractable: SQL does the index lookup and
   only the handful of node records actually touched are ever decoded.
   ══════════════════════════════════════════════════════════════════════════ */

export interface GbzPath {
  handle: number;
  sample: string;
  contig: string;
  haplotype: number;
  fragment: number;
  isIndexed: boolean;
  /** GBWT position the path starts at, for walking an unindexed path. */
  fwNode: number;
  fwOffset: number;
}

/** A haplotype on a contig, however many `Paths` rows (fragments) it is. */
export interface HaplotypeRow {
  sample: string;
  contig: string;
  haplotype: number;
  /** One of its paths is indexed. */
  isIndexed: boolean;
  fragments: number;
}

export interface IndexedPosition {
  pathOffset: number;
  node: number;
  offset: number;
}

/** Anything that can answer the four queries, however it reaches the file. */
export interface GbzSource {
  /** `Paths` row for the fragment of this haplotype covering `fragment`. */
  findPath(
    sample: string,
    contig: string,
    haplotype: number,
    fragment: number,
  ): GbzPath | null;

  /** `Paths` row by handle, used to name the walks that come back. */
  getPath(handle: number): GbzPath | null;

  /** Every `Paths` row. The table has one row per haplotype fragment. */
  listPaths(): GbzPath[];

  /** One row per sample, contig and haplotype, in the order of each one's
      first path by handle: what grouping `listPaths()` in that order gives.
      For a source that can group in the database; HPRC v2 has 94,554 paths
      and 18,088 of these, and handing each path to JavaScript to be grouped
      there was most of the time opening it took. */
  haplotypeRows?(): HaplotypeRow[];

  /** The `Paths` rows of one haplotype on one contig, by fragment: what
      picking them out of `listPaths()` gives, without the list. */
  pathsNamed?(sample: string, contig: string, haplotype: number): GbzPath[];

  /** Last indexed position at or before `pathOffset`. */
  indexedPosition(
    pathHandle: number,
    pathOffset: number,
  ): IndexedPosition | null;

  /** One decoded `Nodes` row. */
  getRecord(handle: number): GbzRecord | null;

  /** The `Tags` table, where the source reads it: the graph's metadata,
      among it `chains`, the number of top-level chains the database was
      built with (0 or absent: none). */
  tags?(): Record<string, string>;
}

/* Decoded records kept between queries, by source: a pan fetches a band
   two thirds of which the last one read, and reading and decoding a record
   again cost about a quarter of a band's query (PLAN-speed.md). A record is
   never changed once decoded, so the one object serves every query. Kept
   to about KEPT_BYTES by the records' own estimate, the ones longest unread
   let go first; gone with the source. */
const KEPT_BYTES = 256 * 1024 * 1024;
interface Kept {
  /** In the order last read by a query, oldest first. */
  records: Map<number, GbzRecord | null>;
  bytes: number;
}
const kept = new WeakMap<GbzSource, Kept>();
const bytesOf = (record: GbzRecord | null) => (record ? record.bytes : 16);

/**
 * Caches decoded records for the lifetime of a query. A record is read once
 * and reused: `insert_context` walks both orientations of every node and the
 * path extraction then revisits all of them. One the source's earlier
 * queries decoded is taken from what they left (see `kept`).
 */
export class RecordCache {
  private readonly cache = new Map<number, GbzRecord | null>();
  private readonly kept: Kept;

  constructor(private readonly source: GbzSource) {
    let store = kept.get(source);
    if (!store) kept.set(source, (store = { records: new Map(), bytes: 0 }));
    this.kept = store;
  }

  get(handle: number): GbzRecord | null {
    const hit = this.cache.get(handle);
    if (hit !== undefined) return hit;
    const store = this.kept;
    let record = store.records.get(handle);
    if (record !== undefined) {
      /* Read again: the newest now. */
      store.records.delete(handle);
    } else {
      record = this.source.getRecord(handle);
      store.bytes += bytesOf(record);
    }
    store.records.set(handle, record);
    if (store.bytes > KEPT_BYTES) {
      /* Down to three quarters, oldest first; this query's own stay in `cache`. */
      for (const [old, gone] of store.records) {
        if (store.bytes <= KEPT_BYTES * 0.75) break;
        store.records.delete(old);
        store.bytes -= bytesOf(gone);
      }
    }
    this.cache.set(handle, record);
    return record;
  }
}
