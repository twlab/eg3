import {
  edgeIsCanonical,
  encodeNode,
  ENDMARKER,
  fragmentStartFrom,
  isReverse,
  nodeId,
  pathIsCanonical,
} from "./codec";
import type { PathAnchor, Pos } from "./codec";
import { locateHaplotypes } from "./locate";
import type { Located } from "./locate";
import { GbzRecord } from "./record";
import { RecordCache } from "./store";
import type { GbzPath, GbzSource } from "./store";
import { MAX_WALK_ON_BP, OWN_SITE_BP, before, enumerateReference, follow, makeContext, mergeFragments, readAt, referenceRead, walkOn } from "./walkOn";

/* ══════════════════════════════════════════════════════════════════════════
   Interval query against a GBZ-base database, ported from gbz-base's
   subgraph.rs (`path_pos_from_db` -> `around_interval` -> `extract_paths`
   -> `write_json`).

   The shape of the result matches `query --format json` so it can be diffed
   against the Rust tool, and so the existing views can consume it unchanged.
   ══════════════════════════════════════════════════════════════════════════ */

export interface IntervalQuery {
  sample: string;
  contig: string;
  haplotype: number;
  /** Half-open, in haplotype coordinates. */
  start: number;
  end: number;
  context?: number;
  /** Only these haplotypes' walks, as `sample#haplotype` keys - with the
      reference's, always. Absent, every walk through the region. */
  haplotypes?: string[];
  /** Follow each shown haplotype's cut walks on along their paths to the
      next node the reference reads, so that an allele longer than the
      context arrives whole, with the node it rejoins at (walkOn.ts); and
      look for a shown haplotype with no walk at all along the reference
      either side of the window (locate.ts). */
  walkOn?: boolean;
  /** How far either side that search goes; locate.ts has the default. */
  locateCapBp?: number;
}

/** A link out of a node, listed under the node it leaves - see
    SubgraphJson.edges: where it goes, and the strand each end is read on. */
export interface JsonLink {
  to: string;
  from_is_reverse: boolean;
  to_is_reverse: boolean;
}

export interface JsonPath {
  name: string;
  path: Array<{ id: string; is_reverse: boolean }>;
  is_reference: boolean;
  path_handle?: string;
  /** The walk is its path read backwards: a contig stored on the other
      strand from the reference, or a window inside an inversion. Its steps
      are written in the path's own direction either way (see writeJson),
      so this says which way that is. */
  backward?: boolean;
  sample?: string;
  contig?: string;
  haplotype?: number;
  fragment_start?: number;
  length: number;
  interval?: { start: number; end: number };
  /** Why the walk stops short of the reference at either end, where the
      fetch followed it (walkOn.ts): `head` before its first step and
      `tail` after its last, in the path's own direction. See JsonStop. */
  ends?: { head?: JsonStop; tail?: JsonStop };
}

/** An end of a walk the walk-on followed and that never reached the
    reference. "end": its path in the graph starts or ends there - `more`
    when the haplotype has another fragment of the contig on that side,
    the graph build having left out the stretch between; "cap": `bp`
    bases walked past the fetch without meeting the reference. */
export interface JsonStop {
  stop: "end" | "cap";
  bp: number;
  more?: boolean;
}

/** Why a followed end of a walk stopped short of the reference, and the
    bases walked past it: see noteStop in walkOn.ts. */
export interface WalkStop {
  stop: "end" | "cap";
  bp: number;
}

/**
 * One window of the graph. Nodes and edges are keyed by node id - a node's
 * bases under its id, the links leaving a node under its - rather than
 * listed, as gbz-base's `query --format json` lists them, so whatever
 * reads them looks a node up instead of building its own index first. Node
 * ids are integers, so the keys come out in id order, the order they are
 * written in.
 */
export interface SubgraphJson {
  /** Node id -> its sequence. */
  nodes: Record<string, string>;
  /** Node id -> the links that leave it. */
  edges: Record<string, JsonLink[]>;
  paths: JsonPath[];
  /** Node id -> where on the reference its own path reads that node,
      for nodes it reads only outside the queried walk; see
      referenceElsewhere. */
  referenceAt?: Record<string, number>;
  /** For each shown haplotype with no walk through the fetched nodes, what
      the search along the reference found; see locate.ts. */
  located?: Record<string, Located>;
  /** The kept nodes' links to fetched nodes no shown walk uses, and those
      nodes' lengths, so a card can list every fetched neighbour of a node;
      see keepHaplotypes. */
  around?: { edges: Record<string, JsonLink[]>; lengths: Record<string, number> };
  /** The reference's own steps past the walk's two ends, as far as the
      farthest node a kept walk ends on there, and those nodes' sequences:
      a site the band's edge cuts is then held whole, the reference's side
      of it as well as the walk's, and placed as a band holding both its
      anchors places it (rowAlign.ts). `before` ends where the walk starts,
      `after` starts where it ends; `from` is the first step's position.
      See referenceBeyond. */
  beyond?: {
    before?: { from: number; path: Array<{ id: string; is_reverse: boolean }> };
    after?: { from: number; path: Array<{ id: string; is_reverse: boolean }> };
    nodes: Record<string, string>;
    /** The links between these nodes and the kept ones, and among
        themselves, under the node each leaves: the reference's nodes here
        are not the band's, so `edges` has none of theirs, and the linear
        view cuts a site by its edges (alignment.ts edgeCuts) the same
        whichever band holds it. */
    edges?: Record<string, JsonLink[]>;
  };
}

const COMPLEMENT: Record<string, string> = { A: "T", C: "G", G: "C", T: "A", N: "N", a: "t", c: "g", g: "c", t: "a", n: "n" };
function reverseComplementOf(s: string): string {
  let out = "";
  for (let i = s.length - 1; i >= 0; i--) out += COMPLEMENT[s[i]] ?? s[i];
  return out;
}

/* ── Node sides ────────────────────────────────────────────────────────
   A node has a left and a right end. Which end a handle enters by depends on
   its orientation, and the context search walks in terms of ends rather than
   handles. Left is 0 and Right is 1, matching the Rust enum's ordering, which
   the priority queue's tie-breaking depends on. */
const LEFT = 0;
const RIGHT = 1;

const sideStart = (reverse: boolean) => (reverse ? RIGHT : LEFT);
const sideEnd = (reverse: boolean) => (reverse ? LEFT : RIGHT);
const flipSide = (side: number) => (side === LEFT ? RIGHT : LEFT);
/** Orientation of the handle whose *start* is this side. */
const asStart = (side: number) => side !== LEFT;
/** Orientation of the handle whose *end* is this side. */
const asEnd = (side: number) => side === LEFT;

interface Active {
  distance: number;
  node: number;
  side: number;
}

/** Orders by distance, then node, then side - the Rust tuple ordering. */
function activeIsLess(a: Active, b: Active): boolean {
  if (a.distance !== b.distance) return a.distance < b.distance;
  if (a.node !== b.node) return a.node < b.node;
  return a.side < b.side;
}

/** Binary min-heap, standing in for Rust's `BinaryHeap<Reverse<...>>`. */
class MinHeap {
  private readonly items: Active[] = [];

  get size(): number {
    return this.items.length;
  }

  push(item: Active): void {
    this.items.push(item);
    let i = this.items.length - 1;
    while (i > 0) {
      const parent = (i - 1) >> 1;
      if (!activeIsLess(this.items[i], this.items[parent])) break;
      [this.items[i], this.items[parent]] = [this.items[parent], this.items[i]];
      i = parent;
    }
  }

  pop(): Active | undefined {
    if (this.items.length === 0) return undefined;
    const top = this.items[0];
    const last = this.items.pop()!;
    if (this.items.length > 0) {
      this.items[0] = last;
      let i = 0;
      for (;;) {
        const left = 2 * i + 1;
        const right = left + 1;
        let smallest = i;
        if (
          left < this.items.length &&
          activeIsLess(this.items[left], this.items[smallest])
        )
          smallest = left;
        if (
          right < this.items.length &&
          activeIsLess(this.items[right], this.items[smallest])
        )
          smallest = right;
        if (smallest === i) break;
        [this.items[i], this.items[smallest]] = [
          this.items[smallest],
          this.items[i],
        ];
        i = smallest;
      }
    }
    return top;
  }
}

