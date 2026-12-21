/* ══════════════════════════════════════════════════════════════════════
   Haplotypes followed in sets (PLAN-one-walk.md, fix 2).

   A node's record lists the walks through it in an order where the walks
   that leave by one edge sit together and land side by side in the next
   record. So a stretch of a record is a set of walks that can be followed
   as one thing. From each step of the band's reference walk the set of
   every walk through it is followed out along every edge: the part that
   goes straight on to the next step reads the reference; a part that
   leaves it and comes back further on is a bubble - its two anchors, the
   nodes between, and the set that reads it. That is what the pointer
   (pointer.ts) finds for each of those walks one at a time.

   Only for the walks the pointer reads the plain way: one pass, every
   reference node on the reference's strand and after the one before.
   For such a walk each visit of a reference step is an anchor, and what
   lies between two anchors in a row is a bubble or nothing. A walk that
   does anything else is marked here and left to the pointer:
     - it reads a reference step on the other strand (an inverted run);
     - it comes back to a step at or before one it has read (a further pass);
     - it reads a node the reference reads off the band, or a node the
       band's reference reads twice;
     - it runs off the reference for more nodes than CAP.
   One kind of walk is read by sets all the same: one that reads nodes the
   reference reads off the band and no step of the band's reference at all
   (a piece of walk along a far stretch of the reference, brought in by the
   far end of a deletion). The pointer finds no anchor on it, so it reads
   no site; it only counts at its nodes.
   ══════════════════════════════════════════════════════════════════════ */
import { encodeNode, nodeId } from "./codec";

/** The band's records as the fetch's trace reads them (subgraph.ts
    extractPaths), and which trace went through each visit. */
export interface TraceTables<W> {
  /** The records' handles, in rising order; a record's number is its place here. */
  handles: number[];
  indexOf: Map<number, number>;
  /** By record: the number of its first run; a record's runs are in a row,
      and one more entry closes the list. */
  runFirst: Int32Array;
  /** By run - so many walks in a row that take the same edge: the edge, how
      many walks, the visit of the first (its place in the record), and the
      visit the first lands on in the next record (the rest land after it, in order). */
  runEdge: Int32Array;
  runLen: Int32Array;
  runFrom: Int32Array;
  runLands: Int32Array;
  /** By record and edge: the record the edge leads to, -1 where the walk ends or leaves the band. */
  targetAt: Int32Array[];
  /** By record and visit: the number of the trace through it, -1 where none
      was traced (the other form of a kept walk). */
  walkOf: Int32Array[];
  /** By trace number: the walk kept from it; null where the trace was the
      other form of a kept walk and was dropped. */
  infoOf: Array<W | null>;
}

/** A set of walks read one way between two anchors: the steps between
    (handles, on the reference's strand), and where the set lands in the
    second anchor's record. `n`: how many of its walks are read by sets. */
export interface SetRead {
  k0: number;
  k1: number;
  trail: number[];
  at: number;
  lo: number;
  hi: number;
  n: number;
}

export interface PlainSets {
  /** By trace number: 1 where the walk is read by sets. */
  plain: Uint8Array;
  /** Every bubble, by its two anchors ("k0>k1"): one entry a different way between them. */
  pairs: Map<string, SetRead[]>;
  /** Each walk of a set that is read by sets. */
  each(read: SetRead, fn: (trace: number) => void): void;
  /** Each walk read by sets that goes straight along the reference from step k0 to step k1. */
  eachStraight(k0: number, k1: number, fn: (trace: number) => void): void;
  /** Every way walks go from step k0 to step k1, the reference's own steps between included. */
  between(k0: number, k1: number): SetRead[];
  /** How many haplotypes not yet stamped with `token` have a walk read by
      sets through the node; each is stamped (`hapOf`: a trace's haplotype). */
  countAtNode(id: number, hapOf: Int32Array, stamp: Int32Array, token: number): number;
}

/** More nodes than this off the reference in one stretch and a set's walks are left to the pointer. */
const CAP = 5000;

