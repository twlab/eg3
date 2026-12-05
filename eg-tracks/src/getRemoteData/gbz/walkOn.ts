import { encodeNode, ENDMARKER, isReverse, nodeId } from "./codec";
import type { Pos } from "./codec";
import type { GbzRecord } from "./record";
import type { GbzPath, GbzSource, RecordCache } from "./store";
import type { PathInfo } from "./subgraph";

/* ══════════════════════════════════════════════════════════════════════════
   Walking a cut walk on to the reference.

   The context stops every walk a few bases past the window's nodes, so a
   haplotype that is in the middle of its own sequence there - an insertion
   longer than the context, a jump along the reference - arrives cut, and
   the bar can say no more of that end than "goes off here". Here each cut
   end of a shown haplotype's walk is followed along its own path, forward
   through the record's LF and backward through its inverse, until a node
   the reference reads, and that node is kept as the end: the allele then
   arrives whole, with the reference node it rejoins at, and `referenceAt`
   says where that node is. A walk whose contig ends is kept to the end. One
   that finds no reference node within the limits is left as the context
   cut it.

   Which nodes the reference reads: those on its walk through the window,
   and any other the reference's path reads anywhere, exactly
   (referenceRead: every visit at the node followed to its sampled anchor,
   the cover of enumerated stretches answering first where it has the
   node). The end node itself is asked first: a node the reference reads
   is the end, and nothing is kept. Since 2026-12-04; until then only the
   cover and the anchors met on the way were asked, with a reading round
   where they stopped the walk (`settle`, after 2026-11-15, when a walk
   could run on past nodes not enumerated yet, PLAN-remastered-2.md
   section 3), so a node the reference reads elsewhere could be walked
   past, and whether it was depended on what earlier fetches had read.

   Fragments of one path are then made one where they meet: the GBWT holds
   every path both ways round, and an inverted repeat's turn reads the
   same each way, so it is stitched twice; and a walk followed on can
   reach the next fragment of its own path, a tandem duplication's second
   pass. Fragments that do not meet stay apart (GAP_JOIN_BP).
   ══════════════════════════════════════════════════════════════════════════ */

/** The reference enumerated this far either side of the window before any
    walk is followed, so the usual short allele ends at once. */
const REFERENCE_REACH_BP = 5_000;

/** The most an end is followed, in the haplotype's own bases and in nodes.
    An end that meets no reference node within this is left as the context
    cut it. */
export const MAX_WALK_ON_BP = 100_000;
export const MAX_WALK_ON_NODES = 3_000;

/** The longest site, in reference bases, a pass still owns where another
    pass of its haplotype reads the bases it skips (rowsShown.ts rule 1). A
    fixed size, not the band's, so the zoom does not change which pass is
    drawn: 5,091 bp counts (chr17:38,984,162-38,989,253), 54,016 bp does not
    (chr17:38,977,794-39,031,810). A fetch is never narrower (subgraph.ts
    queryInterval), so it holds an anchor of every such site that meets it. */
export const OWN_SITE_BP = 10_000;

/** Two fragments of one path at most this far apart are joined by walking
    the gap between them. Nothing (the user, 2026-11-03: "I like to see the
    split"): fragments that meet are still made one - a tandem
    duplication's second pass, which the walk-on reaches - but two passes
    with reference between them stay two walks, each a reading of its own,
    as the GBWT lists them. Until then it was 2,000, which joined a forward
    pass with its inverted copy 1.6 kb along in chr17's segmental
    duplication (HG002#2 at CHM13 chr17:38,982,605) into one 107-step
    walk. */
const GAP_JOIN_BP = 0;

/** When an end is placed by one of the reference's anchors, the reference
    is enumerated back over the stretch walked and this much more: the walk
    may have rejoined, left and rejoined again before the anchor, with a
    deletion between that makes the reference's stretch the longer. */
export const ANCHOR_SLACK_BP = 10_000;

/* ── The reference's path, enumerated ──────────────────────────────── */

/** What has been enumerated of a reference path, kept per source across
    queries so that a pan reads each stretch once. */
interface ReferenceCover {
  /** Contig intervals enumerated: disjoint, ascending. */
  covered: Array<[number, number]>;
  /** Node id -> the contig positions the reference reads it at. */
  at: Map<number, number[]>;
}

const covers = new WeakMap<GbzSource, Map<number, ReferenceCover>>();