/** A walk recovered from the subgraph. */
export interface PathInfo {
  path: number[];
  len: number;
  pathHandle: number | null;
  fragmentStart: number | null;
  /* Stitched from its path's reverse sequence - an odd sequence id: the
     path read backwards. See toJson. */
  backward: boolean;
  /* The GBWT position of the walk's first node, to follow its sequence
     back from (walkOn.ts). */
  start: Pos;
  /* Where the sequence leaves the subgraph after the walk's last node, if it
     leaves rather than ends. A walk that met no anchor inside the subgraph
     follows its sequence on from here to one. */
  exit: Pos | null;
  /* Once joined with the next fragment of its path (walkOn.ts): where the
     path goes on past the joined walk's forward end - the next position,
     and whether that is read onward through LF or back through its
     inverse - in place of `exit` and `start`, which are then stale. */
  tail?: { next: Pos | null; onward: boolean };
  /* Why the walk-on stopped at either end short of the reference, in the
     path's forward order (walkOn.ts, noteStop). */
  stops?: { head?: WalkStop; tail?: WalkStop };
}

export function queryInterval(
  source: GbzSource,
  query: IntervalQuery,
): SubgraphJson {
  const cache = new RecordCache(source);
  const context = query.context ?? 0;
  const haplotype = query.haplotype;
  const length = query.end - query.start;
  if (length <= 0) throw new Error("Interval length must be greater than 0");

  // Start at the nearest indexed reference position before the interval.
  const path = source.findPath(
    query.sample,
    query.contig,
    haplotype,
    query.start,
  );
  if (!path) {
    throw new Error(
      `Cannot find a path covering ${query.sample}#${haplotype}#${query.contig}@${query.start}`,
    );
  }
  if (!path.isIndexed) {
    throw new Error(
      `Path ${query.sample}#${haplotype}#${query.contig} is not indexed`,
    );
  }

  const queryOffset = query.start - path.fragment;
  const anchor = source.indexedPosition(path.handle, queryOffset);
  if (!anchor) throw new Error("Path has not been indexed for random access");

  /* walk from start of nearest index start to the query position. */
  const records = new Map<number, GbzRecord>();
  const addNode = (id: number) => {
    const forward = encodeNode(id, false);
    if (records.has(forward)) return;
    const fw = cache.get(forward);
    const rv = cache.get(encodeNode(id, true));
    if (!fw || !rv) throw new Error(`The graph does not contain node ${id}`);
    records.set(fw.handle, fw);
    records.set(rv.handle, rv);
  };

  let pathOffset = anchor.pathOffset;
  let pos: Pos = { node: anchor.node, offset: anchor.offset };
  let nodeOffset: number | null = null;
  let startPos: Pos | null = null;
  for (;;) {
    addNode(nodeId(pos.node));
    const record = records.get(pos.node)!;
    if (pathOffset + record.sequenceLength > queryOffset) {
      nodeOffset = queryOffset - pathOffset;
      startPos = pos;
      break;
    }
    pathOffset += record.sequenceLength;
    const next = record.lf(pos.offset);
    if (!next) break;
    pos = next;
  }
  if (nodeOffset === null || startPos === null) {
    throw new Error(`Path does not contain offset ${queryOffset}`);
  }
  const refStart = { seqOffset: queryOffset, pos: startPos, nodeOffset };

  // Follow the reference from the first requested base to the end of the interval.
  const active = new MinHeap();
  {
    let walk = startPos;
    let offset = nodeOffset;
    let remaining = length;
    for (;;) {
      const id = nodeId(walk.node);
      const reverse = isReverse(walk.node);
      addNode(id);
      const record = records.get(walk.node)!;
      if (offset >= record.sequenceLength) {
        throw new Error(
          `Offset ${offset} in node ${id} of length ${record.sequenceLength}`,
        );
      }

      active.push({ distance: offset, node: id, side: sideStart(reverse) });
      const endSide = sideEnd(reverse);
      const distanceToNext = record.sequenceLength - offset;
      if (remaining <= distanceToNext) {
        const endDistance =
          remaining === distanceToNext ? 0 : distanceToNext - remaining - 1;
        active.push({ distance: endDistance, node: id, side: endSide });
        break;
      }
      active.push({ distance: 0, node: id, side: endSide });

      const next = record.lf(walk.offset);
      if (!next) break;
      walk = next;
      offset = 0;
      remaining -= distanceToNext;
    }
  }

  insertContext(records, active, context, addNode);

  /* ── Recover the walks through the subgraph ──────────────────────── */
  const extracted = extractPaths(records, refStart);
  nameWalksPastEdge(extracted.paths, cache);
  /* The nodes whose every visit the extraction followed and named: where the
     reference reads one of these, a walk of its own path through it says so
     (referenceElsewhere), exactly. A walk left anonymous names no path. */
  const named = new Set<number>([...records.keys()].map(nodeId));
  for (const info of extracted.paths) if (info.pathHandle === null) for (const handle of info.path) named.delete(nodeId(handle));

  /* ── On past the cut, to the reference ───────────────────────────── */
  let located: Record<string, Located> | undefined;
  if (query.walkOn) {
    const keep = query.haplotypes ? new Set(query.haplotypes) : null;
    const named = new Map<number, GbzPath | null>();
    const nameOf = (handle: number) => {
      if (!named.has(handle)) named.set(handle, pathNamed(source, handle));
      return named.get(handle)!;
    };
    /* The walks followed: the shown haplotypes' - every haplotype's when
       none is picked - and never the reference path's own, whose every
       node is a reference node. */
    const extend = (info: PathInfo) => {
      if (info.pathHandle === null) return false;
      const own = nameOf(info.pathHandle);
      if (!own) return false;
      if (
        own.sample === path.sample &&
        own.contig === path.contig &&
        own.haplotype === path.haplotype
      ) {
        return false;
      }
      return !keep || keep.has(`${own.sample}#${own.haplotype}`);
    };
    walkOn(
      extracted,
      records,
      cache,
      source,
      path,
      [query.start, query.end],
      addNode,
      extend,
    );

    /* ── Each shown haplotype's path across the window ───────────── */
    if (keep && extracted.refId !== null) {
      const walk = extracted.paths[extracted.refId];
      // Only search for haplotypes with no walk through this window.
      const onWalk = new Set(walk.path.map(nodeId));
      const crossing = new Set<string>();
      for (const info of extracted.paths) {
        if (info === walk || info.pathHandle === null) continue;
        /* Only the shown haplotypes are asked about below: the name first,
           so that no other walk's steps are worked out (extractPaths). */
        const own = nameOf(info.pathHandle);
        if (!own) continue;
        const key = `${own.sample}#${own.haplotype}`;
        if (!keep.has(key) || crossing.has(key)) continue;
        if (info.path.some((handle) => onWalk.has(nodeId(handle)))) crossing.add(key);
      }
      const shown = [...keep].filter(
        (key) => key !== `${path.sample}#${path.haplotype}` && !crossing.has(key),
      );
      if (shown.length) {
        const ctx = makeContext(cache, source, path, walk, [query.start, query.end]);
        const found = locateHaplotypes(ctx, shown, addNode, query.locateCapBp);
        located = Object.fromEntries(found.located);
        if (found.fragments.length) {
          /* A fragment of a haplotype already here is the same walk seen
             from its sampled visit, and merges away. */
          extracted.paths.push(...found.fragments);
          const lenOf = (handle: number) =>
            records.get(handle)?.sequenceLength ?? cache.get(handle)?.sequenceLength ?? 0;
          extracted.paths = mergeFragments(
            extracted.paths,
            walk,
            lenOf,
            true,
            { cache, addNode, maxGap: 2_000 },
            extend,
          );
          extracted.refId = extracted.paths.indexOf(walk);
        }
      }
      /* The fetch's floor: the shown haplotypes' walks over the whole of a
         narrow band, by a site of at most OWN_SITE_BP (floorWalks). */
      if (length < OWN_SITE_BP) {
        const walk = extracted.paths[extracted.refId];
        const over = floorWalks(cache, source, path, walk, [query.start, query.end], extend);
        if (over.length) {
          for (const info of over) for (const handle of info.path) addNode(nodeId(handle));
          const lenOf = (handle: number) => records.get(handle)?.sequenceLength ?? cache.get(handle)?.sequenceLength ?? 0;
          extracted.paths = mergeFragments([...extracted.paths, ...over], walk, lenOf, false, undefined, extend);
          extracted.refId = extracted.paths.indexOf(walk);
        }
      }
    }
  }

  const shownKeys = query.haplotypes ? new Set(query.haplotypes) : null;
  const json = writeJson(source, records, extracted, path, refStart, shownKeys);
  const picked = query.haplotypes ? keepHaplotypes(json.paths, records, query.haplotypes) : null;
  const kept = picked ? picked.kept : json;
  const around = picked?.around;
  /* Where the reference reads each kept node off the window's walk (the
     pointer places every step by it, pointer.ts): a node the extraction
     named, by the reference's own walks through it; any other - walked on,
     found by the search, the floor's - by its record (walkOn.ts
     referenceRead). Both exact, so the same in every band and after any
     pans (2026-12-04; until then the walk-on's cover of enumerated
     stretches placed the others, and what it held depended on the band and
     on what earlier fetches had read). */
  const referenceAt = referenceElsewhere(json.paths, records, (id) => id in kept.nodes);
  if (query.walkOn && extracted.refId !== null) {
    const ctx = makeContext(cache, source, path, extracted.paths[extracted.refId], [query.start, query.end]);
    for (const id of Object.keys(kept.nodes)) {
      const n = Number(id);
      if (ctx.onWalk.has(n) || id in referenceAt || named.has(n)) continue;
      const at = referenceRead(ctx, n);
      if (at !== undefined) referenceAt[id] = at;
    }
  }
  const beyond = query.walkOn && extracted.refId !== null ? referenceBeyond(cache, source, path, extracted.paths[extracted.refId], [query.start, query.end], kept, referenceAt) : undefined;
  return {
    ...kept,
    referenceAt,
    ...(located ? { located } : {}),
    ...(around ? { around } : {}),
    ...(beyond ? { beyond } : {}),
  };
}