interface Trail {
  handle: number;
  before: Trail | null;
}
const trailOf = (trail: Trail | null): number[] => {
  const out: number[] = [];
  for (let t = trail; t; t = t.before) out.push(t.handle);
  return out.reverse();
};

export function plainSets<W>(
  tables: TraceTables<W>,
  steps: Array<{ id: string; reverse: boolean }>,
  indexes: Map<string, number[]>,
  /** Whether the reference reads the node off the band (pointer.ts `outside`). */
  outside: (id: string) => boolean,
  /** By trace number: 1 where the walk may be read by sets at all. */
  eligible: Uint8Array,
): PlainSets {
  const { handles, indexOf, runFirst, runEdge, runLen, runFrom, runLands, targetAt, walkOf } = tables;
  const n = steps.length;
  /* By step, its record; -1 for a step whose node the band's reference reads twice. */
  const stepAt = new Int32Array(n).fill(-1);
  /* By record, the step it is the record of; -1 for any other record. */
  const stepOf = new Int32Array(handles.length).fill(-1);
  /* Records no plain walk goes through. */
  const blocked = new Uint8Array(handles.length);
  /* By trace: 1, left to the pointer; 2, it reads a node the reference reads
     off the band - left to the pointer if it also reads a step of the band. */
  const left = new Uint8Array(eligible.length);
  const leaveRange = (t: number, lo: number, hi: number, why = 1) => {
    const w = walkOf[t];
    const end = Math.min(hi, w.length);
    for (let o = lo; o < end; o++) if (w[o] >= 0) left[w[o]] |= why;
  };
  const block = (t: number | undefined, why = 1) => {
    if (t === undefined) return;
    blocked[t] = 1;
    leaveRange(t, 0, walkOf[t].length, why);
  };
  for (let k = 0; k < n; k++) {
    const id = Number(steps[k].id);
    const own = indexOf.get(encodeNode(id, steps[k].reverse));
    const other = indexOf.get(encodeNode(id, !steps[k].reverse));
    if (own === undefined || (indexes.get(steps[k].id)?.length ?? 0) !== 1) {
      block(own);
      block(other);
      continue;
    }
    stepAt[k] = own;
    stepOf[own] = k;
    block(other);
  }
  for (let t = 0; t < handles.length; t++) {
    const id = String(nodeId(handles[t]));
    if (!indexes.has(id) && outside(id)) block(t, 2);
  }

  /* One set, split by the edge its walks leave by: for each edge taken, how
     many take it and where the first lands (the rest land after it, in order). */
  let maxEdges = 0;
  for (const target of targetAt) if (target.length > maxEdges) maxEdges = target.length;
  const count = new Int32Array(maxEdges);
  const first = new Int32Array(maxEdges);
  const split = (t: number, lo: number, hi: number): number => {
    const edges = targetAt[t].length;
    count.fill(0, 0, edges);
    const end = Math.min(hi, walkOf[t].length);
    if (end <= lo) return edges;
    /* By the record's runs: the part of each that the set covers. */
    for (let r = runFirst[t], stop = runFirst[t + 1]; r < stop; r++) {
      const from = runFrom[r];
      if (from >= end) break;
      const to = from + runLen[r];
      if (to <= lo) continue;
      const a = from < lo ? lo : from;
      const b = to > end ? end : to;
      const e = runEdge[r];
      if (count[e] === 0) first[e] = runLands[r] + (a - from);
      count[e] += b - a;
    }
    return edges;
  };

  /* The bubbles: from each step, every way off the reference to a later step. */
  const pairs = new Map<string, SetRead[]>();
  const stack: Array<{ t: number; lo: number; hi: number; trail: Trail | null; nodes: number }> = [];
  for (let k = 0; k < n; k++) {
    const t0 = stepAt[k];
    if (t0 < 0) continue;
    stack.push({ t: t0, lo: 0, hi: walkOf[t0].length, trail: null, nodes: 0 });
    let atAnchor = true;
    while (stack.length) {
      const s = stack.pop()!;
      const fromAnchor = atAnchor;
      atAnchor = false;
      const target = targetAt[s.t];
      const edges = split(s.t, s.lo, s.hi);
      /* The parts are read off the shared lists before anything is pushed: nothing below splits again. */
      for (let e = 0; e < edges; e++) {
        const c = count[e];
        if (!c) continue;
        const t = target[e];
        if (t < 0) continue;
        const lo = first[e];
        const hi = Math.min(lo + c, walkOf[t].length);
        const k1 = stepOf[t];
        if (k1 >= 0) {
          if (k1 <= k) {
            leaveRange(t, lo, hi);
            continue;
          }
          if (fromAnchor && k1 === k + 1) continue;
          const key = `${k}>${k1}`;
          const read: SetRead = { k0: k, k1, trail: trailOf(s.trail), at: t, lo, hi, n: 0 };
          const list = pairs.get(key);
          if (list) list.push(read);
          else pairs.set(key, [read]);
          continue;
        }
        if (blocked[t]) continue;
        if (s.nodes + 1 > CAP) {
          leaveRange(t, lo, hi);
          continue;
        }
        stack.push({ t, lo, hi, trail: { handle: handles[t], before: s.trail }, nodes: s.nodes + 1 });
      }
    }
  }

  /* By trace: whether it reads a step of the band's reference, on the reference's strand. Only a
     walk that reads a node the reference reads off the band is asked this (the others are read by
     sets or left whatever the answer), so the records are gone through only where there is one. */
  const plain = new Uint8Array(eligible.length);
  let asked = false;
  for (let id = 0; id < plain.length; id++) {
    plain[id] = eligible[id] && !(left[id] & 1) ? 1 : 0;
    if (plain[id] && left[id] & 2) asked = true;
  }
  if (asked) {
    const onBand = new Uint8Array(eligible.length);
    for (let k = 0; k < n; k++) {
      if (stepAt[k] < 0) continue;
      const w = walkOf[stepAt[k]];
      for (let o = 0; o < w.length; o++) if (w[o] >= 0) onBand[w[o]] = 1;
    }
    for (let id = 0; id < plain.length; id++) if (plain[id] && left[id] & 2 && onBand[id]) plain[id] = 0;
  }
  const each = (read: { at: number; lo: number; hi: number }, fn: (trace: number) => void) => {
    const w = walkOf[read.at];
    for (let o = read.lo; o < read.hi; o++) {
      const id = w[o];
      if (id >= 0 && plain[id]) fn(id);
    }
  };
  const countOf = (read: SetRead) => {
    const w = walkOf[read.at];
    let c = 0;
    for (let o = read.lo; o < read.hi; o++) {
      const id = w[o];
      if (id >= 0 && plain[id]) c += 1;
    }
    read.n = c;
  };
  for (const list of pairs.values()) for (const read of list) countOf(read);

  /* By step and visit: the first step of the straight stretch the walk is
     on - it came from there to here by the reference's own edges alone. */
  /* One list holds every step's visits in a row; `runFrom0[k]` is where step k's begin. */
  const runFrom0 = new Int32Array(n + 1);
  for (let k = 0; k < n; k++) runFrom0[k + 1] = runFrom0[k] + (stepAt[k] < 0 ? 0 : walkOf[stepAt[k]].length);
  const runAt = new Int32Array(runFrom0[n]);
  for (let k = 0; k < n; k++) runAt.fill(k, runFrom0[k], runFrom0[k + 1]);
  for (let k = 0; k + 1 < n; k++) {
    const t = stepAt[k];
    const tNext = stepAt[k + 1];
    if (t < 0 || tNext < 0) continue;
    const direct = targetAt[t].indexOf(tNext);
    if (direct < 0) continue;
    const here = runFrom0[k];
    const there = runFrom0[k + 1];
    const length = runFrom0[k + 1] - here;
    const nextLength = runFrom0[k + 2] - there;
    for (let r = runFirst[t], stop = runFirst[t + 1]; r < stop; r++) {
      if (runEdge[r] !== direct) continue;
      const from = runFrom[r];
      const l = runLands[r];
      /* As many as the run has, as the step's own visits hold from there, and as the next step's hold from where it lands. */
      const m = Math.min(runLen[r], length - from, nextLength - l);
      if (m > 0) {
        if (from < 0 || l < 0) throw new RangeError("a run before its record");
        runAt.copyWithin(there + l, here + from, here + from + m);
      }
    }
  }
  const eachStraight = (k0: number, k1: number, fn: (trace: number) => void) => {
    if (!(stepAt[k1] >= 0) || stepAt[k0] < 0) return;
    const w = walkOf[stepAt[k1]];
    const from = runFrom0[k1];
    for (let o = 0, length = runFrom0[k1 + 1] - from; o < length; o++) {
      if (runAt[from + o] > k0) continue;
      const id = w[o];
      if (id >= 0 && plain[id]) fn(id);
    }
  };

  const between = (k0: number, k1: number): SetRead[] => {
    const out: SetRead[] = [];
    const t0 = stepAt[k0];
    const t1 = stepAt[k1];
    if (t0 < 0 || t1 < 0) return out;
    const ways: Array<{ t: number; lo: number; hi: number; trail: Trail | null; nodes: number; last: number }> = [{ t: t0, lo: 0, hi: walkOf[t0].length, trail: null, nodes: 0, last: k0 }];
    while (ways.length) {
      const s = ways.pop()!;
      const target = targetAt[s.t];
      const edges = split(s.t, s.lo, s.hi);
      for (let e = 0; e < edges; e++) {
        const c = count[e];
        if (!c) continue;
        const t = target[e];
        if (t < 0) continue;
        const lo = first[e];
        const hi = Math.min(lo + c, walkOf[t].length);
        if (t === t1) {
          const read: SetRead = { k0, k1, trail: trailOf(s.trail), at: t, lo, hi, n: 0 };
          countOf(read);
          if (read.n) out.push(read);
          continue;
        }
        const k = stepOf[t];
        if (k >= 0) {
          /* A step outside the stretch, or one at or before where this way has got to: no plain walk. */
          if (k <= s.last || k > k1) continue;
          ways.push({ t, lo, hi, trail: { handle: handles[t], before: s.trail }, nodes: 0, last: k });
          continue;
        }
        if (blocked[t] || s.nodes + 1 > CAP) continue;
        ways.push({ t, lo, hi, trail: { handle: handles[t], before: s.trail }, nodes: s.nodes + 1, last: s.last });
      }
    }
    return out;
  };

  /* By trace: its haplotype where the walk is read by sets, NOT_PLAIN where not; made for the list of haplotypes first asked with. */
  const NOT_PLAIN = -2147483648;
  let hapOfPlain: Int32Array | null = null;
  let hapOfPlainFor: Int32Array | null = null;
  const countAtNode = (id: number, hapOf: Int32Array, stamp: Int32Array, token: number): number => {
    if (hapOfPlainFor !== hapOf) {
      hapOfPlainFor = hapOf;
      hapOfPlain = new Int32Array(plain.length);
      for (let x = 0; x < plain.length; x++) hapOfPlain[x] = plain[x] ? hapOf[x] : NOT_PLAIN;
    }
    const haps = hapOfPlain!;
    let added = 0;
    for (let strand = 0; strand < 2; strand++) {
      const t = indexOf.get(encodeNode(id, strand === 1));
      if (t === undefined) continue;
      const w = walkOf[t];
      for (let o = 0; o < w.length; o++) {
        const x = w[o];
        if (x < 0) continue;
        const h = haps[x];
        if (h === NOT_PLAIN || stamp[h] === token) continue;
        stamp[h] = token;
        added += 1;
      }
    }
    return added;
  };

  return { plain, pairs, each, eachStraight, between, countAtNode };
}