function coverOf(source: GbzSource, handle: number): ReferenceCover {
  let perPath = covers.get(source);
  if (!perPath) covers.set(source, (perPath = new Map()));
  let cover = perPath.get(handle);
  if (!cover) perPath.set(handle, (cover = { covered: [], at: new Map() }));
  return cover;
}

/** The parts of `from..to` not yet covered. */
function gaps(
  covered: Array<[number, number]>,
  from: number,
  to: number,
): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = from;
  for (const [a, b] of covered) {
    if (b <= at) continue;
    if (a >= to) break;
    if (a > at) out.push([at, a]);
    at = Math.max(at, b);
  }
  if (at < to) out.push([at, to]);
  return out;
}

export function addCovered(covered: Array<[number, number]>, a: number, b: number): void {
  if (b <= a) return;
  let lo = a;
  let hi = b;
  const apart: Array<[number, number]> = [];
  for (const [x, y] of covered) {
    if (y < lo || x > hi) apart.push([x, y]);
    else {
      lo = Math.min(lo, x);
      hi = Math.max(hi, y);
    }
  }
  apart.push([lo, hi]);
  apart.sort((p, q) => p[0] - q[0]);
  covered.splice(0, covered.length, ...apart);
}

export interface Context {
  cache: RecordCache;
  source: GbzSource;
  reference: GbzPath;
  cover: ReferenceCover;
  /** The nodes of the reference's walk through the window. */
  onWalk: Set<number>;
  /** The queried interval, contig coordinates. */
  window: [number, number];
}

/** The reference's cover and the window's walk: what the walk-on and the
    search for absent haplotypes (locate.ts) share. */
export function makeContext(
  cache: RecordCache,
  source: GbzSource,
  reference: GbzPath,
  walk: PathInfo,
  window: [number, number],
): Context {
  return {
    cache,
    source,
    reference,
    cover: coverOf(source, reference.handle),
    onWalk: new Set(walk.path.map(nodeId)),
    window,
  };
}

/**
 * Enumerates the reference's path over `from..to`, contig coordinates,
 * from the last indexed position before it, skipping what is covered.
 * With `visit`, every node of the stretch is read, covered or not, and
 * handed over with its record and position; a visit returning true stops
 * the walk. With `keep` false nothing read is kept in the cover: the
 * stretch is read for the caller alone (subgraph.ts referenceBeyond), so it
 * changes nothing that later reads of the cover decide.
 */
export function enumerateReference(
  ctx: Context,
  from: number,
  to: number,
  visit?: (id: number, record: GbzRecord, at: number, pos: Pos) => boolean | void,
  keep = true,
): void {
  const { reference, cover } = ctx;
  from = Math.max(from, reference.fragment);
  if (to <= from) return;
  const stretches: Array<[number, number]> = visit || !keep ? [[from, to]] : gaps(cover.covered, from, to);
  for (const [a, b] of stretches) {
    const indexed = ctx.source.indexedPosition(reference.handle, a - reference.fragment);
    if (!indexed) return;
    let offset = indexed.pathOffset;
    const start = reference.fragment + offset;
    let pos: Pos | null = { node: indexed.node, offset: indexed.offset };
    let stopped = false;
    while (pos && reference.fragment + offset < b) {
      const record = ctx.cache.get(pos.node);
      if (!record) break;
      const at = reference.fragment + offset;
      const id = nodeId(pos.node);
      if (keep) {
        const seen = cover.at.get(id);
        if (!seen) cover.at.set(id, [at]);
        else if (!seen.includes(at)) seen.push(at);
      }
      offset += record.sequenceLength;
      stopped = visit?.(id, record, at, pos) === true;
      const next = record.lf(pos.offset);
      pos = next && next.node !== ENDMARKER ? next : null;
      if (stopped) break;
    }
    if (keep) addCovered(cover.covered, start, reference.fragment + offset);
    if (stopped) return;
  }
}

/** Where the reference reads a node, if enumerated. The reference reads a
    node once (checked by tracing, below: never twice in the regions tried),
    so this is where it reads it; were there several visits, the lowest,
    the same whatever the window (until 2026-12-04 the one nearest it). */
export function readAt(ctx: Context, id: number): number | undefined {
  const visits = ctx.cover.at.get(id);
  if (!visits) return undefined;
  return Math.min(...visits);
}

/* ── Whether the reference reads a node, exactly ─────────────────────── */