/**
 * The reference past the walk's ends, for the sites the band's edge cuts. A kept walk that leaves the
 * reference inside the band and comes back past its edge ends, after the
 * walk-on, on the node it comes back at (referenceAt). The band holds the
 * walk's side of that site whole but only part of the reference's, so the
 * site was classed by the two lengths alone, untrimmed, while a band holding
 * both its anchors trims its matching ends: one site, two stretches. Here
 * the reference is read on, on each side, up to the farthest such node, so
 * the model can class and place the site as the band holding both anchors
 * does. Not past the band's own width, or OWN_SITE_BP where that is more
 * (every site the line's pieces count, rowsShown.ts), or the walk-on's reach.
 */
function referenceBeyond(
  cache: RecordCache,
  source: GbzSource,
  path: GbzPath,
  walk: PathInfo,
  window: [number, number],
  kept: SubgraphJson,
  referenceAt: Record<string, number>,
): SubgraphJson["beyond"] {
  const ref = kept.paths.find((p) => p.is_reference);
  const named = ref ? /\[(\d+)-(\d+)\]$/.exec(ref.name) : null;
  if (!ref || !named) return undefined;
  const start = Number(named[1]);
  const end = start + ref.length;
  const reach = Math.min(Math.max(end - start, OWN_SITE_BP), MAX_WALK_ON_BP);
  let right = -1;
  let left = Infinity;
  for (const p of kept.paths) {
    if (p.is_reference || !p.path.length) continue;
    for (const step of [p.path[0], p.path[p.path.length - 1]]) {
      const at = referenceAt[step.id];
      if (at === undefined) continue;
      const len = (kept.nodes[step.id] ?? "").length;
      if (at >= end && at - end <= reach) right = Math.max(right, at);
      if (at + len <= start && start - (at + len) <= reach) left = Math.min(left, at + len);
    }
  }
  if (right < 0 && left === Infinity) return undefined;
  const ctx = makeContext(cache, source, path, walk, window);
  const nodes: Record<string, string> = {};
  /* The reference's steps over [from, to), whole nodes from `from` on, or
     null where they do not run there without a break. */
  const read = (from: number, to: number) => {
    const steps: Array<{ id: string; is_reverse: boolean; at: number; len: number; seq: string }> = [];
    enumerateReference(
      ctx,
      from,
      to,
      (id, record, at, pos) => {
        if (at >= from && at < to) {
          const reverse = isReverse(pos.node);
          steps.push({ id: String(id), is_reverse: reverse, at, len: record.sequenceLength, seq: reverse ? reverseComplementOf(record.sequence) : record.sequence });
        }
      },
      false,
    );
    steps.sort((a, b) => a.at - b.at);
    let at = from;
    for (const step of steps) {
      if (step.at !== at) return null;
      at += step.len;
    }
    if (!steps.length || at < to) return null;
    for (const step of steps) nodes[step.id] = step.seq;
    return { from, path: steps.map((step) => ({ id: step.id, is_reverse: step.is_reverse })) };
  };
  const after = right >= 0 && right > end ? read(end, right) : null;
  const before = left < start ? read(left, start) : null;
  if (!after && !before) return undefined;
  /* Every link of these nodes to a kept node or to one another, read off
     their own records, both strands. */
  const edges: Record<string, JsonLink[]> = {};
  for (const id of Object.keys(nodes)) {
    for (const reverse of [false, true]) {
      const record = cache.get(encodeNode(Number(id), reverse));
      if (!record) continue;
      for (const successor of record.successors()) {
        const to = String(nodeId(successor));
        if (!(to in kept.nodes) && !(to in nodes)) continue;
        (edges[id] ??= []).push({ to, from_is_reverse: reverse, to_is_reverse: isReverse(successor) });
      }
    }
  }
  return { ...(before ? { before } : {}), ...(after ? { after } : {}), nodes, ...(Object.keys(edges).length ? { edges } : {}) };
}

/**
 * The fetch's floor: the shown
 * haplotypes' walks that pass over the whole of a band narrower than
 * OWN_SITE_BP by a site of at most that size - both anchors outside the
 * band, no node in it, so the band's own fetch never meets them (a 120 bp
 * view inside NA18508#1's 5,091 bp deletion at chr17:38,984,162-38,989,253,
 * where the band holds only its copies). The reference OWN_SITE_BP wide
 * about the band's middle holds an anchor of every such site: its nodes are
 * read (the walk-on's reach has enumerated their places already), the walks
 * through them stitched apart from the band's, and only these looked at: a
 * walk stepping from one side of the band straight to the other, or leaving
 * the reference on the left (coming to it on the right) for nodes the
 * reference does not read there. Those are named, the shown haplotypes'
 * followed on, and kept where they come to the reference on the far side
 * within OWN_SITE_BP: cut to the two anchors and the site between, which the
 * linear view places as a band holding an anchor does (rowAlign.ts). No
 * context is fetched there and no other haplotype's walk is followed.
 */
