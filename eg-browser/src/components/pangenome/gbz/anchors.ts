import type { PathAnchor, Pos } from "./codec";
import type { GbzRecord } from "./record";

// Only small upstream files can afford a complete GBWT walk on open.
// Limit the work separately from the file size because GBWT runs compress well.
export const MAX_UNINDEXED_BYTES = 8 * 1024 * 1024;
const MAX_VISITS = 4_000_000;
const MAX_RECORD_BYTES = 48 * 1024 * 1024;
const MAX_PATHS = 20_000;
const STRIDE = 100;
const TOO_LARGE = "This graph is too large to index in the browser. Open it with its matching path index (.pathindex.db) or choose a graph with embedded path positions.";

export interface PathStarts {
  handle: number;
  forward: Pos;
  reverse: Pos;
}

export function buildAnchors(
  size: number,
  paths: Iterable<PathStarts>,
  read: (id: number) => GbzRecord | null,
): Map<number, PathAnchor[]> {
  if (size > MAX_UNINDEXED_BYTES) throw new Error(TOO_LARGE);
  const anchors = new Map<number, PathAnchor[]>();
  const records = new Map<number, GbzRecord>();
  let visits = 0;
  let bytes = 0;
  let count = 0;
  for (const path of paths) {
    if (++count > MAX_PATHS) throw new Error(TOO_LARGE);
    let span = 0;
    for (const reverse of [false, true]) {
      const seqId = path.handle * 2 + Number(reverse);
      let pos: Pos | null = reverse ? path.reverse : path.forward;
      let step = 0;
      while (pos) {
        if (++visits > MAX_VISITS) throw new Error(TOO_LARGE);
        const { node, offset } = pos;
        let record = records.get(node);
        if (!record) {
          const found = read(node);
          if (!found) throw new Error("The graph refers to a missing node.");
          bytes += found.bytes;
          if (bytes > MAX_RECORD_BYTES) throw new Error(TOO_LARGE);
          records.set(node, found);
          record = found;
        }
        pos = record.lf(offset);
        // In both orientations the position is the left edge on the forward path.
        if (reverse) span -= record.sequenceLength;
        if (step++ % STRIDE === 0 || !pos) {
          let list = anchors.get(node);
          if (!list) anchors.set(node, (list = []));
          list.push({ nodeOffset: offset, seqId, bpOffset: span });
        }
        if (!reverse) span += record.sequenceLength;
      }
    }
    if (span !== 0) throw new Error("Forward and reverse paths have inconsistent lengths.");
  }
  for (const list of anchors.values()) {
    list.sort((a, b) => a.nodeOffset - b.nodeOffset);
    for (let i = 1; i < list.length; i++) {
      if (list[i - 1].nodeOffset === list[i].nodeOffset) {
        throw new Error("Invalid GBZ-base path. Multiple walks claim the same visit.");
      }
    }
  }
  if (!anchors.size) throw new Error("This database has no graph paths to index.");
  return anchors;
}
