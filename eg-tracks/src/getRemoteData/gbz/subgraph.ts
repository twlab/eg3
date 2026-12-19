import { axisOf, overBubble, readsSite, siteReads, stepsBetweenOf } from "./pointer";
import { adjacencyOf, clustersOf, handleOf, leaksInGraph, nodeOfHandle, sealStops, sealedInterior } from "./sites";
import {
  edgeIsCanonical,
  encodeNode,
  ENDMARKER,
  fragmentStartFrom,
  isReverse,
  nodeId,
  pathIsCanonical,
} from "./codec";
import type { Pos } from "./codec";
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
  haplotype?: number;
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
  /** "later": answer without `carriers` (the site tally, about half of a
      wide band's query) and with a `tally` number that asks for them
      afterwards, so the rows can be drawn first (PLAN-rows-first.md). */
  tally?: "later";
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
  /** How common each node and allele is in the whole pangenome. */
  carriers?: Carriers;
  /** Node id -> where on the reference its own path reads that node,
      for nodes it reads only outside the queried walk; see
      referenceElsewhere. */
  referenceAt?: Record<string, number>;
  /** For each shown haplotype with no walk through the fetched nodes, what
      the search along the reference found; see locate.ts. */
  located?: Record<string, Located>;
  /** The kept nodes' links to fetched nodes no shown walk uses, and those
      nodes' lengths, so a card can list every fetched neighbour of a node;
      see aroundKept. Their carriers are counted with the rest. */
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
  /** With `tally: "later"` asked for: there are no `carriers` yet, and this
      number asks for them (`tallyOf`; the worker's "tally" request). */
  tally?: number;
}

/* ── Carriers ──────────────────────────────────────────────────────────
   How many haplotypes in the whole pangenome take a node or an allele, not
   just the few asked for. Every walk through the window is extracted
   anyway - keepHaplotypes only drops them afterwards - so counting them
   first is one pass over walks already in memory. */
export interface Carriers {
  /** Haplotypes with a walk in the window. */
  total: number;
  /** Node id -> how many of them visit it. */
  nodes: Record<string, number>;
  /** alleleKey -> how many of them take that allele. */
  alleles: Record<string, number>;
  /** Rule D (PLAN-nested.md, PLAN-bubble-sites.md in eg3/claude-memory):
      at each site a kept walk reads with a bubble (its anchor before and
      anchor after; the code's word: junction), what every haplotype reads
      there. Keyed "left>right" by the two anchors' node ids. */
  versions?: Record<string, JunctionVersions>;
  /** The merged sites (PLAN-merge.md): where pairs overlap on the
      reference and the stretch between the outer anchors is sealed in the
      graph, one site under the outer anchors' key, in place of its pairs.
      The pairs stay in `versions` for the card's list of sites inside. */
  merged?: Record<string, MergedSite>;
  /** The haplotypes counted for the versions: those with a walk in the
      window, the reference sample's left out. */
  versionTotal?: number;
  /** Node id -> its sequence, for the versions' nodes the kept walks do
      not read (up to VERSION_BASES_CAP bases a version). */
  versionNodes?: Record<string, string>;
  /** The haplotypes' names ("sample#haplotype"), by the index the sites'
      `who` and `straightWho` lists use: a site's card lists who reads
      an allele when its count is clicked (the user, 2026-12-06: "when
      clicking the number ... expands to show all the haps of the one you
      clicked"). Not sent on a band with more sites than WHO_SITES_MAX. */
  versionWho?: string[];
}

/** A band with more sites than this sends no list of who reads each
    allele: zoomed far out a band has thousands of sites, and a list a site
    for every haplotype would be most of the reply. The counts stay. */
export const WHO_SITES_MAX = 2000;

/**
 * A site is a pair of anchors, the anchor before and the anchor after,
 * that a walk placed by the pointer (pointer.ts) reads with a bubble
 * between: its version there is the run of nodes between the two, on the
 * reference's strand, or nothing for a deletion. An insertion site is the
 * case where the two anchors are consecutive. A walk that anchors every
 * reference step from the one anchor to the other reads straight across;
 * one with a bubble over the stretch that has other anchors anchors other
 * nodes. Each version with how many haplotypes read it, counted once per
 * haplotype, the reference sample's own walks left out; the straight
 * readers; those anchoring other nodes; and the reference between the
 * anchors in bases.
 */
export interface JunctionVersions {
  versions: Array<{ nodes: Array<{ id: string; reverse: boolean }>; bases: number; count: number; who?: number[] }>;
  straight: number;
  /** The haplotypes reading straight across, and (each version's `who`)
      those reading each version: indexes into Carriers.versionWho. Left
      out on a band with more sites than WHO_SITES_MAX. */
  straightWho?: number[];
  others: number;
  refLen: number;
  /** The stretch between the two anchors is sealed in the graph (a snarl
      with no cycle or tip): every walk through it enters by the one and
      leaves by the other. Checked against the graph's own records. */
  sealed: boolean;
  /** The sealed sites inside the alleles (PLAN-site-marks.md, step 2). */
  inner?: InnerSite[];
}

/**
 * A sealed site inside a site's alleles (PLAN-site-marks.md, step 2): a node `from` that two or
 * more alleles read once and leave differently, the first node `to` after it that every allele
 * through `from` reads once after it, one of the two not on the band's reference walk, the stretch
 * between sealed in the graph and read two or more ways. Each reading once per haplotype.
 */
export interface InnerSite {
  from: { id: string; reverse: boolean };
  to: { id: string; reverse: boolean };
  readings: Array<{ nodes: Array<{ id: string; reverse: boolean }>; bases: number; count: number }>;
}

/**
 * A merged site: overlapping pairs whose outer anchors seal the stretch.
 * Every walk anchoring both outer anchors reads a version there, its
 * steps between the two, the reference nodes it reads inside included;
 * a walk whose steps between are exactly the reference's reads straight;
 * one with a bubble over the stretch that anchors only one or neither
 * outer anchor is partial. Once per haplotype, the reference sample's own
 * walks left out.
 */
export interface MergedSite {
  /** The pairs' keys, as in `versions`. */
  pairs: string[];
  /** Where the site's bounds come from: "band", a cluster of overlapping
      pairs sealed in the band's graph and the records; "chains", a
      top-level snarl of the graph's own chains (gbz2db --chains), its
      boundaries read from the reference steps' records. */
  source: "band" | "chains";
  refLen: number;
  versions: Array<{ nodes: Array<{ id: string; reverse: boolean }>; bases: number; count: number; who?: number[] }>;
  straight: number;
  straightWho?: number[];
  partial: number;
  /** The sealed sites inside the alleles (PLAN-site-marks.md, step 2). */
  inner?: InnerSite[];
}

/** A version longer than this has no sequences sent for its nodes: the
    card gives its size and count, the label no letters. */
export const VERSION_BASES_CAP = 2_000;

/**
 * An allele as the nodes a walk takes through it: the reference node it
 * leaves from, the nodes off the reference walk, and the reference node it
 * rejoins at - so a deletion is just the two reference nodes it jumps
 * between. The same either way round, since a walk can run against the
 * reference.
 */