/* The answer for a node off the window's walk must be the same in every band
   and whatever was fetched before (2026-12-04, the user: passes are split at
   reference the pass has passed, and only nodes the reference does not read
   are a site's own side). The cover answers only for what has been
   enumerated, which depends on the band and the pans before it, and gbz-base
   indexes the reference by position only, not by node. So the node's record
   is asked: every visit there is followed along its own sequence to its first
   sampled anchor - one visit in ANCHOR_INTERVAL (100) along every sequence
   carries one, so at most that many steps - which names its path and its
   place. The reference reads the node where one of them is the reference's.
   A visit followed once is known for the query (`traced`, by record and
   offset), so the visits of a run of nodes are followed about once; the
   answers are facts of the graph and are kept for the source (`known`). */

/** Per source and reference path: node -> where the reference reads it
    (contig coordinates of its first base), or null where it does not. */
const known = new WeakMap<GbzSource, Map<number, Map<number, number | null>>>();
/** Per query: by record handle and offset, the visit's sequence id and the
    place along that sequence's forward path of the node's first base. */
const traced = new WeakMap<RecordCache, Map<number, Map<number, { seq: number; at: number }>>>();
const visitsKept = new WeakMap<RecordCache, Map<number, { edge: Int32Array; offset: Int32Array }>>();
/** The most steps a visit is followed to its anchor: the sampling interval. */
const TRACE_LIMIT = 100;

function tracedOf(cache: RecordCache): Map<number, Map<number, { seq: number; at: number }>> {
  let memo = traced.get(cache);
  if (!memo) traced.set(cache, (memo = new Map()));
  return memo;
}
function visitsOf(cache: RecordCache, handle: number, record: GbzRecord): { edge: Int32Array; offset: Int32Array } {
  let byHandle = visitsKept.get(cache);
  if (!byHandle) visitsKept.set(cache, (byHandle = new Map()));
  let visits = byHandle.get(handle);
  if (!visits) byHandle.set(handle, (visits = record.visits()));
  return visits;
}

/** The sequence of the visit at `offset` of `handle`'s record, and where along
    its forward path the node's first base is; null where its sequence ends
    before an anchor (a walk gbz-base leaves anonymous). */
function traceVisit(cache: RecordCache, handle: number, offset: number): { seq: number; at: number } | null {
  const memo = tracedOf(cache);
  const chain: Array<{ handle: number; offset: number; len: number }> = [];
  let h = handle;
  let o = offset;
  let found: { seq: number; at: number } | null = null;
  let foundLen = 0;
  for (let step = 0; step <= TRACE_LIMIT; step++) {
    const record = cache.get(h);
    if (!record) break;
    const hit = memo.get(h)?.get(o);
    if (hit) {
      found = hit;
      foundLen = record.sequenceLength;
      break;
    }
    const anchor = record.anchorAt(o);
    if (anchor) {
      found = { seq: anchor.seqId, at: anchor.bpOffset };
      foundLen = record.sequenceLength;
      let byOffset = memo.get(h);
      if (!byOffset) memo.set(h, (byOffset = new Map()));
      byOffset.set(o, found);
      break;
    }
    chain.push({ handle: h, offset: o, len: record.sequenceLength });
    const visits = visitsOf(cache, h, record);
    if (o >= visits.edge.length) break;
    const next = record.edges[visits.edge[o]].node;
    if (next === ENDMARKER) break;
    o = visits.offset[o];
    h = next;
  }
  if (!found) return null;
  /* Back along the chain: a forward sequence reads each node just before the
     next one along its path, a reverse one just after it. */
  const forward = found.seq % 2 === 0;
  let at = found.at;
  let nextLen = foundLen;
  for (let j = chain.length - 1; j >= 0; j--) {
    const one = chain[j];
    at = forward ? at - one.len : at + nextLen;
    nextLen = one.len;
    let byOffset = memo.get(one.handle);
    if (!byOffset) memo.set(one.handle, (byOffset = new Map()));
    byOffset.set(one.offset, { seq: found.seq, at });
  }
  return chain.length ? memo.get(handle)!.get(offset)! : found;
}

/**
 * Where the reference path reads node `id`, contig coordinates of its first
 * base, or undefined where it does not read it: exactly, the same answer in
 * every band and after any pans (see above). The cover answers first where it
 * has the node, as it holds only places the reference was read at.
 */