function floorWalks(
  cache: RecordCache,
  source: GbzSource,
  path: GbzPath,
  walk: PathInfo,
  window: [number, number],
  extend: (info: PathInfo) => boolean,
): PathInfo[] {
  const [start, end] = window;
  const ctx = makeContext(cache, source, path, walk, window);
  const from = Math.floor((start + end) / 2 - OWN_SITE_BP / 2);
  const to = from + OWN_SITE_BP;
  enumerateReference(ctx, from, to);
  const sideOf = (id: number): "left" | "right" | null => {
    if (ctx.onWalk.has(id)) return null;
    const at = readAt(ctx, id);
    if (at === undefined) return null;
    return at < start && at >= from ? "left" : at >= end && at < to ? "right" : null;
  };
  const flank = new Map<number, GbzRecord>();
  for (const id of ctx.cover.at.keys()) {
    if (!sideOf(id)) continue;
    const fw = cache.get(encodeNode(id, false));
    const rv = cache.get(encodeNode(id, true));
    if (!fw || !rv) continue;
    flank.set(fw.handle, fw);
    flank.set(rv.handle, rv);
  }
  if (!flank.size) return [];
  const lenOf = (handle: number) => cache.get(handle)?.sequenceLength ?? 0;
  const sum = (list: number[]) => list.reduce((n, h) => n + lenOf(h), 0);
  /* The walks through the two flanks, forward readings only: a site at the
     walk's own level. */
  const { paths } = extractPaths(flank, { pos: { node: -1, offset: -1 }, nodeOffset: 0, seqOffset: 0 });
  /* A node the walk leaves the reference for, whose every next node (every
     node before, coming the other way) is the reference on the same side:
     the site closes there, short of the band - most sites. Read once per
     node, whatever haplotypes take it. */
  const closesShort = new Map<number, boolean>();
  const shortOf = (handle: number, side: "left" | "right"): boolean => {
    let known = closesShort.get(handle);
    if (known === undefined) {
      const record = cache.get(side === "left" ? handle : encodeNode(nodeId(handle), !isReverse(handle)));
      const next = record ? record.successors() : [];
      known = next.length > 0 && next.every((h) => flank.has(h) && sideOf(nodeId(h)) === side);
      closesShort.set(handle, known);
    }
    return known;
  };
  const candidates = paths.filter((info) => {
    if (info.backward || info.path.some(isReverse)) return false;
    const sides = info.path.map((h) => sideOf(nodeId(h)));
    if (sides.includes("left") && sides.includes("right")) return true;
    if (sides[sides.length - 1] === "left" && info.exit && !ctx.onWalk.has(nodeId(info.exit.node))) return !shortOf(info.exit.node, "left");
    if (sides[0] === "right") {
      const prev = before(cache, info.start);
      return !!prev && !ctx.onWalk.has(nodeId(prev.node)) && !flank.has(prev.node) && !shortOf(prev.node, "right");
    }
    return false;
  });
  nameWalksPastEdge(candidates, cache);
  const out: PathInfo[] = [];
  /* A walk cut to `list`, its steps from the k-th on, own coordinates kept. */
  const cut = (info: PathInfo, k: number, list: number[]): PathInfo => ({
    ...info,
    path: list,
    len: sum(list),
    fragmentStart: info.fragmentStart === null ? null : info.fragmentStart + sum(info.path.slice(0, k)),
    exit: null,
    tail: undefined,
    stops: undefined,
  });
  for (const info of candidates) {
    if (info.pathHandle === null || info.fragmentStart === null || !extend(info)) continue;
    const sides = info.path.map((h) => sideOf(nodeId(h)));
    const atOf = (h: number) => readAt(ctx, nodeId(h))!;
    const lastLeft = sides.lastIndexOf("left");
    const firstRight = sides.indexOf("right", Math.max(0, lastLeft));
    if (lastLeft >= 0 && firstRight > lastLeft) {
      /* Straight over: both anchors are steps of this walk. */
      const a = info.path[lastLeft];
      const b = info.path[firstRight];
      if (atOf(b) - (atOf(a) + lenOf(a)) <= OWN_SITE_BP) out.push(cut(info, lastLeft, info.path.slice(lastLeft, firstRight + 1)));
      continue;
    }
    if (sides[sides.length - 1] === "left" && info.exit) {
      /* Leaves the reference on the left: on to where it comes back. */
      const a = info.path[info.path.length - 1];
      const tail = follow(ctx, info.exit, true);
      if (tail.stop !== "reference" || tail.at === undefined || tail.at < end) continue;
      if (tail.at - (atOf(a) + lenOf(a)) > OWN_SITE_BP) continue;
      const k = info.path.length - 1;
      out.push(cut({ ...info, path: [...info.path, ...tail.handles] }, k, [a, ...tail.handles]));
      continue;
    }
    if (sides[0] === "right") {
      /* Comes to the reference on the right: back to where it left. */
      const b = info.path[0];
      const head = follow(ctx, before(cache, info.start), false);
      if (head.stop !== "reference" || head.at === undefined || !head.handles.length) continue;
      const last = head.handles[head.handles.length - 1];
      if (head.at + lenOf(last) > start || atOf(b) - (head.at + lenOf(last)) > OWN_SITE_BP) continue;
      const list = [...[...head.handles].reverse(), b];
      out.push({ ...cut(info, 0, list), fragmentStart: info.fragmentStart - (head.bp - lenOf(last)) - lenOf(last) });
    }
  }
  return out;
}

/**
 * Where on the reference each node of `kept` sits, for the nodes the
 * reference's own path reads only outside the queried walk.
 *
 * The context reaches those through other haplotypes' links: a deletion
 * jumps from the window straight to where it rejoins, kilobases on, and
 * that is one step. The reference's walk through them comes back with
 * everything else, so where they are is known - CHM13's chr6 at 32,370,696
 * from a window at 32,365,651 - and taken from every walk written (`paths`),
 * the reference's other than the queried one among them, which the reply
 * does not hold.
 */
function referenceElsewhere(
  paths: JsonPath[],
  records: Map<number, GbzRecord>,
  isKept: (id: string) => boolean,
): Record<string, number> {
  const queried = paths.find((path) => path.is_reference);
  if (!queried) return {};
  const onQueried = new Set(queried.path.map((step) => step.id));
  const out: Record<string, number> = {};
  for (const walk of paths) {
    if (walk === queried || !walk.interval) continue;
    if (
      walk.sample !== queried.sample ||
      walk.haplotype !== queried.haplotype ||
      walk.contig !== queried.contig
    ) {
      continue;
    }
    /* In its path's own direction - see toJson - so counted on from its
       start. */
    let prefix = 0;
    for (const step of walk.path) {
      const length = records.get(encodeNode(Number(step.id), false))?.sequenceLength ?? 0;
      const at = walk.interval.start + prefix;
      prefix += length;
      if (onQueried.has(step.id) || !isKept(step.id)) continue;
      if (!(step.id in out)) out[step.id] = at;
    }
  }
  return out;
}

/**
 * Grows the subgraph outwards from the seeded node ends until `context` bp
 * are covered, dropping anything that was collected but not reached.
 */
function insertContext(
  records: Map<number, GbzRecord>,
  active: MinHeap,
  context: number,
  addNode: (id: number) => void,
): void {
  const visited = new Set<number>();
  const key = (node: number, side: number) => node * 2 + side;
  const toRemove = new Set<number>();
  for (const handle of records.keys()) toRemove.add(nodeId(handle));

  while (active.size > 0) {
    const { distance, node, side } = active.pop()!;
    if (visited.has(key(node, side))) continue;
    visited.add(key(node, side));
    toRemove.delete(node);
    addNode(node);

    // The other end of this node is one traversal away.
    const otherSide = flipSide(side);
    if (!visited.has(key(node, otherSide))) {
      const record = records.get(encodeNode(node, asStart(side)))!;
      const next = distance + record.sequenceLength - 1;
      if (next <= context) {
        active.push({ distance: next, node, side: otherSide });
      }
    }

    // Neighbours across this end are 1 bp away.
    const record = records.get(encodeNode(node, asEnd(side)))!;
    const next = distance + 1;
    if (next <= context) {
      for (const successor of record.successors()) {
        const id = nodeId(successor);
        const successorSide = sideStart(isReverse(successor));
        if (!visited.has(key(id, successorSide))) {
          active.push({ distance: next, node: id, side: successorSide });
        }
      }
    }
  }

  for (const id of toRemove) {
    records.delete(encodeNode(id, false));
    records.delete(encodeNode(id, true));
  }
}

/* The most records a walk is followed through past the subgraph's edge. The
   next anchor is at most ANCHOR_INTERVAL - 1 visits away, so this has to be at
   least the interval - the two are equal, and checking this many consecutive
   visits always covers one. Mirrors WALK_ON_LIMIT in gbz-base. */
const WALK_ON_LIMIT = 100;

