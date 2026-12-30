import { GbzRecord } from "./record";

// SQLite indexes paths, while only the nodes a query visits require decompression.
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

export interface GbzSource {
  /** Maximum visits between path samples. Legacy sources use 100. */
  readonly anchorLimit?: 100 | 512;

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

  /** Handles of this haplotype's fragments across all contigs. */
  haplotypeHandles?(sample: string, haplotype: number): Set<number>;

  /** Length from the offline indexer, absent on older graphs. */
  storedPathLength?(handle: number): number | undefined;

  /** Last indexed position at or before `pathOffset`. */
  indexedPosition(
    pathHandle: number,
    pathOffset: number,
  ): IndexedPosition | null;

  /** One decoded `Nodes` row. */
  getRecord(handle: number): GbzRecord | null;
}

/** Recently decoded graph records may be reused on the next pan. */
const KEPT_BYTES = 32 * 1024 * 1024;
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
  private bytes = 0;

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
    this.bytes += bytesOf(record);
    if (this.bytes > 64 * 1024 * 1024) {
      throw new Error("The graph is too dense here. Zoom in to a smaller region.");
    }
    this.cache.set(handle, record);
    return record;
  }
}