export function referenceRead(ctx: Context, id: number): number | undefined {
  const seen = readAt(ctx, id);
  if (seen !== undefined) return seen;
  let perPath = known.get(ctx.source);
  if (!perPath) known.set(ctx.source, (perPath = new Map()));
  let answers = perPath.get(ctx.reference.handle);
  if (!answers) perPath.set(ctx.reference.handle, (answers = new Map()));
  const kept = answers.get(id);
  if (kept !== undefined) return kept ?? undefined;
  const handle = encodeNode(id, false);
  const record = ctx.cache.get(handle);
  let at: number | null = null;
  if (record) {
    /* The reference reads every node on its forward strand, so its forward
       sequence is among the visits of the node's forward record; its reverse
       one would be there were it read on the other. */
    const own = ctx.reference.handle;
    const count = visitsOf(ctx.cache, handle, record).edge.length;
    for (let i = 0; i < count && at === null; i++) {
      const visit = traceVisit(ctx.cache, handle, i);
      if (visit && Math.floor(visit.seq / 2) === own) at = ctx.reference.fragment + visit.at;
    }
  }
  answers.set(id, at);
  return at ?? undefined;
}

/* ── Along a sequence, either way ──────────────────────────────────── */

const flip = (handle: number): number => encodeNode(nodeId(handle), !isReverse(handle));

/** The position after `pos` on its sequence, or null where it ends. */
export function after(cache: RecordCache, pos: Pos): Pos | null {
  const next = cache.get(pos.node)?.lf(pos.offset) ?? null;
  return next && next.node !== ENDMARKER ? next : null;
}

/**
 * The position before `pos` on its sequence, or null where it starts. The
 * graph lists every edge both ways round, so the record of the node's other
 * orientation names the predecessors, as their other orientations; the one
 * whose walk leads to `pos` is found by LF's inverse.
 */
export function before(cache: RecordCache, pos: Pos): Pos | null {
  const other = cache.get(flip(pos.node));
  if (!other) return null;
  for (const successor of other.successors()) {
    const node = flip(successor);
    const offset = cache.get(node)?.inverseLf(pos);
    if (offset !== null && offset !== undefined) return { node, offset };
  }
  return null;
}

/** One end followed on: the handles in the order walked, their positions,
    and why the walk stopped. */
export interface Tail {
  handles: number[];
  positions: Pos[];
  bp: number;
  stop: "walk" | "reference" | "end" | "cap";
  /** Where the reference reads the last node, when it is a reference node
      off the window's walk. */
  at?: number;
}

/** An end followed on, forward through LF or back through its inverse, to
    the first node the window's walk or the reference reads (or the cap). */
export function follow(ctx: Context, from: Pos | null, forward: boolean): Tail {
  const handles: number[] = [];
  const positions: Pos[] = [];
  let bp = 0;
  let pos = from;
  while (pos) {
    const record = ctx.cache.get(pos.node);
    if (!record) break;
    handles.push(pos.node);
    positions.push(pos);
    bp += record.sequenceLength;
    const id = nodeId(pos.node);
    if (ctx.onWalk.has(id)) return { handles, positions, bp, stop: "walk" };
    /* The first node the reference reads, exactly (referenceRead): since
       2026-12-04, in place of the cover, the reference's sampled anchors on
       the way and a reading round where they placed the walk (`settle`),
       which missed a node the reference reads where neither looked. */
    const at = referenceRead(ctx, id);
    if (at !== undefined) return { handles, positions, bp, stop: "reference", at };
    if (bp >= MAX_WALK_ON_BP || handles.length >= MAX_WALK_ON_NODES) {
      return { handles, positions, bp, stop: "cap" };
    }
    pos = forward ? after(ctx.cache, pos) : before(ctx.cache, pos);
  }
  return { handles, positions, bp, stop: "end" };
}

/**
 * Keeps why a followed end stopped short of the reference, in the path's
 * own direction: the end a walk stitched from its path's reverse sequence
 * leaves by is the path's start. "end": the sequence stops there - where a
 * fragment of the path starts or ends, the graph build having left out
 * what lay beyond, or where the contig itself does; "cap": walked as far
 * as the walk-on goes without meeting the reference. The linear view says
 * which for an end that never comes back to the reference (OpenEnd in
 * linearModel.ts).
 */
function noteStop(info: PathInfo, which: "exit" | "start", walked: { stop: Tail["stop"]; bp: number }): void {
  if (walked.stop !== "end" && walked.stop !== "cap") return;
  const side = (which === "exit") !== info.backward ? "tail" : "head";
  (info.stops ??= {})[side] = { stop: walked.stop, bp: walked.bp };
}

/* ── Fragments of one path made one ─────────────────────────────────── */

/** A walk's handles in its path's forward order - see toJson. */
const forwardOrder = (info: PathInfo): number[] =>
  info.backward ? info.path.map(flip).reverse() : info.path;