/**
 * Names walks that met no anchor inside the subgraph, after gbz-base's
 * `name_walks_from_db`.
 *
 * Only one visit in every ANCHOR_INTERVAL along a sequence carries an anchor,
 * so a walk through a few nodes can cross none. Its sequence does not stop at
 * the edge of the subgraph, though: following it on through records read from
 * the database reaches an anchor within a few more nodes. The distance walked
 * to get there goes into the prefix, not into the walk, so the walk itself is
 * unchanged and the projection is the one an anchor inside it would use.
 *
 * A walk that reaches the end of its sequence first stays anonymous. A
 * database built with the last visit of every sequence anchored has none.
 */
function nameWalksPastEdge(paths: PathInfo[], cache: RecordCache): void {
  for (const info of paths) {
    if (info.pathHandle !== null || !info.exit) continue;
    let pos: Pos | null = info.exit;
    let extra = 0;
    for (let step = 0; step < WALK_ON_LIMIT && pos; step++) {
      const record = cache.get(pos.node);
      if (!record) break;
      const nodeLen = record.sequenceLength;
      const anchor = record.anchorAt(pos.offset);
      if (anchor) {
        info.pathHandle = Math.floor(anchor.seqId / 2);
        info.backward = anchor.seqId % 2 === 1;
        info.fragmentStart = fragmentStartFrom(
          anchor.seqId,
          anchor.bpOffset,
          info.len + extra,
          nodeLen,
          info.len,
        );
        break;
      }
      extra += nodeLen;
      const next = record.lf(pos.offset);
      pos = next && next.node !== ENDMARKER ? next : null;
    }
  }
}

/**
 * Stitches the GBWT positions in the subgraph back into walks. Every position
 * with no predecessor inside the subgraph starts one; its successors, one
 * after another, are a haplotype's traversal of this window.
 *
 * The GBWT stores every path twice, as it reads and mirrored (last node
 * first, every node flipped), so every walk is here in both forms and one is
 * kept, the canonical one (codec.ts pathIsCanonical, by the first and last
 * handle), as gbz-base keeps it. A walk that starts and ends on forward
 * handles is always the kept form, and its mirror starts on the other strand
 * of the node it ends on. So the forward handles' starts are taken first,
 * and a reverse handle's starts are not taken at all when there are exactly
 * as many of them as such walks ending on its node: they are those walks'
 * mirrors, every one of which would be dropped. Where there are more, some
 * are walks that start on a reverse handle and end on a forward one, whose
 * two forms both start reversed, and all the handle's starts are taken.
 *
 * The records are numbered in the order of their handles and their walks
 * kept as the record stores them, in runs: so many walks in a row that take
 * the same edge, which land in a row in the next record (GbzRecord.runsInto).
 * A wide band holds millions of steps in some tens of thousands of runs, so
 * the walks are not followed one at a time: the records are crossed in order
 * and each run hands its walks on to the next record at once (see the sweep
 * below). A walk's own list of steps is
 * made only when it is asked for.
 */