const COMPLEMENT: Record<string, string> = { A: "T", C: "G", G: "C", T: "A", N: "N", a: "t", c: "g", g: "c", t: "a", n: "n" };
function reverseComplementOf(s: string): string {
  let out = "";
  for (let i = s.length - 1; i >= 0; i--) out += COMPLEMENT[s[i]] ?? s[i];
  return out;
}

/**
 * For each walk that repeats an earlier one, step for step, that earlier walk
 * (the first with those steps). What the tally reads of a walk - the
 * pointer's pass over it, the nodes and alleles it takes, the sites it reads
 * and how - is of its steps alone, so walks with the same steps are read
 * once (countCarriers). In a dense band most walks are a repeat: of the
 * 5,196 walks of 464 haplotypes in the band of chr6:32,360,000-32,380,000,
 * 548 are different. Found by a hash of the steps and then compared step by
 * step, so two walks are the same only when every step is.
 */
function repeatedWalks(paths: JsonPath[]): Map<JsonPath, JsonPath> {
  const firstOf = new Map<JsonPath, JsonPath>();
  const byHash = new Map<number, JsonPath[]>();
  const same = (a: JsonPath["path"], b: JsonPath["path"]) => {
    if (a.length !== b.length) return false;
    for (let i = 0; i < a.length; i++) {
      if (a[i].id !== b[i].id || !a[i].is_reverse !== !b[i].is_reverse) return false;
    }
    return true;
  };
  for (const path of paths) {
    /* Of each step: its id's length and last three characters (where neighbouring nodes'
       ids differ), and its strand. Cheaper than the id read as a number, and the comparison
       below is what decides. */
    let hash = path.path.length | 0;
    for (const step of path.path) {
      const id = step.id;
      const n = id.length;
      hash = Math.imul(hash ^ ((id.charCodeAt(n - 1) | (id.charCodeAt(n - 2) << 7) | (id.charCodeAt(n - 3) << 14) | (n << 21)) * 2 + (step.is_reverse ? 1 : 0)), 16777619);
    }
    const list = byHash.get(hash);
    if (!list) {
      byHash.set(hash, [path]);
      continue;
    }
    const first = list.find((other) => same(other.path, path.path));
    /* The same walk listed twice (the worker never does) is not its own repeat: it is read
       again, as every walk was before. */
    if (first === path) continue;
    if (first) firstOf.set(path, first);
    else list.push(path);
  }
  return firstOf;
}

export function alleleKey(ids: string[]): string {
  const forward = ids.join(">");
  const backward = [...ids].reverse().join(">");
  return forward < backward ? forward : backward;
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
  const haplotype = query.haplotype ?? 0;
  const length = query.end - query.start;
  if (length <= 0) throw new Error("Interval length must be greater than 0");

  /* ── find nearest indexed position to query start of the reference genome Start ─────────────── */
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

  /* ── starting at ref query start node position, walk till query end 
  add all nodes that we pass and the paths passes through those nodes  ── */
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
  /* for alt paths, if we didn't find an anchor,
   because we indexed alt path every 100 nodes so chance a ref query interval might not cover an anchor,
   for the alt paths without anchors, we walk their 
  path until we find one to identify it and calculate its actual bp interval location*/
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
      if (!named.has(handle)) named.set(handle, source.getPath(handle));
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
      /* A haplotype with a walk through any node of the window's walk is
         here already, and the linear view draws that walk as a row
         (PLAN-rows.md); the rest are looked for. Until 2026-11-03 only a
         walk through both ends of the window's walk counted, which sent
         the search out for haplotypes whose walks were all here in
         pieces, and brought back fragments of them from kilobases away. */
      const onWalk = new Set(walk.path.map(nodeId));
      const crossing = new Set<string>();
      for (const info of extracted.paths) {
        if (info === walk || info.pathHandle === null) continue;
        if (!info.path.some((handle) => onWalk.has(nodeId(handle)))) continue;
        const own = nameOf(info.pathHandle);
        if (own) crossing.add(`${own.sample}#${own.haplotype}`);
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

  const json = writeJson(source, records, extracted, path, refStart);
  const kept = query.haplotypes ? keepHaplotypes(json, query.haplotypes) : json;
  const around = query.haplotypes ? aroundKept(json, kept) : undefined;
  /* Where the reference reads each kept node off the window's walk (the
     pointer places every step by it, pointer.ts): a node the extraction
     named, by the reference's own walks through it; any other - walked on,
     found by the search, the floor's - by its record (walkOn.ts
     referenceRead). Both exact, so the same in every band and after any
     pans (2026-12-04; until then the walk-on's cover of enumerated
     stretches placed the others, and what it held depended on the band and
     on what earlier fetches had read). */
  const referenceAt = referenceElsewhere(json, kept);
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
  const tally = () => countCarriers(json, kept, around ? Object.keys(around.lengths) : [], cache, Number(source.tags?.().chains ?? 0) > 0, referenceAt);
  if (query.tally === "later") {
    /* The rows do not wait for the tally (PLAN-rows-first.md): it is kept
       to be run when asked for, on exactly what it would have run on. */
    return {
      ...kept,
      tally: keepTally(source, tally),
      referenceAt,
      ...(located ? { located } : {}),
      ...(around ? { around } : {}),
      ...(beyond ? { beyond } : {}),
    };
  }
  return {
    ...kept,
    carriers: tally(),
    referenceAt,
    ...(located ? { located } : {}),
    ...(around ? { around } : {}),
    ...(beyond ? { beyond } : {}),
  };
}

/**
 * The reference past the walk's ends, for the sites the band's edge cuts
 * (2026-12-04, claude-memory TACKLED.md). A kept walk that leaves the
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
 * The fetch's floor (2026-12-04, claude-memory TACKLED.md): the shown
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

/* The tallies asked for later, by source: each a band's walks of every
   haplotype held until its tally is asked for, so only the last
   KEPT_TALLIES are held. */
const KEPT_TALLIES = 2;
const tallies = new WeakMap<GbzSource, Map<number, () => Carriers>>();
let nextTally = 1;
function keepTally(source: GbzSource, run: () => Carriers): number {
  let held = tallies.get(source);
  if (!held) tallies.set(source, (held = new Map()));
  const id = nextTally++;
  held.set(id, run);
  while (held.size > KEPT_TALLIES) held.delete(held.keys().next().value!);
  return id;
}

/**
 * The tally of a band queried with `tally: "later"`, by the number its
 * reply carried: `countCarriers` run now on what that query left. Once
 * only: null for a number never given, already asked for, or let go since
 * (only the last few bands' are held).
 */
export function tallyOf(source: GbzSource, id: number): Carriers | null {
  const held = tallies.get(source);
  const run = held?.get(id);
  if (!held || !run) return null;
  held.delete(id);
  return run();
}

/**
 * Where on the reference each node of `kept` sits, for the nodes the
 * reference's own path reads only outside the queried walk.
 *
 * The context reaches those through other haplotypes' links: a deletion
 * jumps from the window straight to where it rejoins, kilobases on, and
 * that is one step. The reference's walk through them comes back with
 * everything else, so where they are is known - CHM13's chr6 at 32,370,696
 * from a window at 32,365,651 - and taken from `all`, before
 * keepHaplotypes drops the reference's walks other than the queried one.
 */
function referenceElsewhere(
  all: SubgraphJson,
  kept: SubgraphJson,
): Record<string, number> {
  const queried = all.paths.find((path) => path.is_reference);
  if (!queried) return {};
  const onQueried = new Set(queried.path.map((step) => step.id));
  const out: Record<string, number> = {};
  for (const walk of all.paths) {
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
      const length = all.nodes[step.id]?.length ?? 0;
      const at = walk.interval.start + prefix;
      prefix += length;
      if (onQueried.has(step.id) || !(step.id in kept.nodes)) continue;
      if (!(step.id in out)) out[step.id] = at;
    }
  }
  return out;
}