/** How a gap between two fragments of one path is walked to join them. */
export interface GapWalk {
  cache: RecordCache;
  addNode: (id: number) => void;
  /** The widest gap walked, in bases. */
  maxGap: number;
}

/** Where a fragment's path goes on past its forward end: the next
    position, read onward through LF where the fragment was stitched from
    the forward sequence, back through its inverse where from the reverse
    one; or what a join recorded. */
function tailOf(info: PathInfo, cache: RecordCache): { next: Pos | null; onward: boolean } {
  if (info.tail) return info.tail;
  return info.backward ? { next: before(cache, info.start), onward: false } : { next: info.exit, onward: true };
}

/**
 * The nodes of a path over the `bp` bases after a fragment's forward end,
 * in the path's forward order, by following its sequence from there. Null
 * when the sequence ends first or the bases do not come out even.
 */
function walkGap(info: PathInfo, bp: number, cache: RecordCache): number[] | null {
  const { onward } = tailOf(info, cache);
  let pos = tailOf(info, cache).next;
  const out: number[] = [];
  let walked = 0;
  while (pos && walked < bp) {
    const record = cache.get(pos.node);
    if (!record) return null;
    out.push(onward ? pos.node : flip(pos.node));
    walked += record.sequenceLength;
    pos = onward ? after(cache, pos) : before(cache, pos);
  }
  return walked === bp ? out : null;
}

/**
 * Fragments of one path that cover the same stretch of it, or - once
 * followed on - meet or overlap, made one. A fragment inside another is
 * dropped: a hairpin's turn stitched from both orientations, or a scrap a
 * longer walk has been followed through. Two that meet are joined, in the
 * path's forward order, the overlap - the node the first stopped at -
 * taken once. With `gapWalk`, two a short gap apart are joined too, by
 * walking the gap along the path: the fetch cuts a walk at the subgraph's
 * edge, and a walk that steps out for a few nodes and back in - a
 * hairpin's turn just past the context - arrives as two fragments. The
 * joined walk's `start` is then no longer its position.
 */
export function mergeFragments(
  paths: PathInfo[],
  keep: PathInfo,
  lenOf: (handle: number) => number,
  join: boolean,
  gapWalk?: GapWalk,
  only?: (info: PathInfo) => boolean,
): PathInfo[] {
  const groups = new Map<number, PathInfo[]>();
  for (const info of paths) {
    if (info === keep || info.pathHandle === null || info.fragmentStart === null) continue;
    if (only && !only(info)) continue;
    const group = groups.get(info.pathHandle);
    if (group) group.push(info);
    else groups.set(info.pathHandle, [info]);
  }
  const dropped = new Set<PathInfo>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    group.sort((a, b) => a.fragmentStart! - b.fragmentStart! || b.len - a.len);
    let current = group[0];
    for (let k = 1; k < group.length; k++) {
      const next = group[k];
      const end = current.fragmentStart! + current.len;
      if (next.fragmentStart! + next.len <= end) {
        dropped.add(next);
        continue;
      }
      const overlap = end - next.fragmentStart!;
      if (!join || overlap < -(gapWalk?.maxGap ?? 0)) {
        current = next;
        continue;
      }
      const a = forwardOrder(current);
      const b = forwardOrder(next);
      let between: number[] = [];
      if (overlap < 0) {
        /* A gap: walked along the path, and it must come out at the next
           fragment's first node. */
        const walked = gapWalk ? walkGap(current, -overlap, gapWalk.cache) : null;
        const landing = walked ? walkGap(current, -overlap + lenOf(b[0]), gapWalk!.cache) : null;
        if (!walked || !landing || nodeId(landing[landing.length - 1]) !== nodeId(b[0])) {
          current = next;
          continue;
        }
        between = walked;
        for (const handle of between) gapWalk!.addNode(nodeId(handle));
      }
      let shared = 0;
      let bp = 0;
      while (bp < overlap && shared < b.length) bp += lenOf(b[shared++]);
      const same =
        bp === Math.max(0, overlap) &&
        shared <= a.length &&
        b.slice(0, shared).every((h, i) => h === a[a.length - shared + i]);
      if (!same) {
        current = next;
        continue;
      }
      current.path = [...a, ...between, ...b.slice(shared)];
      current.backward = false;
      current.len += next.len - overlap;
      /* The joined walk's ends are the first's start and the second's end. */
      const head = current.stops?.head;
      const tail = next.stops?.tail;
      current.stops = head || tail ? { ...(head ? { head } : {}), ...(tail ? { tail } : {}) } : undefined;
      if (gapWalk) current.tail = tailOf(next, gapWalk.cache);
      else current.exit = next.backward ? null : next.exit;
      dropped.add(next);
    }
  }
  return dropped.size ? paths.filter((info) => !dropped.has(info)) : paths;
}