function extractPaths(
  records: Map<number, GbzRecord>,
  refStart: { pos: Pos; nodeOffset: number; seqOffset: number },
): { paths: PathInfo[]; refId: number | null; refOffset: number | null } {
  /* Insertion order of `records` is the order handles were added, but the
     Rust side iterates a BTreeMap. Sort so the walks come out in the same
     order and the JSON can be compared directly. */
  const handles = [...records.keys()].sort((a, b) => a - b);
  const count = handles.length;
  const indexOf = new Map<number, number>();
  for (let i = 0; i < count; i++) indexOf.set(handles[i], i);

  /* By record: the record, its node's length, its runs (TraceTables); by
     record and edge, the record the edge leads to, -1 where that is not in
     the subgraph or the walk ends (the endmarker). */
  const recordAt: GbzRecord[] = new Array(count);
  const lengthAt: number[] = new Array(count);
  const targetAt: Int32Array[] = new Array(count);
  const walkOf: Int32Array[] = new Array(count);
  /* One list for every record's visits, each record's its own stretch of it. */
  const firstVisit = new Int32Array(count + 1);
  const runFirst = new Int32Array(count + 1);
  const edgeList: number[] = [];
  const lenList: number[] = [];
  let maxEdges = 0;
  for (let i = 0; i < count; i++) {
    const record = records.get(handles[i])!;
    recordAt[i] = record;
    lengthAt[i] = record.sequenceLength;
    targetAt[i] = Int32Array.from(record.edges, (one) => (one.node === ENDMARKER ? -1 : (indexOf.get(one.node) ?? -1)));
    if (record.edges.length > maxEdges) maxEdges = record.edges.length;
    runFirst[i] = edgeList.length;
    const total = firstVisit[i] + record.runsInto(edgeList, lenList);
    if (!Number.isSafeInteger(total) || total > 8_000_000) {
      throw new Error("Too many graph visits to display. Zoom in to a smaller region.");
    }
    firstVisit[i + 1] = total;
  }
  runFirst[count] = edgeList.length;
  const runEdge = Int32Array.from(edgeList);
  const runLen = Int32Array.from(lenList);
  const runFrom = new Int32Array(runEdge.length);
  const runLands = new Int32Array(runEdge.length);
  const visits = firstVisit[count];
  const traceOf = new Int32Array(visits).fill(-1);
  for (let i = 0; i < count; i++) walkOf[i] = traceOf.subarray(firstVisit[i], firstVisit[i + 1]);
  /* Where each run starts in its record and where it lands in the next;
     `led`: a walk inside the subgraph leads to the visit. A run that lands
     past the next record's walks leads to none there. */
  const led = new Uint8Array(visits);
  const landing = new Int32Array(maxEdges);
  for (let i = 0; i < count; i++) {
    const edges = recordAt[i].edges;
    for (let e = 0; e < edges.length; e++) landing[e] = edges[e].offset;
    const target = targetAt[i];
    let from = 0;
    for (let r = runFirst[i], stop = runFirst[i + 1]; r < stop; r++) {
      const e = runEdge[r];
      const n = runLen[r];
      runFrom[r] = from;
      runLands[r] = landing[e];
      const to = target[e];
      if (to >= 0) {
        const a = firstVisit[to] + landing[e];
        const b = Math.min(a + n, firstVisit[to + 1]);
        if (b > a) led.fill(1, a, b);
      }
      landing[e] += n;
      from += n;
    }
  }
  const tables = { handles, runFirst, runEdge, runFrom, runLands, targetAt, walkOf };
  /* The visit that follows visit `w` of record `at` (visits numbered through
     all the records), its record left in `stepTo`. OUT: the walk ends or
     leaves the subgraph here. PAST: it lands past the next record's walks
     (`stepTo` that record, `stepLands` where). */
  const OUT = -1;
  const PAST = -2;
  let stepTo = -1;
  let stepLands = 0;
  const after = (at: number, w: number): number => {
    const visit = w - firstVisit[at];
    const r = runHolding(tables, at, visit);
    stepTo = targetAt[at][runEdge[r]];
    stepLands = runLands[r] + (visit - runFrom[r]);
    if (stepTo < 0) return OUT;
    const next = firstVisit[stepTo] + stepLands;
    return next < firstVisit[stepTo + 1] ? next : PAST;
  };
  const refRecord = indexOf.get(refStart.pos.node);
  const refVisit =
    refRecord !== undefined && refStart.pos.offset >= 0 && refStart.pos.offset < firstVisit[refRecord + 1] - firstVisit[refRecord]
      ? firstVisit[refRecord] + refStart.pos.offset
      : -1;

  /* ── The walks, carried record by record, run by run ────────────────
     A walk is not followed alone from its start to its end. The records
     are crossed in order (sweep), and each run hands its walks' numbers,
     and the bases each has read so far, to the visits they land on: one
     copy of a stretch of the list. Where the next record lies ahead in the
     order its visits are taken up when its turn comes. Where it lies
     behind - a walk that turns back, changes strand, or runs against the
     order - each walk of the run is followed alone from there until it is
     ahead again or ends. Every visit belongs to one walk, so the marks are
     the same whatever the order; the order only decides how much is
     followed alone (measured 2026-12-18: none on the HLA band, whose
     10.2 million visits are 69,030 runs). */
  const basesAt = new Int32Array(visits);
  const turn = new Int32Array(count);
  /** By walk: its first visit and its record, and its last (where it ends,
      leaves, or lands past the next record's walks) and its record. */
  const startOf: number[] = [];
  const startAt: number[] = [];
  const endOf: number[] = [];
  const endAt: number[] = [];
  /** The records of one strand, in the direction most of their edges run. */
  const orderOf = (reverse: boolean): number[] => {
    const own: number[] = [];
    let up = 0;
    let down = 0;
    for (let i = 0; i < count; i++) {
      if (isReverse(handles[i]) !== reverse) continue;
      own.push(i);
      const target = targetAt[i];
      for (let e = 0; e < target.length; e++) {
        const to = target[e];
        if (to < 0 || isReverse(handles[to]) !== reverse) continue;
        if (to > i) up += 1;
        else if (to < i) down += 1;
      }
    }
    return up >= down ? own : own.reverse();
  };
  /** One walk followed alone from visit `w` of record `at`, which is marked,
      until it is ahead of turn `k` or ends. The sweep calls it from the
      record being crossed, so `w` is where the sweep has got to: a walk that
      comes back into that record at a later visit is ahead too, and is
      taken up there (without this it was followed a second time: the same
      values, and work that grew with every loop a walk made; the review of
      2026-12-18). */
  const chase = (w: number, at: number, k: number): void => {
    const home = at;
    const reached = w;
    const id = traceOf[w];
    let bases = basesAt[w];
    for (;;) {
      const next = after(at, w);
      if (next < 0) {
        endOf[id] = w;
        endAt[id] = at;
        return;
      }
      bases += lengthAt[at];
      traceOf[next] = id;
      basesAt[next] = bases;
      if (turn[stepTo] > k || (stepTo === home && next > reached)) return;
      w = next;
      at = stepTo;
    }
  };
  /** The records of `order` crossed once. A visit no walk leads to starts a
      walk (on the records `begins` marks, where given). A walk numbered
      under `floor` is an earlier sweep's and is whole already: handing it
      on again writes what is there, and it is not followed or ended again. */
  const sweep = (order: number[], begins: Uint8Array | null, floor: number): void => {
    turn.fill(-1);
    for (let k = 0; k < order.length; k++) turn[order[k]] = k;
    for (let k = 0; k < order.length; k++) {
      const i = order[k];
      const base = firstVisit[i];
      if (!begins || begins[i]) {
        for (let v = base, end = firstVisit[i + 1]; v < end; v++) {
          if (traceOf[v] >= 0 || led[v]) continue;
          traceOf[v] = startOf.push(v) - 1;
          startAt.push(i);
          endOf.push(-1);
          endAt.push(-1);
        }
      }
      const len = lengthAt[i];
      const target = targetAt[i];
      for (let r = runFirst[i], stop = runFirst[i + 1]; r < stop; r++) {
        const a = base + runFrom[r];
        const n = runLen[r];
        const to = target[runEdge[r]];
        /* How many of the run's walks land on a visit of the next record. */
        let m = 0;
        if (to >= 0) {
          const b = firstVisit[to] + runLands[r];
          m = Math.max(0, Math.min(n, firstVisit[to + 1] - b));
          if (turn[to] > k) {
            /* Ahead: the run handed on at once. */
            if (m > 0) {
              traceOf.copyWithin(b, a, a + m);
              for (let j = 0; j < m; j++) basesAt[b + j] = basesAt[a + j] + len;
            }
          } else {
            for (let v = a; v < a + m; v++) if (traceOf[v] >= floor) chase(v, i, k);
          }
        }
        /* The rest end here: the walk ends, leaves, or lands past the next record's walks. */
        for (let v = a + m; v < a + n; v++) {
          const id = traceOf[v];
          if (id < floor) continue;
          endOf[id] = v;
          endAt[id] = i;
        }
      }
    }
  };
  /** The record a walk's last visit lands past (PAST), or -1; `stepLands` where. */
  const pastOf = (id: number): number => (after(endAt[id], endOf[id]) === PAST ? stepTo : -1);
  const lastOf = (id: number): number => {
    const past = pastOf(id);
    return past >= 0 ? handles[past] : handles[endAt[id]];
  };
  /** The walk through the reference's start, among the walks numbered from `from`. */
  let refWalk = -1;
  const findRef = (from: number): void => {
    if (refWalk >= 0) return;
    if (refVisit >= 0 && traceOf[refVisit] >= 0) {
      refWalk = traceOf[refVisit];
      return;
    }
    for (let id = from; id < startOf.length; id++) {
      const past = pastOf(id);
      if (past >= 0 && handles[past] === refStart.pos.node && stepLands === refStart.pos.offset) {
        refWalk = id;
        return;
      }
    }
  };

  /* The forward handles' starts first. By handle, how many walks that start
     and end on forward handles end there: each one's mirror starts on the
     handle's other strand. */
  sweep(orderOf(false), null, 0);
  const forwardEnds = new Map<number, number>();
  for (let id = 0; id < startOf.length; id++) {
    const last = lastOf(id);
    if (!isReverse(last)) forwardEnds.set(last, (forwardEnds.get(last) ?? 0) + 1);
  }
  findRef(0);
  /* A reverse handle's starts: left where they are exactly those mirrors. */
  const begins = new Uint8Array(count);
  const skipped: number[] = [];
  let some = false;
  for (let at = 0; at < count; at++) {
    if (!isReverse(handles[at])) continue;
    let starts = 0;
    for (let v = firstVisit[at]; v < firstVisit[at + 1]; v++) if (!led[v]) starts += 1;
    if (!starts) continue;
    const mirrors = forwardEnds.get(encodeNode(nodeId(handles[at]), false)) ?? 0;
    if (starts === mirrors) skipped.push(at);
    else {
      begins[at] = 1;
      some = true;
    }
  }
  let reverseOrder: number[] | null = null;
  if (some) {
    const from = startOf.length;
    sweep((reverseOrder = orderOf(true)), begins, from);
    findRef(from);
  }
  /* A reference path stored against the canonical direction is the mirror
     of a walk kept above, and was skipped with the others: carried after
     all, as it was before the skipping. */
  if (refWalk < 0 && skipped.length) {
    begins.fill(0);
    for (const at of skipped) begins[at] = 1;
    const from = startOf.length;
    sweep(reverseOrder ?? orderOf(true), begins, from);
    findRef(from);
  }

  /* The walk is one GBWT sequence, so a single anchor anywhere on it names
     the whole walk. Only sampled occurrences carry one: by walk, the first
     along it (the fewest bases before it), with those bases and the length
     of its node. */
  const walks = startOf.length;
  const anchorOf: Array<PathAnchor | null> = new Array(walks).fill(null);
  const prefixOf = new Int32Array(walks);
  const nodeLenOf = new Int32Array(walks);
  for (let i = 0; i < count; i++) {
    const anchors = recordAt[i].pathAnchors;
    if (!anchors.length) continue;
    const own = firstVisit[i + 1] - firstVisit[i];
    for (const anchor of anchors) {
      if (!(anchor.nodeOffset >= 0 && anchor.nodeOffset < own)) continue;
      const v = firstVisit[i] + anchor.nodeOffset;
      const id = traceOf[v];
      if (id < 0) continue;
      if (anchorOf[id] === null || basesAt[v] < prefixOf[id]) {
        anchorOf[id] = anchor;
        prefixOf[id] = basesAt[v];
        nodeLenOf[id] = lengthAt[i];
      }
    }
  }

  /* The walks kept, ordered by start. */
  const kept: Array<{ start: number; info: PathInfo; isRef: boolean }> = [];
  let refOffset: number | null = null;
  for (let id = 0; id < walks; id++) {
    const start = startOf[id];
    const first = startAt[id];
    const offset = start - firstVisit[first];
    const handle = handles[first];
    const end = endOf[id];
    const at = endAt[id];
    const past = after(at, end) === PAST ? stepTo : -1;
    const lands = stepLands;
    let len = basesAt[end] + lengthAt[at];
    let anchor = anchorOf[id];
    let anchorPrefix = prefixOf[id];
    let anchorNodeLen = nodeLenOf[id];
    let exit: Pos | null = null;
    if (past >= 0) {
      /* A position past the next record's walks has nowhere to go on to:
         its node is the walk's last. */
      if (!anchor) {
        const found = recordAt[past].anchorAt(lands);
        if (found) {
          anchor = found;
          anchorPrefix = len;
          anchorNodeLen = lengthAt[past];
        }
      }
      len += lengthAt[past];
    } else {
      /* Where the sequence goes after this node, if it goes on out of the
         subgraph rather than ending. */
      const node = recordAt[at].edges[runEdge[runHolding(tables, at, end - firstVisit[at])]].node;
      if (node !== ENDMARKER) exit = { node, offset: lands };
    }
    const isRef = id === refWalk;
    if (isRef) {
      /* The steps of the walk before the reference's start. */
      let before = 0;
      let w = start;
      let record = first;
      while (w !== refVisit) {
        const next = after(record, w);
        if (next < 0) break;
        w = next;
        record = stepTo;
        before += 1;
      }
      refOffset = w === refVisit ? before : before + 1;
    }
    const last = past >= 0 ? handles[past] : handles[at];
    if (!isRef && !pathIsCanonical([handle, last])) continue;
    /* Project the anchor back to the start of the fragment. A walk through
       fewer nodes than the sampling interval can miss every anchor; it keeps
       `exit`, and nameWalksPastEdge follows its sequence on to one. */
    const info = {
      len,
      pathHandle: anchor ? Math.floor(anchor.seqId / 2) : null,
      fragmentStart: anchor ? fragmentStartFrom(anchor.seqId, anchor.bpOffset, anchorPrefix, anchorNodeLen, len) : null,
      backward: anchor !== null && anchor.seqId % 2 === 1,
      start: { node: handle, offset },
      exit,
    } as PathInfo;
    stepsWhenRead(info, tables, first, offset);
    kept.push({ start, isRef, info });
  }

  kept.sort((a, b) => a.start - b.start);
  const paths: PathInfo[] = [];
  let refId: number | null = null;
  for (const walk of kept) {
    if (walk.isRef) refId = paths.length;
    paths.push(walk.info);
  }

  return { paths, refId, refOffset };
}

