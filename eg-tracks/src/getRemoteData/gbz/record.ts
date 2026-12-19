import {
  decodeEdges,
  decodePathAnchors,
  decodeSequence,
  ENDMARKER,
  RLEIter,
} from "./codec";
import type { PathAnchor, Pos } from "./codec";

/* ══════════════════════════════════════════════════════════════════════════
   One row of the Nodes table, decoded.

   A GBZ-base row holds a single GBWT node record: the outgoing edges, the
   run-length encoded BWT that says which edge each walk through this node
   takes, the sequence, and gbz-base's own index from GBWT offset to the path
   the walk belongs to.
   ══════════════════════════════════════════════════════════════════════════ */

/** The raw column values, as read from SQLite. */
export interface RawRecord {
  handle: number;
  edges: Uint8Array;
  bwt: Uint8Array;
  sequence: Uint8Array;
  pathHandles: Uint8Array | null;
  /** The next boundary node in this node's top-level chain, when the
      database was built with chains (gbz2db --chains); null otherwise. */
  next?: number | null;
}

export class GbzRecord {
  readonly handle: number;
  readonly edges: Pos[];
  readonly sequence: string;
  /** Sampled path positions in this record, ascending by `nodeOffset`. */
  readonly pathAnchors: PathAnchor[];
  /** The next boundary handle in the top-level chain, where the database
      has chains; null where it has none or this node is no boundary. */
  readonly chainNext: number | null;
  private readonly bwt: Uint8Array;

  constructor(raw: RawRecord) {
    const edges = decodeEdges(raw.edges);
    if (edges === null) throw new Error(`Empty record for handle ${raw.handle}`);
    this.handle = raw.handle;
    this.edges = edges;
    this.bwt = raw.bwt;
    this.sequence = decodeSequence(raw.sequence);
    this.pathAnchors = raw.pathHandles
      ? decodePathAnchors(raw.pathHandles)
      : [];
    this.chainNext = raw.next ?? null;
  }

  get sequenceLength(): number {
    return this.sequence.length;
  }

  /** About how much memory the decoded record holds, for the store's cap on
      the records it keeps between queries (store.ts). */
  get bytes(): number {
    return 200 + this.bwt.length + this.sequence.length + 48 * this.edges.length + 72 * this.pathAnchors.length;
  }

  /**
   * The anchor at the given BWT offset, or null if that occurrence was not
   * sampled. Most offsets have none. Mirrors `GBZRecord::anchor_at` in Rust.
   */
  anchorAt(nodeOffset: number): PathAnchor | null {
    let low = 0;
    let high = this.pathAnchors.length - 1;
    while (low <= high) {
      const mid = (low + high) >> 1;
      const found = this.pathAnchors[mid].nodeOffset;
      if (found === nodeOffset) return this.pathAnchors[mid];
      if (found < nodeOffset) low = mid + 1;
      else high = mid - 1;
    }
    return null;
  }

  /** Destination handles of the real outgoing edges. */
  successors(): number[] {
    return this.edges
      .filter((edge) => edge.node !== ENDMARKER)
      .map((edge) => edge.node);
  }

  /**
   * Expands the BWT into one successor position per walk through this node.
   * Offsets accumulate as the runs are consumed: the n-th walk taking a given
   * edge lands at the n-th position of the destination record.
   */
  decompress(): Pos[] {
    const edges = this.edges.map((edge) => ({ ...edge }));
    const result: Pos[] = [];
    const iter = new RLEIter(this.bwt, this.edges.length);
    for (let run = iter.next(); run !== null; run = iter.next()) {
      for (let i = 0; i < run.len; i++) {
        const edge = edges[run.value];
        result.push({ node: edge.node, offset: edge.offset });
        edge.offset += 1;
      }
    }
    return result;
  }

  /**
   * The record's runs as they are stored, added to two lists: `edge`, the
   * edge so many walks in a row take, and `len`, how many. Returns how many
   * walks the record holds. The walks of a run land in a row in the next
   * record: the first at the edge's own offset plus the walks that earlier
   * runs of the same edge held (see visits). The path extraction works on
   * these as they are: a band's ten million visits are some seventy
   * thousand runs (PLAN-one-walk.md fix 4c).
   */
  runsInto(edge: number[], len: number[]): number {
    let total = 0;
    const iter = new RLEIter(this.bwt, this.edges.length);
    for (let run = iter.next(); run !== null; run = iter.next()) {
      if (run.value >= this.edges.length) throw new Error(`Record ${this.handle} has no edge ${run.value}`);
      edge.push(run.value);
      len.push(run.len);
      total += run.len;
    }
    return total;
  }

  /**
   * `decompress` as two lists of numbers, with no object per walk: for the
   * walk at each offset, which of `edges` it takes (`edge`) and the offset
   * it lands at in that edge's record (`offset`). The path extraction keeps
   * these for every record of a band, millions of walks through nodes on a
   * wide one (PLAN-speed.md section 2).
   */
  visits(): { edge: Int32Array; offset: Int32Array } {
    let total = 0;
    const counter = new RLEIter(this.bwt, this.edges.length);
    for (let run = counter.next(); run !== null; run = counter.next()) total += run.len;
    const edge = new Int32Array(total);
    const offset = new Int32Array(total);
    const next = this.edges.map((one) => one.offset);
    let at = 0;
    const iter = new RLEIter(this.bwt, this.edges.length);
    for (let run = iter.next(); run !== null; run = iter.next()) {
      if (run.value >= next.length) throw new Error(`Record ${this.handle} has no edge ${run.value}`);
      let lands = next[run.value];
      for (let i = 0; i < run.len; i++) {
        edge[at] = run.value;
        offset[at] = lands;
        at += 1;
        lands += 1;
      }
      next[run.value] = lands;
    }
    return { edge, offset };
  }

  /**
   * Follows the walk at offset `i` to its successor position, or null if the
   * walk ends here. The same accumulation as `decompress`, stopped early.
   */
  lf(i: number): Pos | null {
    const edges = this.edges.map((edge) => ({ ...edge }));
    let offset = 0;
    const iter = new RLEIter(this.bwt, this.edges.length);
    for (let run = iter.next(); run !== null; run = iter.next()) {
      if (offset + run.len > i) {
        const edge = edges[run.value];
        if (edge.node === ENDMARKER) return null;
        return { node: edge.node, offset: edge.offset + (i - offset) };
      }
      edges[run.value].offset += run.len;
      offset += run.len;
    }
    return null;
  }

  /**
   * The offset here of the walk whose successor position is `target`, or
   * null if no walk through this node goes there: `lf` inverted, over the
   * same runs. The walks taking one edge land in its destination in the
   * order they sit here, from the edge's offset on, so the target's rank
   * among them says which run it falls in.
   */
  inverseLf(target: Pos): number | null {
    const edge = this.edges.findIndex((e) => e.node === target.node);
    if (edge < 0) return null;
    let rank = target.offset - this.edges[edge].offset;
    if (rank < 0) return null;
    let offset = 0;
    const iter = new RLEIter(this.bwt, this.edges.length);
    for (let run = iter.next(); run !== null; run = iter.next()) {
      if (run.value === edge) {
        if (rank < run.len) return offset + rank;
        rank -= run.len;
      }
      offset += run.len;
    }
    return null;
  }
}