/* ── The step ───────────────────────────────────────────────────────── */

/**
 * Follows every cut end of the walks `extend` picks on to the reference,
 * adding the nodes walked to `records` through `addNode` and lengthening
 * the walks in place; then makes one of fragments that meet. Returns where
 * the reference reads each node a walk was followed to, or ends at, off
 * the window's walk.
 */
export function walkOn(
  extracted: { paths: PathInfo[]; refId: number | null },
  records: Map<number, GbzRecord>,
  cache: RecordCache,
  source: GbzSource,
  reference: GbzPath,
  window: [number, number],
  addNode: (id: number) => void,
  extend: (info: PathInfo) => boolean,
): Map<number, number> {
  const referenceAt = new Map<number, number>();
  if (extracted.refId === null) return referenceAt;
  const walk = extracted.paths[extracted.refId];
  const ctx = makeContext(cache, source, reference, walk, window);
  enumerateReference(ctx, window[0] - REFERENCE_REACH_BP, window[1] + REFERENCE_REACH_BP);
  const lenOf = (handle: number) =>
    records.get(handle)?.sequenceLength ?? cache.get(handle)?.sequenceLength ?? 0;

  /* A stretch stitched twice is followed once. */
  let paths = mergeFragments(extracted.paths, walk, lenOf, false, undefined, extend);

  for (const info of paths) {
    if (info === walk || !extend(info)) continue;

    /* The end the walk leaves by. */
    const lastId = nodeId(info.path[info.path.length - 1]);
    if (!ctx.onWalk.has(lastId)) {
      /* The end node itself first: a node the reference reads ends the walk
         there, nothing kept (referenceRead, exact). */
      const at = referenceRead(ctx, lastId);
      if (at !== undefined) referenceAt.set(lastId, at);
      else if (info.exit) {
        /* On to the first node the reference reads. */
        const tail = follow(ctx, info.exit, true);
        if (tail.stop !== "cap" && tail.handles.length) {
          for (const handle of tail.handles) addNode(nodeId(handle));
          info.path.push(...tail.handles);
          info.len += tail.bp;
          if (info.backward && info.fragmentStart !== null) info.fragmentStart -= tail.bp;
          info.exit = after(cache, tail.positions[tail.positions.length - 1]);
          if (tail.at !== undefined) {
            referenceAt.set(nodeId(tail.handles[tail.handles.length - 1]), tail.at);
          }
        }
        noteStop(info, "exit", tail);
      } else {
        /* Its sequence ends at the walk's last node. */
        noteStop(info, "exit", { stop: "end", bp: 0 });
      }
    }

    /* The end it comes in by. */
    const firstId = nodeId(info.path[0]);
    if (!ctx.onWalk.has(firstId)) {
      const at = referenceRead(ctx, firstId);
      if (at !== undefined) referenceAt.set(firstId, at);
      else {
        /* As at the other end. */
        const head = follow(ctx, before(cache, info.start), false);
        if (head.stop !== "cap" && head.handles.length) {
          for (const handle of head.handles) addNode(nodeId(handle));
          info.path.unshift(...[...head.handles].reverse());
          info.len += head.bp;
          if (!info.backward && info.fragmentStart !== null) info.fragmentStart -= head.bp;
          info.start = head.positions[head.positions.length - 1];
          if (head.at !== undefined) {
            referenceAt.set(nodeId(head.handles[head.handles.length - 1]), head.at);
          }
        }
        noteStop(info, "start", head);
      }
    }
  }

  paths = mergeFragments(paths, walk, lenOf, true, { cache, addNode, maxGap: GAP_JOIN_BP }, extend);
  extracted.refId = paths.indexOf(walk);
  extracted.paths = paths;
  return referenceAt;
}

/** Where the reference reads each of `ids` off the window's walk, as far
    as it has been enumerated: for every node the fetch holds, once the
    walks have been followed and joined. */
export function referenceReads(ctx: Context, ids: Iterable<number>): Map<number, number> {
  const out = new Map<number, number>();
  for (const id of ids) {
    if (ctx.onWalk.has(id)) continue;
    const at = readAt(ctx, id);
    if (at !== undefined) out.set(id, at);
  }
  return out;
}