interface TraceTables {
  handles: number[];
  runFirst: Int32Array;
  runEdge: Int32Array;
  runFrom: Int32Array;
  runLands: Int32Array;
  targetAt: Int32Array[];
  walkOf: Int32Array[];
}

/** Materialize the walk's steps on the first read. */
function stepsWhenRead(info: PathInfo, tables: TraceTables, first: number, offset: number): void {
  let steps: number[] | null = null;
  Object.defineProperty(info, "path", {
    enumerable: true,
    configurable: true,
    get: () => (steps ??= stepsFrom(tables, first, offset)),
    set: (value: number[]) => {
      steps = value;
    },
  });
}

/** The run of record `at` that holds its visit `visit`. */
function runHolding(tables: TraceTables, at: number, visit: number): number {
  const { runFirst, runFrom } = tables;
  let low = runFirst[at];
  let high = runFirst[at + 1] - 1;
  while (low < high) {
    const mid = (low + high + 1) >> 1;
    if (runFrom[mid] <= visit) low = mid;
    else high = mid - 1;
  }
  return low;
}

/** A walk's steps, followed from its first visit through the records' runs
    until it ends, leaves the subgraph, or lands past a record's walks. */
function stepsFrom(tables: TraceTables, first: number, offset: number): number[] {
  const { handles, runEdge, runFrom, runLands, targetAt, walkOf } = tables;
  const walk: number[] = [];
  let at = first;
  let visit = offset;
  for (;;) {
    if (walk.length >= 1_000_000) throw new Error("The graph walk is too long. Zoom in to a smaller region.");
    walk.push(handles[at]);
    if (visit >= walkOf[at].length) break;
    const r = runHolding(tables, at, visit);
    const to = targetAt[at][runEdge[r]];
    if (to < 0) break;
    visit = runLands[r] + (visit - runFrom[r]);
    at = to;
  }
  return walk;
}

/** A walk's steps as written: in its own path's direction (see toJson). */
function stepsWritten(info: PathInfo): JsonPath["path"] {
  const steps = info.backward ? [...info.path].reverse() : info.path;
  return steps.map((handle) => ({
    id: String(nodeId(handle)),
    is_reverse: isReverse(handle) !== info.backward,
  }));
}