/**
 * How many haplotypes - over every walk in `all` - take each node and each
 * allele of `kept`: the nodes it holds, and the alleles its walks take.
 * An allele is a walk leaving the reference walk and coming back to it, or
 * jumping between two reference nodes the reference does not walk between
 * (see alleleKey).
 */
function countCarriers(
  all: SubgraphJson,
  kept: SubgraphJson,
  alsoNodes: Iterable<string> = [],
  cache?: RecordCache,
  chains = false,
  placedAt: Record<string, number> = {},
): Carriers {
  const reference = all.paths.find((path) => path.is_reference);
  const refIndex = new Map<string, number>();
  reference?.path.forEach((step, index) => {
    if (!refIndex.has(step.id)) refIndex.set(step.id, index);
  });

  /* Each allele a walk takes, handed to `take` as the ids it runs through
     - only those leaving from a node `from` admits, so a walk costs a
     lookup a step and builds no key for an allele nobody asked about. */
  const eachAllele = (
    path: JsonPath,
    from: (id: string) => boolean,
    take: (walk: string[]) => void,
  ) => {
    const steps = path.path;
    for (let i = 0; i + 1 < steps.length; i++) {
      const here = refIndex.get(steps[i].id);
      if (here === undefined) continue;
      const next = refIndex.get(steps[i + 1].id);
      if (next !== undefined) {
        /* Two reference nodes the reference does not walk between. */
        if (Math.abs(next - here) !== 1 && from(steps[i].id)) {
          take([steps[i].id, steps[i + 1].id]);
        }
        continue;
      }
      /* Off the reference walk, to where it comes back. */
      let back = i + 1;
      while (back < steps.length && !refIndex.has(steps[back].id)) back += 1;
      if (back < steps.length && from(steps[i].id)) {
        take(steps.slice(i, back + 1).map((step) => step.id));
      }
      i = back - 1;
    }
  };

  /* What is counted: the kept nodes, and the alleles the kept walks take -
     with the nodes those start or end at, the only places a walk can
     leave from to take one. */
  type Tally = { count: number; last: number; who?: number[] };
  const nodeTallies = new Map<string, Tally>();
  for (const id in kept.nodes) nodeTallies.set(id, { count: 0, last: -1 });
  for (const id of alsoNodes) nodeTallies.set(id, { count: 0, last: -1 });
  const alleleTallies = new Map<string, Tally>();
  const ends = new Set<string>();
  for (const path of kept.paths) {
    eachAllele(
      path,
      () => true,
      (walk) => {
        alleleTallies.set(alleleKey(walk), { count: 0, last: -1 });
        ends.add(walk[0]);
        ends.add(walk[walk.length - 1]);
      },
    );
  }

  /* Rule D: the sites the kept walks read with a bubble, by the pointer's
     own pass over each walk (pointer.ts), so the versions tallied are the
     bubbles the rows are drawn from. A bubble whose bases equal the
     reference's between the anchors (the same bases through other nodes)
     is no site. */
  /* The pointer as the rows have it (pointer.ts): the band's walk with its
     coordinates, and where the reference reads a node off it - by its own
     walks through the subgraph, or as the reply places a kept node - so a
     walk is cut into the same passes as its rows. */
  const refSteps = (reference?.path ?? []).map((step) => ({ id: step.id, reverse: !!step.is_reverse }));
  const refStartAt = Number(/\[(\d+)-\d+\]$/.exec(reference?.name ?? "")?.[1] ?? 0);
  const refPos = [refStartAt];
  for (const step of refSteps) refPos.push(refPos[refPos.length - 1] + (all.nodes[step.id] ?? "").length);
  const elsewhere = { ...referenceElsewhere(all, all), ...placedAt };
  const axis = axisOf(refSteps, refPos, (id) => elsewhere[id]);
  const refSample = reference ? haplotypeKey(reference).split("#")[0] : null;
  const toStep = (step: JsonPath["path"][number]) => ({ node: step.id, reverse: !!step.is_reverse });
  const stepsOf = (path: JsonPath) => path.path.map(toStep);
  /* A walk's own steps from one index up to another, made when asked for (stepsBetweenOf). */
  const ownSteps = (path: JsonPath) => (from: number, to: number) => path.path.slice(from, to).map(toStep);
  const basesOf = (step: { node: string; reverse: boolean }) => {
    const forward = all.nodes[step.node] ?? "";
    return step.reverse ? reverseComplementOf(forward) : forward;
  };
  const refBases = (k0: number, k1: number) => {
    let out = "";
    for (let k = k0 + 1; k < k1; k++) out += basesOf({ node: axis.steps[k].id, reverse: axis.steps[k].reverse });
    return out;
  };
  const siteKey = (k0: number, k1: number) => `${k0}>${k1}`;
  type VersionTally = Tally & { nodes: Array<{ id: string; reverse: boolean }>; bases: number };
  const junctions = new Map<string, { k0: number; k1: number; versions: Map<string, VersionTally>; straight: Tally; others: Tally; refLen: number; sealed: boolean }>();
  for (const path of kept.paths) {
    if (path.is_reference) continue;
    for (const read of siteReads(axis, stepsOf(path)).bubbles) {
      const key = siteKey(read.k0, read.k1);
      if (junctions.has(key)) continue;
      const refSeq = refBases(read.k0, read.k1);
      if (read.version.map(basesOf).join("") === refSeq) continue;
      junctions.set(key, { k0: read.k0, k1: read.k1, versions: new Map(), straight: { count: 0, last: -1 }, others: { count: 0, last: -1 }, refLen: refSeq.length, sealed: false });
    }
  }
  const sites = [...junctions.values()];

  /* The seal of each pair, and of each cluster of overlapping pairs, in the
     graph: the band's edges first, then every interior node's record (the
     band drops edges to nodes outside it, so a stretch cut by the band
     would otherwise pass). A cluster of two or more pairs that seals is a
     merged site; its pairs stay for the card. */
  const pos: number[] = [0];
  for (const step of axis.steps) pos.push(pos[pos.length - 1] + (all.nodes[step.id] ?? "").length);
  const adjacency = adjacencyOf(all.edges);
  /* Where a seal's search can answer "not sealed" at once: without them a
     stretch that does not seal is followed out over the rest of the band
     before it fails (sites.ts sealStops; the same answers either way). */
  const stops = sealStops(axis.steps, adjacency);
  const successorsOf = cache
    ? (id: string, reverse: boolean): string[] | null => {
        const record = cache.get(encodeNode(Number(id), reverse));
        return record ? record.successors().map((h) => String(nodeId(h))) : null;
      }
    : null;
  const sealedStretch = (k0: number, k1: number): boolean => {
    const entrance = axis.steps[k0];
    const exit = axis.steps[k1];
    const interior = sealedInterior(adjacency, handleOf(entrance.id, entrance.reverse), handleOf(exit.id, exit.reverse), stops.site(k0, k1));
    if (!interior) return false;
    return successorsOf ? !leaksInGraph(interior, entrance, exit, successorsOf) : true;
  };
  for (const site of sites) site.sealed = sealedStretch(site.k0, site.k1);
  /* Every walk's reads, once: the clusters take every haplotype's pairs,
     since the site's boundaries are where all of them converge, not only
     the shown ones; the tally below reads them again. */
  const readsOf = new Map<JsonPath, ReturnType<typeof siteReads<{ node: string; reverse: boolean }>>>();
  /* A walk's bubbles by the pair of anchors they lie between, in the walk's order, made once
     per walk: the tallies below ask each walk for its bubbles at a site, and looked through
     all of them for every site. */
  type WalkReads = ReturnType<typeof siteReads<{ node: string; reverse: boolean }>>;
  const bubblesBySite = new Map<WalkReads, Map<string, WalkReads["bubbles"]>>();
  const bubblesOf = (reads: WalkReads) => {
    let bySite = bubblesBySite.get(reads);
    if (!bySite) {
      bySite = new Map();
      for (const b of reads.bubbles) {
        const key = siteKey(b.k0, b.k1);
        const list = bySite.get(key);
        if (list) list.push(b);
        else bySite.set(key, [b]);
      }
      bubblesBySite.set(reads, bySite);
    }
    return bySite;
  };
  const allPairs: Array<{ k0: number; k1: number }> = [];
  /* A walk that repeats an earlier one takes that walk's reads (repeatedWalks): the pointer's
     pass is of the steps alone. Its pairs are not listed again: they are the earlier walk's,
     and what is made of the list - the different pairs in the order they first come
     (distinctPairs), and their clusters (sites.ts clustersOf) - is the same without them. */
  const walksRead = all.paths.filter((path) => !path.is_reference);
  const firstOf = repeatedWalks(walksRead);
  const repeated = new Set(firstOf.values());
  for (const path of walksRead) {
    const first = firstOf.get(path);
    const reads = first ? readsOf.get(first)! : siteReads(axis, stepsOf(path));
    readsOf.set(path, reads);
    if (!first) for (const b of reads.bubbles) allPairs.push({ k0: b.k0, k1: b.k1 });
  }
  const keptKeys = new Set(sites.map((site) => `${site.k0}>${site.k1}`));
  type MergedTally = { k0: number; k1: number; pairs: string[]; source: MergedSite["source"]; refLen: number; versions: Map<string, VersionTally>; straight: Tally; partial: Tally };
  const mergedSites: MergedTally[] = [];
  /* The graph's own top-level snarls, where the database stores chains
     (gbz2db --chains; the Tags say how many): a reference step whose
     record links to a next boundary that is a later reference step bounds
     a snarl, as gbz-base's covered_snarls reads them; a chain running
     against the reference's direction links each boundary to the one
     before, on the other strand, so both strands are asked. A snarl that
     holds a pair some shown walk reads is a merged site, every pair of
     the band inside it its pairs, sealed by the trusted source; a cluster
     the band finds inside one is not tallied apart. Where a cluster lies
     in no snarl it stays as the band finds it. Untested: the HPRC
     database has no chains (Tags: chains 0). */
  const chainSites: Array<{ k0: number; k1: number }> = [];
  if (chains && cache) {
    const stepAt = new Map<string, number>();
    axis.steps.forEach((s, k) => {
      const key = handleOf(s.id, s.reverse);
      if (!stepAt.has(key)) stepAt.set(key, k);
    });
    axis.steps.forEach((s, k) => {
      const forward = cache.get(encodeNode(Number(s.id), s.reverse))?.chainNext ?? null;
      if (forward !== null) {
        const k1 = stepAt.get(handleOf(String(nodeId(forward)), isReverse(forward)));
        if (k1 !== undefined && k1 > k) chainSites.push({ k0: k, k1 });
      }
      const backward = cache.get(encodeNode(Number(s.id), !s.reverse))?.chainNext ?? null;
      if (backward !== null) {
        const k0 = stepAt.get(handleOf(String(nodeId(backward)), !isReverse(backward)));
        if (k0 !== undefined && k0 < k) chainSites.push({ k0, k1: k });
      }
    });
  }
  const inChain = (k0: number, k1: number) => chainSites.some((c) => c.k0 <= k0 && k1 <= c.k1);
  const distinctPairs = [...new Map(allPairs.map((q) => [`${q.k0}>${q.k1}`, q])).values()];
  const candidates: Array<{ k0: number; k1: number; pairs: Array<{ k0: number; k1: number }>; source: MergedSite["source"] }> = [];
  for (const c of chainSites) {
    const inside = distinctPairs.filter((q) => c.k0 <= q.k0 && q.k1 <= c.k1);
    if (!inside.some((q) => keptKeys.has(`${q.k0}>${q.k1}`))) continue;
    if (inside.length === 1 && inside[0].k0 === c.k0 && inside[0].k1 === c.k1) continue;
    candidates.push({ k0: c.k0, k1: c.k1, pairs: inside, source: "chains" });
  }
  for (const cluster of clustersOf(allPairs, pos)) {
    if (cluster.pairs.length < 2 || !cluster.pairs.some((q) => keptKeys.has(`${q.k0}>${q.k1}`))) continue;
    if (inChain(cluster.k0, cluster.k1)) continue;
    if (!sealedStretch(cluster.k0, cluster.k1)) continue;
    candidates.push({ k0: cluster.k0, k1: cluster.k1, pairs: cluster.pairs, source: "band" });
  }
  for (const cluster of candidates) {
    mergedSites.push({
      k0: cluster.k0,
      k1: cluster.k1,
      source: cluster.source,
      /* Every pair in the cluster, the shown walks' and the others': the
         card says how many the site was made from. */
      pairs: cluster.pairs.map((q) => `${axis.steps[q.k0].id}>${axis.steps[q.k1].id}`),
      refLen: pos[cluster.k1] - pos[cluster.k0 + 1],
      versions: new Map(),
      straight: { count: 0, last: -1 },
      partial: { count: 0, last: -1 },
    });
    /* Every pair of the site is tallied, the shown walks' and the others':
       the sealed ones inside are the site's sites inside, listed on the
       card as vg deconstruct lists nested snarls. */
    for (const q of cluster.pairs) {
      const key = siteKey(q.k0, q.k1);
      if (junctions.has(key)) continue;
      const entry = { k0: q.k0, k1: q.k1, versions: new Map<string, VersionTally>(), straight: { count: 0, last: -1 }, others: { count: 0, last: -1 }, refLen: refBases(q.k0, q.k1).length, sealed: sealedStretch(q.k0, q.k1) };
      junctions.set(key, entry);
      sites.push(entry);
    }
  }
  const refKeyBetween = (k0: number, k1: number) => axis.steps.slice(k0 + 1, k1).map((step) => `${step.id}${step.reverse ? "-" : "+"}`).join(" ");

  /* A haplotype's walks read together, so it counts once for anything it
     reaches more than once: whatever it last counted is marked with it. */
  const byHaplotype = new Map<string, JsonPath[]>();
  for (const path of all.paths) {
    const key = haplotypeKey(path);
    const walks = byHaplotype.get(key);
    if (walks) walks.push(path);
    else byHaplotype.set(key, [path]);
  }
  let haplotype = 0;
  const tally = (entry: Tally | undefined) => {
    if (!entry || entry.last === haplotype) return;
    entry.last = haplotype;
    entry.count += 1;
    entry.who?.push(haplotype);
  };
  /* Who reads each allele, where the band has few enough sites: every
     version's tally and every site's straight one keeps its haplotypes'
     indexes. */
  const listWho = sites.length + mergedSites.length <= WHO_SITES_MAX;
  if (listWho) {
    for (const site of sites) site.straight.who = [];
    for (const site of mergedSites) site.straight.who = [];
  }
  const fresh = (): Tally => (listWho ? { count: 0, last: -1, who: [] } : { count: 0, last: -1 });
  let versionTotal = 0;
  /* Each site's key, once: the walks are asked for their bubbles by it. */
  const keyOfSite = new Map<object, string>();
  for (const site of sites) keyOfSite.set(site, siteKey(site.k0, site.k1));
  /* What one walk adds to the tallies, in the order it adds it: an entry counted (`count`), or
     a version of a site - made by its first reader - counted (`read`). Told to whoever asks,
     so a walk other walks repeat is read once, what it adds written down, and that played back
     for each of them: the same counts and the same versions made in the same order. */
  type Step = { node: string; reverse: boolean };
  type Versions = Map<string, VersionTally>;
  const stepsKey = (steps: Step[]) => steps.map((step) => `${step.node}${step.reverse ? "-" : "+"}`).join(" ");
  const nodesAndAlleles = (path: JsonPath, count: (entry: Tally | undefined) => void) => {
    for (const step of path.path) count(nodeTallies.get(step.id));
    eachAllele(
      path,
      (id) => ends.has(id),
      (walk) => count(alleleTallies.get(alleleKey(walk))),
    );
  };
  /* The reference's own steps between a merged site's ends, spelled once a site. */
  const refKeyOf = new Map<object, string>();
  const sitesRead = (path: JsonPath, count: (entry: Tally | undefined) => void, read: (versions: Versions, key: string, steps: Step[]) => void) => {
    const reads = readsOf.get(path) ?? siteReads(axis, stepsOf(path));
    /* The reference steps the walk reaches, from its lowest anchor or
       bubble to its highest. A site wholly at or beyond either end is one
       the walk does not reach - no bubble of it can be the site's or
       overlap it, and it anchors no step past its own ends - so readsSite
       would answer "none", and it is passed over unasked: a walk covers a
       part of the band, and every site was asked of every walk. */
    let lowest = Infinity;
    let highest = -Infinity;
    for (const k of reads.anchors) {
      if (k < lowest) lowest = k;
      if (k > highest) highest = k;
    }
    for (const b of reads.bubbles) {
      if (b.k0 < lowest) lowest = b.k0;
      if (b.k1 > highest) highest = b.k1;
    }
    const mineBySite = bubblesOf(reads);
    for (const site of sites) {
      if (site.k1 <= lowest || site.k0 >= highest) continue;
      /* Its own bubbles at the site, if it has any: then it reads the site its own way
         (readsSite's "own"), and each is tallied. */
      const mine = mineBySite.get(keyOfSite.get(site)!);
      const how = mine ? "own" : readsSite(reads, site.k0, site.k1);
      if (how === "straight") count(site.straight);
      else if (how === "others") count(site.others);
      if (!mine) continue;
      for (const bubble of mine) read(site.versions, stepsKey(bubble.version), bubble.version);
    }
    /* The merged sites: the walk's steps between the outer anchors. */
    const own = ownSteps(path);
    for (const site of mergedSites) {
      const between = stepsBetweenOf(reads, own, site.k0, site.k1);
      if (!between) {
        /* One of its bubbles lies over part of the site (pointer.ts overBubble). */
        if (overBubble(reads.bubbles, site.k0, site.k1)) count(site.partial);
        continue;
      }
      const versionKey = stepsKey(between);
      let refKey = refKeyOf.get(site);
      if (refKey === undefined) refKeyOf.set(site, (refKey = refKeyBetween(site.k0, site.k1)));
      if (versionKey === refKey) {
        count(site.straight);
        continue;
      }
      read(site.versions, versionKey, between);
    }
  };
  /* A version counted: made when its first reader comes. */
  const countVersion = (versions: Versions, key: string, steps: Step[]) => {
    let version = versions.get(key);
    if (!version) {
      const nodes = steps.map((step) => ({ id: step.node, reverse: step.reverse }));
      version = { ...fresh(), nodes, bases: nodes.reduce((n, node) => n + (all.nodes[node.id] ?? "").length, 0) };
      versions.set(key, version);
    }
    tally(version);
  };
  /* What a repeated walk adds, written down once: its nodes and alleles, and its sites. */
  class VersionRead {
    constructor(
      readonly versions: Versions,
      readonly key: string,
      readonly steps: Step[],
    ) {}
  }
  type Added = Array<Tally | VersionRead>;
  const addedNodes = new Map<JsonPath, Added>();
  const addedSites = new Map<JsonPath, Added>();
  const play = (added: Added) => {
    for (const one of added) {
      if (one instanceof VersionRead) countVersion(one.versions, one.key, one.steps);
      else tally(one);
    }
  };
  for (const [key, walks] of byHaplotype) {
    const ofReferenceSample = refSample !== null && key.split("#")[0] === refSample;
    if (!ofReferenceSample) versionTotal += 1;
    for (const path of walks) {
      /* The walk whose steps this one has: itself, unless it repeats an earlier one. */
      const first = firstOf.get(path) ?? path;
      const once = !repeated.has(first);
      if (once) nodesAndAlleles(path, tally);
      else {
        let added = addedNodes.get(first);
        if (!added) {
          const list: Added = [];
          nodesAndAlleles(first, (entry) => {
            if (entry) list.push(entry);
          });
          addedNodes.set(first, (added = list));
        }
        play(added);
      }
      if (!junctions.size || ofReferenceSample) continue;
      if (once) sitesRead(path, tally, countVersion);
      else {
        let added = addedSites.get(first);
        if (!added) {
          const list: Added = [];
          sitesRead(
            first,
            (entry) => {
              if (entry) list.push(entry);
            },
            (versions, versionKey, steps) => list.push(new VersionRead(versions, versionKey, steps)),
          );
          addedSites.set(first, (added = list));
        }
        play(added);
      }
    }
    haplotype += 1;
  }

  /* Sealed sites inside the alleles (PLAN-site-marks.md, step 2). From each site's versions: a
     node x that two or more versions read once each and leave differently, and the first node y
     along the first of them that every version through x reads once after x; kept when one of x
     and y is not a node of the band's reference walk (two of its nodes are step 1's pairs), the
     graph seals x..y as it seals the pairs, and the versions through x read x..y two or more ways.
     Their readings are counted once per haplotype in a second pass. */
  type Hand = { id: string; reverse: boolean };
  type InnerTally = { from: Hand; to: Hand; readings: Map<string, Tally & { nodes: Hand[]; bases: number }> };
  const onReferenceWalk = new Set(axis.steps.map((step) => step.id));
  const handOf = (n: Hand) => `${n.id}${n.reverse ? "-" : "+"}`;
  /** Each node's place in a list that reads it once. */
  const onceIn = (nodes: Hand[]) => {
    const at = new Map<string, number>();
    const twice = new Set<string>();
    nodes.forEach((n, i) => {
      const h = handOf(n);
      if (at.has(h)) twice.add(h);
      else at.set(h, i);
    });
    for (const h of twice) at.delete(h);
    return at;
  };
  const sealedBetween = (from: Hand, to: Hand): boolean => {
    const exit = handleOf(to.id, to.reverse);
    const interior = sealedInterior(adjacency, handleOf(from.id, from.reverse), exit, stops.inner(exit));
    if (!interior) return false;
    return successorsOf ? !leaksInGraph(interior, from, to, successorsOf) : true;
  };
  /* Whether the search from x, not passing y, stays inside a sealed outer site's interior. Out of
     it, the search has passed the outer site's exit without passing y, and nothing beyond the
     exit leads back in, so x..y cannot seal: the same answer as the whole seal, without its walk
     through the rest of the band (a repeat's thousands of nodes). */
  const staysWithin = (from: Hand, to: Hand, bound: Set<string>): boolean => {
    const start = handleOf(from.id, from.reverse);
    const stop = handleOf(to.id, to.reverse);
    const seen = new Set<string>([start]);
    const stack = [start];
    while (stack.length) {
      const v = stack.pop()!;
      if (v === stop) continue;
      for (const w of adjacency.out.get(v) ?? []) {
        if (seen.has(w)) continue;
        if (w !== stop && !bound.has(nodeOfHandle(w))) return false;
        seen.add(w);
        stack.push(w);
      }
    }
    return true;
  };
  /* Each x..y sealed once: a pair inside a merged site and the merged site share alleles. */
  const sealedOnce = new Map<string, boolean>();
  const sealedWithin = (from: Hand, to: Hand, bound: Set<string> | null): boolean => {
    const key = `${handOf(from)}>${handOf(to)}`;
    let sealed = sealedOnce.get(key);
    if (sealed === undefined) sealedOnce.set(key, (sealed = (!bound || staysWithin(from, to, bound)) && sealedBetween(from, to)));
    return sealed;
  };
  const innerOf = (versionsHere: Map<string, VersionTally>, bound: Set<string> | null): InnerTally[] => {
    const list = [...versionsHere.values()].filter((v) => v.nodes.length);
    if (list.length < 2) return [];
    const at = list.map((v) => onceIn(v.nodes));
    const nexts = new Map<string, Set<string>>();
    /* The versions that read each node once, in the list's order. */
    const readers = new Map<string, number[]>();
    list.forEach((v, a) => {
      for (const [h, i] of at[a]) {
        let set = nexts.get(h);
        if (!set) {
          nexts.set(h, (set = new Set()));
          readers.set(h, []);
        }
        readers.get(h)!.push(a);
        set.add(i + 1 < v.nodes.length ? handOf(v.nodes[i + 1]) : "end");
      }
    });
    const found = new Map<string, InnerTally>();
    for (const [x, set] of nexts) {
      if (set.size < 2) continue;
      const through = readers.get(x)!;
      if (through.length < 2) continue;
      const first = list[through[0]];
      /* Where each of them reads x. */
      const xAt = through.map((a) => at[a].get(x)!);
      const xi = xAt[0];
      let yi = -1;
      for (let i = xi + 1; i < first.nodes.length && yi < 0; i++) {
        const h = handOf(first.nodes[i]);
        if (!at[through[0]].has(h)) continue;
        if (
          through.every((a, t) => {
            const hAt = at[a].get(h);
            return hAt !== undefined && hAt > xAt[t];
          })
        )
          yi = i;
      }
      if (yi < 0) continue;
      const from = first.nodes[xi];
      const to = first.nodes[yi];
      const y = handOf(to);
      if (onReferenceWalk.has(from.id) && onReferenceWalk.has(to.id)) continue;
      /* Two or more ways from x to y among them: spelled out one version at a time, only
         until one differs from the first. */
      let firstWay: string | null = null;
      let differ = false;
      for (let t = 0; t < through.length && !differ; t++) {
        const a = through[t];
        const way = list[a].nodes.slice(xAt[t] + 1, at[a].get(y)!).map(handOf).join(" ");
        if (firstWay === null) firstWay = way;
        else if (way !== firstWay) differ = true;
      }
      if (!differ) continue;
      if (!sealedWithin(from, to, bound)) continue;
      found.set(`${x}>${y}`, { from, to, readings: new Map() });
    }
    return [...found.values()];
  };
  const innerOfSite = new Map<object, InnerTally[]>();
  /* A sealed site's interior in the band, worked out once. */
  const interiors = new Map<object, Set<string> | null>();
  const interiorOf = (site: { k0: number; k1: number }) => {
    if (!interiors.has(site)) {
      const entrance = axis.steps[site.k0];
      const exit = axis.steps[site.k1];
      interiors.set(site, sealedInterior(adjacency, handleOf(entrance.id, entrance.reverse), handleOf(exit.id, exit.reverse), stops.site(site.k0, site.k1)));
    }
    return interiors.get(site)!;
  };
  for (const site of [...sites, ...mergedSites]) {
    if (site.versions.size < 2) continue;
    /* A sealed site (a merged site always is) bounds the search for its inner sites; one that
       does not seal on its own takes the bound of a merged site around it, which holds its
       alleles' nodes as well. */
    const sealedSite = (site as { sealed?: boolean }).sealed !== false;
    let bound = sealedSite ? interiorOf(site) : null;
    if (!bound) {
      const around = mergedSites.find((m) => m !== site && m.k0 <= site.k0 && site.k1 <= m.k1);
      if (around) bound = interiorOf(around);
    }
    const inner = innerOf(site.versions, bound);
    if (inner.length) innerOfSite.set(site, inner);
  }
  if (innerOfSite.size) {
    /* The sites that have sites inside, in the lists' order: every site was looked up for
       every walk, and few have any. */
    const sitesInside = sites.filter((site) => innerOfSite.has(site));
    const mergedInside = mergedSites.filter((site) => innerOfSite.has(site));
    let reader = 0;
    const tallyReader = (entry: Tally) => {
      if (entry.last === reader) return;
      entry.last = reader;
      entry.count += 1;
    };
    const readInner = (inner: InnerTally[], steps: Array<{ node: string; reverse: boolean }>) => {
      const nodes = steps.map((s) => ({ id: s.node, reverse: s.reverse }));
      const at = onceIn(nodes);
      for (const site of inner) {
        const i = at.get(handOf(site.from));
        const j = at.get(handOf(site.to));
        if (i === undefined || j === undefined || j <= i) continue;
        const mid = nodes.slice(i + 1, j);
        const key = mid.map(handOf).join(" ");
        let reading = site.readings.get(key);
        if (!reading) site.readings.set(key, (reading = { count: 0, last: -1, nodes: mid, bases: mid.reduce((n, node) => n + (all.nodes[node.id] ?? "").length, 0) }));
        tallyReader(reading);
      }
    };
    for (const [key, walks] of byHaplotype) {
      const ofReferenceSample = refSample !== null && key.split("#")[0] === refSample;
      if (!ofReferenceSample) {
        for (const path of walks) {
          const reads = readsOf.get(path) ?? siteReads(axis, stepsOf(path));
          const own = ownSteps(path);
          const mineBySite = bubblesOf(reads);
          for (const site of sitesInside) {
            const inner = innerOfSite.get(site)!;
            for (const read of mineBySite.get(keyOfSite.get(site)!) ?? []) readInner(inner, read.version);
          }
          for (const site of mergedInside) {
            const inner = innerOfSite.get(site)!;
            const between = stepsBetweenOf(reads, own, site.k0, site.k1);
            if (between) readInner(inner, between);
          }
        }
      }
      reader += 1;
    }
  }
  /** A site's inner sites as sent: those read two or more ways, readings commonest first. */
  const innerField = (site: object): { inner?: InnerSite[] } => {
    const inner = (innerOfSite.get(site) ?? [])
      .filter((s) => s.readings.size >= 2)
      .map((s) => ({
        from: s.from,
        to: s.to,
        readings: [...s.readings.values()].sort((a, b) => b.count - a.count || a.nodes.length - b.nodes.length).map(({ nodes, bases, count }) => ({ nodes, bases, count })),
      }));
    return inner.length ? { inner } : {};
  };

  /** A version as sent: its readers' indexes where they were kept. */
  const sent = ({ nodes, bases, count, who }: VersionTally) => ({ nodes, bases, count, ...(who ? { who } : {}) });
  const versions: Record<string, JunctionVersions> = {};
  const versionNodes: Record<string, string> = {};
  const merged: Record<string, MergedSite> = {};
  for (const site of mergedSites) {
    const key = `${axis.steps[site.k0].id}>${axis.steps[site.k1].id}`;
    const list = [...site.versions.values()].sort((a, b) => b.count - a.count || a.nodes.length - b.nodes.length);
    merged[key] = { pairs: site.pairs, source: site.source, refLen: site.refLen, versions: list.map(sent), straight: site.straight.count, ...(site.straight.who ? { straightWho: site.straight.who } : {}), partial: site.partial.count, ...innerField(site) };
    for (const version of list) {
      if (version.bases > VERSION_BASES_CAP) continue;
      for (const node of version.nodes) {
        if (!(node.id in kept.nodes) && node.id in all.nodes) versionNodes[node.id] = all.nodes[node.id];
      }
    }
  }
  for (const entry of sites) {
    const key = `${axis.steps[entry.k0].id}>${axis.steps[entry.k1].id}`;
    const list = [...entry.versions.values()].sort((a, b) => b.count - a.count || a.nodes.length - b.nodes.length);
    versions[key] = { versions: list.map(sent), straight: entry.straight.count, ...(entry.straight.who ? { straightWho: entry.straight.who } : {}), others: entry.others.count, refLen: entry.refLen, sealed: entry.sealed, ...innerField(entry) };
    for (const version of list) {
      if (version.bases > VERSION_BASES_CAP) continue;
      for (const node of version.nodes) {
        if (!(node.id in kept.nodes) && node.id in all.nodes) versionNodes[node.id] = all.nodes[node.id];
      }
    }
  }

  const counts = (tallies: Map<string, Tally>) => {
    const out: Record<string, number> = {};
    for (const [key, entry] of tallies) out[key] = entry.count;
    return out;
  };
  return {
    total: byHaplotype.size,
    nodes: counts(nodeTallies),
    alleles: counts(alleleTallies),
    ...(junctions.size ? { versions, versionTotal, versionNodes, ...(listWho ? { versionWho: [...byHaplotype.keys()] } : {}) } : {}),
    ...(mergedSites.length ? { merged } : {}),
  };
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
 * with no predecessor inside the subgraph starts one; following successors
 * from there recovers a haplotype's traversal of this window.
 *
 * The GBWT stores every path twice, as it reads and mirrored (last node
 * first, every node flipped), so every walk is here in both forms and one is
 * kept, the canonical one (codec.ts pathIsCanonical, by the first and last
 * handle), as gbz-base keeps it. A walk that starts and ends on forward
 * handles is always the kept form, and its mirror starts on the other strand
 * of the node it ends on. So the forward handles' starts are traced first,
 * and a reverse handle's starts are not traced at all when there are exactly
 * as many of them as such walks ending on its node: they are those walks'
 * mirrors, every one of which would be dropped. Where there are more, some
 * are walks that start on a reverse handle and end on a forward one, whose
 * two forms both start reversed, and all the handle's starts are traced
 * (PLAN-speed.md section 2; the walks and their order are unchanged).
 *
 * The records are numbered in the order of their handles and their walks
 * kept as lists of numbers (GbzRecord.visits), so a step of a trace reads
 * three array places: a wide band holds millions of steps.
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

  /* By record: the record, its node's length, and for the walk at each
     offset the edge it takes and the offset it lands at; by record and
     edge, the record the edge leads to, -1 where that is not in the
     subgraph or the walk ends (the endmarker); and whether a walk inside
     the subgraph leads to each offset. */
  const recordAt: GbzRecord[] = new Array(count);
  const lengthAt: number[] = new Array(count);
  const edgeAt: Int32Array[] = new Array(count);
  const landsAt: Int32Array[] = new Array(count);
  const targetAt: Int32Array[] = new Array(count);
  const hasPredecessor: Uint8Array[] = new Array(count);
  for (let i = 0; i < count; i++) {
    const record = records.get(handles[i])!;
    const { edge, offset } = record.visits();
    recordAt[i] = record;
    lengthAt[i] = record.sequenceLength;
    edgeAt[i] = edge;
    landsAt[i] = offset;
    targetAt[i] = Int32Array.from(record.edges, (one) => (one.node === ENDMARKER ? -1 : (indexOf.get(one.node) ?? -1)));
    hasPredecessor[i] = new Uint8Array(edge.length);
  }
  for (let i = 0; i < count; i++) {
    const edge = edgeAt[i];
    const lands = landsAt[i];
    const target = targetAt[i];
    for (let offset = 0; offset < edge.length; offset++) {
      const to = target[edge[offset]];
      if (to >= 0 && lands[offset] < hasPredecessor[to].length) hasPredecessor[to][lands[offset]] = 1;
    }
  }

  /* The walks kept, each with where it started, so they can be given back
     in the order of their starts whatever order they were traced in. */
  const kept: Array<{ handle: number; offset: number; info: PathInfo; isRef: boolean }> = [];
  let refOffset: number | null = null;
  let refFound = false;
  /* By handle, how many walks that start and end on forward handles end
     there: each one's mirror starts on the handle's other strand. */
  const forwardEnds = new Map<number, number>();

  const trace = (first: number, offset: number): void => {
    const handle = handles[first];
    let at = first;
    let visit = offset;
    let isRef = false;
    const walk: number[] = [];
    let len = 0;

    /* The walk is one GBWT sequence, so a single anchor anywhere on it names
       the whole walk. Only sampled occurrences carry one, so take the first
       we meet and remember where it sat: `prefix` is the bp of the walk
       before that node, `nodeLen` the length of the node itself. */
    let anchorSeqId: number | null = null;
    let anchorBp = 0;
    let anchorPrefix = 0;
    let anchorNodeLen = 0;
    let exit: Pos | null = null;

    for (;;) {
      const record = recordAt[at];
      const nodeLen = lengthAt[at];
      if (anchorSeqId === null) {
        const found = record.anchorAt(visit);
        if (found) {
          anchorSeqId = found.seqId;
          anchorBp = found.bpOffset;
          anchorPrefix = len;
          anchorNodeLen = nodeLen;
        }
      }
      if (handles[at] === refStart.pos.node && visit === refStart.pos.offset) {
        refOffset = walk.length;
        refFound = true;
        isRef = true;
      }
      walk.push(handles[at]);
      len += nodeLen;
      /* A position past the record's walks has nowhere to go on to. */
      if (visit >= edgeAt[at].length) break;
      const edge = edgeAt[at][visit];
      const to = targetAt[at][edge];
      const lands = landsAt[at][visit];
      if (to < 0) {
        /* Where the sequence goes after this node, if it goes on out of the
           subgraph rather than ending. */
        const node = record.edges[edge].node;
        if (node !== ENDMARKER) exit = { node, offset: lands };
        break;
      }
      at = to;
      visit = lands;
    }

    /* Project the anchor back to the start of the fragment. A walk through
       fewer nodes than the sampling interval can miss every anchor; it keeps
       `exit`, and nameWalksPastEdge follows its sequence on to one. */
    let pathHandle: number | null = null;
    let fragmentStart: number | null = null;
    if (anchorSeqId !== null) {
      pathHandle = Math.floor(anchorSeqId / 2);
      fragmentStart = fragmentStartFrom(
        anchorSeqId,
        anchorBp,
        anchorPrefix,
        anchorNodeLen,
        len,
      );
    }

    const last = walk[walk.length - 1];
    if (!isReverse(handle) && !isReverse(last)) {
      forwardEnds.set(last, (forwardEnds.get(last) ?? 0) + 1);
    }

    if (isRef || pathIsCanonical(walk)) {
      kept.push({
        handle,
        offset,
        isRef,
        info: {
          path: walk,
          len,
          pathHandle,
          fragmentStart,
          backward: anchorSeqId !== null && anchorSeqId % 2 === 1,
          start: { node: handle, offset },
          exit,
        },
      });
    }
  };
  /** Every start on a record traced: its positions with no predecessor. */
  const traceStarts = (at: number): void => {
    const led = hasPredecessor[at];
    for (let offset = 0; offset < led.length; offset++) {
      if (!led[offset]) trace(at, offset);
    }
  };

  for (let at = 0; at < count; at++) if (!isReverse(handles[at])) traceStarts(at);
  const skipped: number[] = [];
  for (let at = 0; at < count; at++) {
    if (!isReverse(handles[at])) continue;
    const led = hasPredecessor[at];
    let starts = 0;
    for (let offset = 0; offset < led.length; offset++) if (!led[offset]) starts += 1;
    if (!starts) continue;
    const mirrors = forwardEnds.get(encodeNode(nodeId(handles[at]), false)) ?? 0;
    if (starts === mirrors) skipped.push(at);
    else traceStarts(at);
  }
  /* A reference path stored against the canonical direction is the mirror
     of a walk kept above, and was skipped with the others: traced after all,
     as it was before the skipping. */
  if (!refFound) for (const at of skipped) traceStarts(at);

  kept.sort((a, b) => a.handle - b.handle || a.offset - b.offset);
  const paths: PathInfo[] = [];
  let refId: number | null = null;
  for (const walk of kept) {
    if (walk.isRef) refId = paths.length;
    paths.push(walk.info);
  }

  return { paths, refId, refOffset };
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
): SubgraphJson {
  const handles = [...records.keys()].sort((a, b) => a - b);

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
      const named = source.getPath(info.pathHandle);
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
    const steps = info.backward ? [...info.path].reverse() : info.path;
    const value: JsonPath = {
      name,
      path: steps.map((handle) => ({
        id: String(nodeId(handle)),
        is_reverse: isReverse(handle) !== info.backward,
      })),
      is_reference: id === refId,
      backward: info.backward,
      length: info.len,
    };
    if (info.pathHandle !== null) value.path_handle = String(info.pathHandle);
    const named =
      info.pathHandle !== null ? names.get(info.pathHandle) : undefined;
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
    paths.push(
      toJson(
        info,
        refId,
        `${refPath.sample}#${refPath.haplotype}#${refPath.contig}[${start}-${end}]`,
        refPath.fragment,
      ),
    );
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
    paths.push(toJson(info, id, name, fragment));
    anonymousHaplotype += 1;
  }

  return { nodes, edges, paths };
}

/**
 * The kept nodes' links to fetched nodes no shown walk uses, with those
 * nodes' lengths: a card lists every fetched neighbour of a node, the
 * alternatives other haplotypes take included, not only the shown
 * haplotypes' (which is all keepHaplotypes leaves in `edges`).
 */
function aroundKept(
  all: SubgraphJson,
  kept: SubgraphJson,
): { edges: Record<string, JsonLink[]>; lengths: Record<string, number> } {
  const edges: Record<string, JsonLink[]> = {};
  const lengths: Record<string, number> = {};
  for (const [from, links] of Object.entries(all.edges)) {
    for (const link of links) {
      const fromKept = from in kept.nodes;
      const toKept = link.to in kept.nodes;
      if (fromKept === toKept) continue;
      (edges[from] ??= []).push(link);
      const other = fromKept ? link.to : from;
      lengths[other] = all.nodes[other]?.length ?? 0;
    }
  }
  return { edges, lengths };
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
 * The subgraph with only the walks of `haplotypes` - `sample#haplotype`
 * keys - and the reference's walk, and only the nodes and edges those walks
 * use: a node only an unpicked haplotype reads is not part of what was
 * asked for.
 */
export function keepHaplotypes(
  json: SubgraphJson,
  haplotypes: Iterable<string>,
): SubgraphJson {
  const wanted = new Set(haplotypes);
  const paths = json.paths.filter(
    (path) => path.is_reference || wanted.has(haplotypeKey(path)),
  );
  const nodes: Record<string, string> = {};
  for (const path of paths) {
    for (const step of path.path) {
      if (step.id in json.nodes) nodes[step.id] = json.nodes[step.id];
    }
  }
  const edges: Record<string, JsonLink[]> = {};
  for (const [from, links] of Object.entries(json.edges)) {
    if (!(from in nodes)) continue;
    const kept = links.filter((link) => link.to in nodes);
    if (kept.length) edges[from] = kept;
  }
  return { nodes, edges, paths };
}