function writeJson(
  source: GbzSource,
  records: Map<number, GbzRecord>,
  extracted: {
    paths: PathInfo[];
    refId: number | null;
    refOffset: number | null;
  },
  refPath: GbzPath,
  refStart: { pos: Pos; nodeOffset: number; seqOffset: number },
  shown: ReadonlySet<string> | null,
): SubgraphJson {
  const handles = !shown ? [...records.keys()].sort((a, b) => a - b) : [];

  const nodes: Record<string, string> = {};
  for (const handle of handles) {
    if (!isReverse(handle)) nodes[nodeId(handle)] = records.get(handle)!.sequence;
  }

  /* Each link in one of its two forms - see edgeIsCanonical - under the
     node it leaves. */
  const edges: Record<string, JsonLink[]> = {};
  for (const handle of handles) {
    for (const successor of records.get(handle)!.successors()) {
      if (!records.has(successor) || !edgeIsCanonical(handle, successor)) continue;
      (edges[nodeId(handle)] ??= []).push({
        to: String(nodeId(successor)),
        from_is_reverse: isReverse(handle),
        to_is_reverse: isReverse(successor),
      });
    }
  }

  /* Path names, resolved once per distinct handle. */
  const names = new Map<number, GbzPath>();
  for (const info of extracted.paths) {
    if (info.pathHandle !== null && !names.has(info.pathHandle)) {
      const named = pathNamed(source, info.pathHandle);
      if (named) names.set(info.pathHandle, named);
    }
  }

  const { paths: infos, refId, refOffset } = extracted;

  /* Whether the haplotype has another fragment of the contig on one side
     of this one: the graph build left out the stretch between them. */
  const moreFragments = (path: GbzPath, side: "head" | "tail"): boolean => {
    if (side === "head") {
      return (
        path.fragment > 0 &&
        source.findPath(path.sample, path.contig, path.haplotype, path.fragment - 1) !== null
      );
    }
    const last = source.findPath(path.sample, path.contig, path.haplotype, Number.MAX_SAFE_INTEGER);
    return !!last && last.fragment > path.fragment;
  };

  /* The reference walk's interval is the query interval grown to whole nodes;
     it is recovered by measuring back from the query position to the start of
     the walk. */
  let refInterval: { start: number; end: number } | null = null;
  if (refId !== null && refOffset !== null) {
    const info = infos[refId];
    let back = refStart.nodeOffset;
    for (let i = 0; i < refOffset; i++) {
      back += records.get(info.path[i])!.sequenceLength;
    }
    const start = refStart.seqOffset - back;
    refInterval = { start, end: start + info.len };
  }

  const toJson = (
    info: PathInfo,
    id: number,
    name: string,
    fragment: number,
  ): JsonPath => {
    /* In its own path's direction - the haplotype's. Every path is in the
       GBWT both ways round, and the walk kept is the canonical one (see
       pathIsCanonical), which for a walk on the reverse strand at both ends
       is its path read backwards. Given that way, with its path's
       coordinates, it counted up along a stretch its contig runs down, and
       read forwards: a contig read backwards, or the middle of an inversion
       - HG002#1 at chr14:54,815,000, where a wider window has it on the
       reverse strand. Not as gbz-base's `query` writes it, for these. */
    const named =
      info.pathHandle !== null ? names.get(info.pathHandle) : undefined;
    const value: JsonPath = {
      name,
      path: stepsWritten(info),
      is_reference: id === refId,
      backward: info.backward,
      length: info.len,
    };
    if (info.pathHandle !== null) value.path_handle = String(info.pathHandle);
    const meta = named ?? (id === refId ? refPath : undefined);
    if (meta) {
      value.sample = meta.sample;
      value.contig = meta.contig;
      value.haplotype = meta.haplotype;
    }
    if (info.fragmentStart !== null) value.fragment_start = info.fragmentStart;
    if (info.stops) {
      const ends: NonNullable<JsonPath["ends"]> = {};
      for (const side of ["head", "tail"] as const) {
        const stop = info.stops[side];
        if (!stop) continue;
        ends[side] = {
          stop: stop.stop,
          bp: stop.bp,
          ...(stop.stop === "end" && named ? { more: moreFragments(named, side) } : {}),
        };
      }
      value.ends = ends;
    }

    if (id === refId && refInterval) {
      value.interval = {
        start: refPath.fragment + refInterval.start,
        end: refPath.fragment + refInterval.end,
      };
    } else if (info.fragmentStart !== null) {
      value.interval = {
        start: fragment + info.fragmentStart,
        end: fragment + info.fragmentStart + info.len,
      };
    }
    return value;
  };

  /* Field order follows the Rust writer: name, path, then the added fields. */
  const paths: JsonPath[] = [];
  if (refId !== null && refInterval) {
    const info = infos[refId];
    const start = refPath.fragment + refInterval.start;
    const end = refPath.fragment + refInterval.end;
    const value = toJson(info, refId, `${refPath.sample}#${refPath.haplotype}#${refPath.contig}[${start}-${end}]`, refPath.fragment);
    paths.push(value);
  }

  /* The counter advances on every non-reference walk, named or not, matching
     the `haplotype += 1` at the end of the Rust loop. Incrementing it only for
     anonymous walks numbers them differently as soon as a named walk precedes
     one, which the dense encoding hid because walks were almost never
     anonymous. */
  let anonymousHaplotype = 1;
  /* A walk that reads the same backwards - a hairpin's turn, u+ u-, cut
     down to its two steps by the window's edge - is canonical both ways
     round, and the GBWT gives it twice: the same stretch of its path, once
     from each orientation. Kept once; twice, the bar read it as a dupe. */
  const kept = new Set<string>();
  for (let id = 0; id < infos.length; id++) {
    if (id === refId) continue;
    const info = infos[id];
    if (info.pathHandle !== null && info.fragmentStart !== null) {
      const key = `${info.pathHandle}:${info.fragmentStart}:${info.len}`;
      if (kept.has(key)) {
        anonymousHaplotype += 1;
        continue;
      }
      kept.add(key);
    }
    const named =
      info.pathHandle !== null ? names.get(info.pathHandle) : undefined;
    // Also keep other walks of the reference so off-window nodes can be located.
    if (shown && named && named.sample !== refPath.sample &&
        !shown.has(`${named.sample}#${named.haplotype}`)) continue;
    let name: string;
    let fragment = 0;
    if (named && info.fragmentStart !== null) {
      fragment = named.fragment;
      const start = fragment + info.fragmentStart;
      name = `${named.sample}#${named.haplotype}#${named.contig}[${start}-${start + info.len}]`;
    } else if (info.fragmentStart !== null) {
      const start = info.fragmentStart;
      name = `unknown#${anonymousHaplotype}#${refPath.contig}[${start}-${start + info.len}]`;
    } else {
      name = `unknown#${anonymousHaplotype}#${refPath.contig}[0-${info.len}]`;
    }
    const value = toJson(info, id, name, fragment);
    paths.push(value);
    anonymousHaplotype += 1;
  }

  return { nodes, edges, paths };
}

/* A path's name and place by its handle: a fact of the database, asked once
   a source (the fetch asked twice a band: to choose the walks followed on,
   and to write them). */
const pathNames = new WeakMap<GbzSource, Map<number, GbzPath | null>>();
function pathNamed(source: GbzSource, handle: number): GbzPath | null {
  let names = pathNames.get(source);
  if (!names) pathNames.set(source, (names = new Map()));
  let named = names.get(handle);
  if (named === undefined) names.set(handle, (named = source.getPath(handle)));
  return named;
}

/** A walk's haplotype as `sample#haplotype`, from its fields or its name. */
export function haplotypeKey(path: JsonPath): string {
  if (path.sample !== undefined && path.haplotype !== undefined) {
    return `${path.sample}#${path.haplotype}`;
  }
  const [sample, haplotype] = path.name.split("#");
  return `${sample}#${haplotype ?? 0}`;
}

/**
 * Of every walk written, the walks of `haplotypes` - `sample#haplotype`
 * keys - and the reference's walk, with only the nodes and links those
 * walks use (`kept`): a node only an unpicked haplotype reads is not part of
 * what was asked for.
 *
 * And the kept nodes' links to fetched nodes no shown walk uses, with those
 * nodes' lengths (`around`): a card lists every fetched neighbour of a node,
 * the alternatives other haplotypes take included, not only the shown
 * haplotypes'.
 *
 * Both written straight from the records of the kept nodes, in one pass over
 * them: a link is stored once, in the form edgeIsCanonical names, under the
 * node it leaves, the forward strand's links before the reverse's. Until
 * 2026-12-19 every node and link of the band was written first and these
 * picked out of that.
 */
function keepHaplotypes(
  walks: JsonPath[],
  records: Map<number, GbzRecord>,
  haplotypes: Iterable<string>,
): { kept: SubgraphJson; around: { edges: Record<string, JsonLink[]>; lengths: Record<string, number> } } {
  const wanted = new Set(haplotypes);
  const paths = walks.filter(
    (path) => path.is_reference || wanted.has(haplotypeKey(path)),
  );
  const isKept = new Set<number>();
  for (const path of paths) {
    for (const step of path.path) {
      const id = Number(step.id);
      if (!isKept.has(id) && records.has(encodeNode(id, false))) isKept.add(id);
    }
  }
  const nodes: Record<string, string> = {};
  const edges: Record<string, JsonLink[]> = {};
  const around: Record<string, JsonLink[]> = {};
  const lengths: Record<string, number> = {};
  /* The nodes not kept that a kept node has a link with: such a link may be
     stored under the other node, in its other form. */
  const outside = new Set<number>();
  /** A node's stored links, sorted by whether the far end is kept. */
  const links = (id: number, toKept: JsonLink[] | null, toOther: JsonLink[] | null): void => {
    for (let strand = 0; strand < 2; strand++) {
      const handle = encodeNode(id, strand === 1);
      const record = records.get(handle);
      if (!record) continue;
      for (const edge of record.edges) {
        const successor = edge.node;
        if (successor === ENDMARKER || !records.has(successor)) continue;
        const to = nodeId(successor);
        const kept = isKept.has(to);
        if (!kept && toOther) outside.add(to);
        const list = kept ? toKept : toOther;
        if (list && edgeIsCanonical(handle, successor)) list.push({ to: String(to), from_is_reverse: strand === 1, to_is_reverse: isReverse(successor) });
      }
    }
  };
  /* Written by node id, ascending, as the whole band's lists were: the order
     of the reply's keys does not then rest on how an object orders its keys
     (ascending for ids under 2^32 only). */
  const ascending = (a: number, b: number) => a - b;
  const aroundOf = new Map<number, JsonLink[]>();
  for (const id of [...isKept].sort(ascending)) {
    nodes[id] = records.get(encodeNode(id, false))!.sequence;
    const own: JsonLink[] = [];
    const off: JsonLink[] = [];
    links(id, own, off);
    if (own.length) edges[id] = own;
    if (off.length) aroundOf.set(id, off);
  }
  const others = [...outside].sort(ascending);
  for (const id of others) {
    lengths[id] = records.get(encodeNode(id, false))?.sequenceLength ?? 0;
    const back: JsonLink[] = [];
    links(id, back, null);
    if (back.length) aroundOf.set(id, back);
  }
  for (const id of [...aroundOf.keys()].sort(ascending)) around[id] = aroundOf.get(id)!;
  return { kept: { nodes, edges, paths }, around: { edges: around, lengths } };
}
