import type { Located } from "../../../../../getRemoteData/gbz/locate";
import type {
  Carriers,
  JsonStop,
} from "../../../../../getRemoteData/gbz/subgraph";
import { REF_COLOR, pastelColor } from "./pangenomeModel";
import { edgeMap } from "./alignment";
import type { Graph, Step, Walk } from "./alignment";
import { placeRow } from "./rowAlign";
import { addNestedMarks, addSiteParts, siteSpansOf, versionSeqOf } from "./nestedMarks";
import type { SiteSpan } from "./nestedMarks";
import type { CopySpan } from "./copyStretch";
import type {
  Jump,
  OpenEnd,
  OutOfBand,
  PlacedPart,
  RefAxis,
  RowBubble,
  RowStep,
} from "./rowAlign";

export type {
  Jump,
  OpenEnd,
  OutOfBand,
  PlacedPart,
  RowBubble,
  RowStep,
} from "./rowAlign";
export type { NestedMark, NestedVersion } from "./nestedMarks";

/* ══════════════════════════════════════════════════════════════════════════
   What the linear view draws: every walk of every shown haplotype, each a
   row, placed on the reference walk's own coordinates.

   The fetch (getRemoteData/gbz) gives the band's reference walk and, for
   each shown haplotype, its walks through the band's nodes exactly as the
   GBWT lists them: one per path fragment, named with its own coordinates
   (`SAMPLE#HAP#CONTIG[start-end]`), its steps each a node read on the
   reference's strand or the other. Nothing is joined or cut here. A walk
   is one row; a haplotype with the band three times has three rows, and
   that is how a duplication shows. Each row is placed by one pointer
   along the reference (rowAlign.ts; PLAN-rows.md in eg3/claude-memory):
   plain where it reads the reference, letters where a base differs, white
   where it lacks reference, a mark where it has bases the reference does
   not, arrows where it reads the reference on the other strand, a cap and
   missing data where it leaves the reference for good.

   The reference walk's own coordinates are the axis. A base of the band is
   drawn where its coordinate falls, and nothing moves it: an allele longer
   than what it stands in for does not push the reference along, so no
   other row breaks for it. Its surplus is a mark that takes no room.
   ══════════════════════════════════════════════════════════════════════════ */

/** One walk of a haplotype, placed: a row. */
export interface Row {
  /** Its place among the lane's rows. */
  index: number;
  contig: string;
  /** The walk's name as the fetch gave it. */
  name: string;
  steps: RowStep[];
  /** Its own coordinates, lowest first: the walk's from the row's first
      step on, so a row whose walk goes on in a further row (`continued`)
      holds that row's too. */
  ownFrom: number;
  ownTo: number;
  /** The stretch of its own coordinates the row itself draws: its placed
      parts', lowest first. The whole of `ownFrom`-`ownTo` where nothing
      is placed. */
  extent: [number, number];
  /** The reference it covers, lowest first; null for a span. */
  anchored: [number, number] | null;
  /** Nothing of it placed, but a node the reference reads before the band
      at one end and one it reads after at the other: the row is white
      over the band, with both sizes. */
  spanning: boolean;
  /** One inverted run over the whole row: a flipped pass, the walk reads
      the reference on the other strand from end to end (PLAN-rows.md 7). */
  flipped: boolean;
  /** Which pass of the haplotype this row is. */
  pass: RowPass;
  /** The row is the tail of the row above: the same walk going on after it
      turned back over reference that row covers (rowAlign.ts `tail`). */
  continued: boolean;
  /** A pass of the walk with nothing in the band lies between this row and
      the row above: the row above's further pass is not this one. */
  undrawnBefore?: true;
  parts: PlacedPart[];
  bubbles: RowBubble[];
  outOfBand: OutOfBand[];
  openEnds: OpenEnd[];
  jumps: Jump[];
  /** On a lane as the linear view draws it by default (rowsShown.ts
      laneInView): the stretches of the reference this pass is drawn over,
      [from, to), each a piece of the haplotype's one line. */
  pieces?: Array<[number, number]>;
}

/** The stretch of own coordinates a row's placed parts cover; the given
    range where none is placed. */
function extentOf(
  parts: ReadonlyArray<PlacedPart>,
  from: number,
  to: number,
): [number, number] {
  let lo = Infinity;
  let hi = -Infinity;
  for (const part of parts) {
    if (!part.own) continue;
    lo = Math.min(lo, part.own.from);
    hi = Math.max(hi, part.own.to);
  }
  return lo <= hi ? [lo, hi] : [from, to];
}

/** A row as one pass of its haplotype through the expanded region view
    (PLAN-rows.md 7): its number among the lane's rows, and how many rows
    the lane has. */
export interface RowPass {
  n: number;
  of: number;
}

export interface LinearLane {
  /** `sample#haplotype`: one lane per haplotype, its contigs together. */
  key: string;
  label: string;
  sample: string;
  haplotype: number;
  isReference: boolean;
  color: string;
  /** Vertical rank, the reference first. */
  index: number;
  /** In the order they first appear. */
  contigs: string[];
  /** One per walk drawn, in own order, contigs in their order. */
  rows: Row[];
  /** On a lane as the linear view draws it (rowsShown.ts laneInView), where
      the view hides some of the haplotype's rows by default: the lane with
      every row. */
  whole?: LinearLane;
  /** On such a lane with every row shown: the contigs with a ruler of the
      haplotype's own coordinates above their first row (copyRuler.ts). */
  ruled?: string[];
  /** On such a lane drawn by default: its rows are pieces of one line
      (rowsShown.ts), all at the line's top. */
  oneLine?: boolean;
  /** Walks of the haplotype through the band's nodes that draw no row:
      they read none of the band's reference walk and do not span it. */
  undrawn: number;
  /** Bases of the haplotype in the band. */
  bp: number;
  /** For a haplotype with no walk through the fetched nodes: what the
      search for it along the reference found (locate.ts). A lane with no
      rows exists only to say so. */
  located?: Located;
}

/** A node as the cards read it: whether the reference walks it here, and
    which way the rows draw it. */
export interface LinearNode {
  id: string;
  onReference: boolean;
  /** Drawn on its reverse strand: the row shows the node's bases reverse
      complemented, on the reference's strand. By the reference's walk, or
      by the first row that draws it. */
  reverse: boolean;
}

/** A node across one of another's ends, and the strand it is read on
    there. */
export interface Neighbour {
  id: string;
  reverse: boolean;
}

/** What a node links to among the fetched edges: `before`, the nodes
    into its start, and `after`, the nodes out of its end, both as read
    on the node's forward strand. */
export interface Links {
  before: Neighbour[];
  after: Neighbour[];
}

export interface LinearModel {
  /** Set where the model reaches the view, with the gaps shown: each row
      is drawn as a pair (pairRow.ts), and is taller (laneLayout.ts). */
  paired?: boolean;
  contig: string;
  /** The axis: the reference walk's first base, and one past its last. */
  origin: number;
  end: number;
  reference: LinearLane;
  /** The reference walk, and where each step starts along it. */
  refSteps: Step[];
  refOffset: number[];
  /** Node id -> the node as the cards read it: the reference's nodes, and
      every other node a row holds. */
  nodes: Map<string, LinearNode>;
  lanes: LinearLane[];
  /** How many haplotypes the graph has, when `lanes` holds only some. */
  laneCount?: number;
  /** Every lane on screen, when `lanes` holds only one track's: for the
      cards that speak of the other lanes (VisualizationContainer). */
  allLanes?: LinearLane[];
  carriers?: Carriers;
  /** The band's sites with more than one allele or a nested one, for the
      lines down the rows and the counts above the reference bar
      (nestedMarks.ts siteSpansOf). */
  sites: SiteSpan[];
  /** The copies stretches some row has a change inside, where the tool's
      check is on: only on a model as drawn (copyStretch.ts copiesOver). */
  copies?: CopySpan[];
  /** Node id -> where the reference reads it outside the band. */
  referenceAt: Record<string, number>;
  /** Node id -> its neighbours among the fetched edges, those to nodes no
      shown walk uses included. */
  links: Map<string, Links>;
  /** Every fetched node's length, those neighbours included. */
  lengths: Map<string, number>;
  graph: Graph;
}

/* ── Walk names ───────────────────────────────────────────────────────── */

/** `HG002#1#chr17[38975000-38984000]` -> its parts. */
const WALK_NAME = /^(.*?)#(\d+)#([^[\]]+?)(?:\[(\d+)-(\d+)\])?$/;

interface RawPath {
  name?: string;
  sample?: string;
  haplotype?: number;
  contig?: string;
  is_reference?: boolean;
  path?: Array<{ id: string | number; is_reverse?: boolean }>;
  ends?: { head?: JsonStop; tail?: JsonStop };
}

function parseWalkName(raw: RawPath, fallback: string) {
  const name = String(raw.name ?? fallback);
  const match = WALK_NAME.exec(name);
  const sample = raw.sample ?? (match ? match[1] : name);
  const haplotype = raw.haplotype ?? (match ? Number(match[2]) : 0);
  const contig = raw.contig ?? (match ? match[3] : "");
  const start = match && match[4] !== undefined ? Number(match[4]) : null;
  const end = match && match[5] !== undefined ? Number(match[5]) : null;
  return { name, sample, haplotype, contig, start, end };
}

/* ── The model ────────────────────────────────────────────────────────── */

const models = new WeakMap<object, LinearModel | null>();

/** Lets a result's model go, so that the next ask builds it again: the
    result has changed - its site tally arrived (siteTally.ts). */
export function forgetLinearModel(queryResult: object): void {
  models.delete(queryResult);
}

/** The model of a fetch, built once per result object. */
export function linearModelOf(queryResult: any): LinearModel | null {
  if (!queryResult || typeof queryResult !== "object") return null;
  if (!models.has(queryResult))
    models.set(queryResult, buildLinearModel(queryResult));
  return models.get(queryResult) ?? null;
}

interface RawWalk {
  name: string;
  sample: string;
  haplotype: number;
  contig: string;
  start: number;
  /** The walk's own end as its name gives it; null when the name has none. */
  end: number | null;
  steps: RowStep[];
  ends?: { head?: JsonStop; tail?: JsonStop };
  firstSeen: number;
}

/** The rows as the pointer placed them, and what else of a model does not
    depend on the site tally: everything but the site marks. */
interface Placed {
  /* What it was placed from: a result is given its tally later, nothing
     else of it changes. */
  nodes: unknown;
  paths: unknown;
  contig: string;
  origin: number;
  end: number;
  refSteps: Step[];
  refOffset: number[];
  refSample: string;
  lanes: LinearLane[];
  axis: RefAxis;
  seq: Map<string, string>;
  referenceAt: Record<string, number>;
  drawn: Map<string, LinearNode>;
  links: Map<string, Links>;
  lengths: Map<string, number>;
  graph: Graph;
}

/* A result's rows as placed, kept while its site tally is on its way
   (siteTally.ts): the tally changes no row's placement - it is read only by
   the site marks - so when it arrives the model is made again from the rows
   already placed, with the marks put on copies of their parts, and not by
   laying every walk out a second time (2026-12-15: a third of the time
   between the tally's arrival and the marks). Only a result built without a
   tally keeps its rows; one that comes with its tally is built in one go, as
   ever. */
const placedOf = new WeakMap<object, Placed>();

/** The lanes with rows and parts of their own, to put site marks on: the
    marks are written on the parts (`nested`, `inSite`), and the rows kept
    are the earlier model's, which stays as it is. All else of a row - its
    steps, bubbles, ends - is the same in both and is shared. */
const lanesForMarks = (lanes: LinearLane[]): LinearLane[] =>
  lanes.map((lane) => ({ ...lane, rows: lane.rows.map((row) => ({ ...row, parts: row.parts.map((part) => ({ ...part })) })) }));

export function buildLinearModel(queryResult: any): LinearModel | null {
  const result = queryResult?.result ?? queryResult;
  const carriers: Carriers | undefined = result?.carriers;
  const keyed = !!result && typeof result === "object";
  const kept = keyed ? placedOf.get(result) : undefined;
  let placed: Placed | null;
  let lanes: LinearLane[];
  if (kept && carriers && kept.nodes === result.nodes && kept.paths === result.paths) {
    placed = kept;
    lanes = lanesForMarks(kept.lanes);
  } else {
    placed = placeModel(result);
    if (!placed) return null;
    lanes = placed.lanes;
    if (keyed) {
      if (carriers) placedOf.delete(result);
      else placedOf.set(result, placed);
    }
  }
  const { axis, seq } = placed;

  /* Rule D: the marks at junctions with more than one version among the
     haplotypes in the band (nestedMarks.ts). */
  addNestedMarks(
    lanes,
    axis,
    versionSeqOf(seq, carriers?.versionNodes),
    carriers,
    placed.refSample,
  );
  /* The sites the lines are drawn at, and which of them each changed part
     of a row is inside. */
  const sites = siteSpansOf(axis, carriers);
  addSiteParts(lanes, sites);

  return {
    contig: placed.contig,
    origin: placed.origin,
    end: placed.end,
    reference: lanes[0],
    refSteps: placed.refSteps,
    refOffset: placed.refOffset,
    nodes: placed.drawn,
    lanes,
    carriers,
    sites,
    referenceAt: placed.referenceAt,
    links: placed.links,
    lengths: placed.lengths,
    graph: placed.graph,
  };
}

/** Every walk placed on the reference: the model less its site marks. */
function placeModel(result: any): Placed | null {
  const rawNodes: Record<string, string> = result?.nodes ?? {};
  const rawPaths: RawPath[] = result?.paths ?? [];
  const referenceAt: Record<string, number> = result?.referenceAt ?? {};
  const located: Record<string, Located> = result?.located ?? {};
  const rawEdges: Record<string, RawLink[]> = result?.edges ?? {};
  const around: {
    edges?: Record<string, RawLink[]>;
    lengths?: Record<string, number>;
  } = result?.around ?? {};
  const seq = new Map<string, string>(Object.entries(rawNodes));
  /* The reference past the band's walk, where a site the band's edge cuts
     needs it whole (subgraph.ts referenceBeyond): its nodes' bases too. */
  const beyond: {
    before?: { from: number; path: Array<{ id: string; is_reverse?: boolean }> };
    after?: { from: number; path: Array<{ id: string; is_reverse?: boolean }> };
    nodes?: Record<string, string>;
    edges?: Parameters<typeof edgeMap>[0];
  } = result?.beyond ?? {};
  for (const [id, bases] of Object.entries(beyond.nodes ?? {})) if (!seq.has(id)) seq.set(id, bases);
  const lengths = new Map<string, number>();
  for (const [id, bases] of seq) lengths.set(id, bases.length);
  for (const [id, len] of Object.entries(around.lengths ?? {}))
    lengths.set(id, len);
  if (!seq.size) return null;
  const lenOf = (id: string) => (seq.get(id) ?? "").length;

  /* ── The reference walk: the axis ──────────────────────────────────── */
  const flaggedAt = rawPaths.findIndex((raw) => raw.is_reference === true);
  const refIndex = flaggedAt >= 0 ? flaggedAt : rawPaths.length ? 0 : -1;
  if (refIndex < 0) return null;
  const refRaw = rawPaths[refIndex];
  const refName = parseWalkName(refRaw, `walk-${refIndex}`);
  const refSteps: Step[] = (refRaw.path ?? []).map((s) => ({
    id: String(s.id),
    reverse: !!s.is_reverse,
  }));
  if (!refSteps.length) return null;
  const origin = refName.start ?? 0;
  const refOffset: number[] = [0];
  for (const s of refSteps)
    refOffset.push(refOffset[refOffset.length - 1] + lenOf(s.id));
  const end = origin + refOffset[refOffset.length - 1];
  const contig = refName.contig;
  const refWalk: Walk = {
    name: refName.name,
    key: `${refName.sample}#${refName.haplotype}`,
    steps: refSteps,
    isReference: true,
  };
  /* The fetched edges by handle: a bubble is cut where they pin its two
     sides to each other (alignment.ts edgeCuts). */
  const graph: Graph = { seq, walks: [refWalk], reference: refWalk, next: edgeMap(rawEdges, around.edges, beyond.edges) };
  const indexes = new Map<string, number[]>();
  refSteps.forEach((s, k) => {
    const list = indexes.get(s.id);
    if (list) list.push(k);
    else indexes.set(s.id, [k]);
  });
  const past = (side?: { from: number; path: Array<{ id: string; is_reverse?: boolean }> }) =>
    side ? { from: side.from, steps: side.path.map((s) => ({ id: String(s.id), reverse: !!s.is_reverse })) } : undefined;
  const axis: RefAxis = {
    steps: refSteps,
    pos: refOffset.map((offset) => origin + offset),
    indexes,
    elsewhere: referenceAt,
    ...(beyond.before || beyond.after ? { beyond: { before: past(beyond.before), after: past(beyond.after) } } : {}),
  };

  /* ── Every other walk, by haplotype ────────────────────────────────── */
  const byLabel = new Map<string, RawWalk[]>();
  rawPaths.forEach((raw, i) => {
    if (i === refIndex) return;
    const parsed = parseWalkName(raw, `walk-${i}`);
    let cursor = parsed.start ?? 0;
    const steps: RowStep[] = (raw.path ?? []).map((s) => {
      const node = String(s.id);
      const step = {
        node,
        start: cursor,
        end: cursor + lenOf(node),
        reverse: !!s.is_reverse,
      };
      cursor = step.end;
      return step;
    });
    if (!steps.length) return;
    const label = `${parsed.sample}#${parsed.haplotype}`;
    const walk: RawWalk = {
      name: parsed.name,
      sample: parsed.sample,
      haplotype: parsed.haplotype,
      contig: parsed.contig,
      start: parsed.start ?? 0,
      end: parsed.end,
      steps,
      ...(raw.ends ? { ends: raw.ends } : {}),
      firstSeen: i,
    };
    const list = byLabel.get(label);
    if (list) list.push(walk);
    else byLabel.set(label, [walk]);
  });

  const referenceLane: LinearLane = {
    key: refWalk.key,
    label: refWalk.key,
    sample: refName.sample,
    haplotype: refName.haplotype,
    isReference: true,
    color: REF_COLOR,
    index: 0,
    contigs: [contig],
    rows: [],
    undrawn: 0,
    bp: end - origin,
  };
  const lanes: LinearLane[] = [referenceLane];
  for (const [label, walks] of byLabel) {
    /* Contigs in the order they first appear; within one, by own start. */
    const contigs: string[] = [];
    for (const walk of walks)
      if (!contigs.includes(walk.contig)) contigs.push(walk.contig);
    const ordered = [...walks].sort(
      (a, b) =>
        contigs.indexOf(a.contig) - contigs.indexOf(b.contig) ||
        a.start - b.start ||
        a.firstSeen - b.firstSeen,
    );
    /* One path cut by the fetch is still one walk (2026-12-04): two walks of
       one contig next to each other in its own coordinates, the first ending
       and the second starting on a node the reference reads - where the
       walk-on stops, or a node of the band's walk at its edge, whose length
       past the edge ends the fetch's context - are one stretch of the path,
       cut where it went outside the band, and are laid out as one list of
       steps, each keeping its own coordinates: the gap between them in those
       coordinates marks the cut, and nothing is read across it (rowAlign.ts
       endRun). The pointer then carries where the pass
       had reached across the cut, as a band holding the stretch between does
       (an inverted copy leaving the band and coming back into it was a fresh
       pass in one band and the same run in the next). Passes are still never
       stitched: the pointer splits them as ever. An end the walk-on left open
       (capped, or the sequence's end) is not joined: what lies past it is not
       known to be reference. The stretch between the two lies outside the
       band, as any band node the path reads is in a walk. */
    const readByReference = (id: string) => indexes.has(id) || referenceAt[id] !== undefined;
    const joined: RawWalk[] = [];
    for (const walk of ordered) {
      const before = joined[joined.length - 1];
      const lastStep = before?.steps[before.steps.length - 1];
      if (
        before &&
        before.contig === walk.contig &&
        lastStep.end <= walk.steps[0].start &&
        !before.ends?.tail &&
        !walk.ends?.head &&
        readByReference(lastStep.node) &&
        readByReference(walk.steps[0].node)
      ) {
        const head = before.ends?.head;
        const tail = walk.ends?.tail;
        joined[joined.length - 1] = {
          ...before,
          end: walk.end,
          steps: [...before.steps, ...walk.steps],
          ends: head || tail ? { ...(head ? { head } : {}), ...(tail ? { tail } : {}) } : undefined,
        };
        continue;
      }
      joined.push(walk);
    }
    const rows: Row[] = [];
    let undrawn = 0;
    for (const walk of joined) {
      let steps = walk.steps;
      let ends = walk.ends;
      /* The walk's first pass is the row the pointer placed; where a step
         reads reference the pass has passed, on either strand, the rest is
         laid out by the same pointer as a further row of the haplotype, and
         so on while a rest remains (PLAN-rows.md 7). Since 2026-12-04 every
         copy is a pass this way, wherever it closes (pointer.ts): until then
         one coming back ahead of the pointer was a bubble, drawn as a mark,
         and one closing past the band's edge a row, so a pan turned the one
         into the other. A pass with nothing in the band draws no row, and
         the walk's further passes are laid out all the same. */
      let continued = false;
      let drawn = false;
      let skipped = false;
      for (;;) {
        const placed = placeRow(graph, axis, steps, origin, end, ends);
        const { tail, ...placement } = placed;
        if (!placement.anchored && !placement.spanning) {
          if (!tail) break;
          skipped = drawn;
          steps = tail;
          ends = walk.ends?.tail ? { tail: walk.ends.tail } : undefined;
          continue;
        }
        drawn = true;
        const inverted = placement.parts.filter(
          (part) => part.kind === "inverted",
        );
        rows.push({
          index: rows.length,
          contig: walk.contig,
          name: walk.name,
          steps,
          ownFrom: steps[0].start,
          ownTo: steps[steps.length - 1].end,
          flipped:
            !!placement.anchored &&
            inverted.length === 1 &&
            inverted[0].ref === placement.anchored[0] &&
            inverted[0].ref + inverted[0].len === placement.anchored[1],
          pass: { n: rows.length + 1, of: 0 },
          continued,
          ...(skipped ? { undrawnBefore: true as const } : {}),
          extent: extentOf(
            placement.parts,
            steps[0].start,
            steps[steps.length - 1].end,
          ),
          ...placement,
        });
        skipped = false;
        if (!tail) break;
        steps = tail;
        continued = true;
        ends = walk.ends?.tail ? { tail: walk.ends.tail } : undefined;
      }
      if (!drawn) undrawn += 1;
    }
    /* The passes (PLAN-rows.md 7): each row's number among the lane's rows. */
    rows.forEach((row, i) => {
      row.pass = { n: i + 1, of: rows.length };
    });
    lanes.push({
      key: label,
      label,
      sample: walks[0].sample,
      haplotype: walks[0].haplotype,
      isReference: false,
      color: pastelColor(label),
      index: lanes.length,
      contigs,
      rows,
      undrawn,
      bp: walks.reduce(
        (n, walk) =>
          n + walk.steps.reduce((m, step) => m + (step.end - step.start), 0),
        0,
      ),
    });
  }

  /* A shown haplotype with no walk through the fetched nodes has a lane
     all the same, so its row can say what the search along the reference
     found; the fragment the search makes, when it finds one, is among the
     paths and gives the haplotype its row as usual. */
  for (const [key, found] of Object.entries(located)) {
    const lane = lanes.find((candidate) => candidate.key === key);
    if (lane) {
      lane.located = found;
      continue;
    }
    const [sample, haplotype] = key.split("#");
    lanes.push({
      key,
      label: key,
      sample,
      haplotype: Number(haplotype) || 0,
      isReference: false,
      color: pastelColor(key),
      index: lanes.length,
      contigs: [],
      rows: [],
      undrawn: 0,
      bp: 0,
      located: found,
    });
  }

  return {
    nodes: result?.nodes,
    paths: result?.paths,
    contig,
    origin,
    end,
    refSteps,
    refOffset,
    refSample: refName.sample,
    /* The reference's lane is the first (`reference` in the model). */
    lanes,
    axis,
    seq,
    referenceAt,
    drawn: nodesDrawn(refSteps, lanes),
    links: linksOf(rawEdges, around.edges ?? {}),
    lengths,
    graph,
  };
}

/* ── Links ───────────────────────────────────────────────────────────── */

/** A fetched edge as the worker writes it, under the node it leaves. */
interface RawLink {
  to: string;
  from_is_reverse?: boolean;
  to_is_reverse?: boolean;
}

/**
 * Each node's neighbours from the fetched edges. An edge is listed once,
 * in one of its two forms, so each gives both its nodes a neighbour: for
 * F(fr) -> T(tr), F read forward has T after it when fr is false, and,
 * read backward, T(!tr) before it when fr is true; T likewise.
 */
function linksOf(
  ...edgeSets: Array<Record<string, RawLink[]>>
): Map<string, Links> {
  const links = new Map<string, Links>();
  const of = (id: string): Links => {
    let known = links.get(id);
    if (!known) links.set(id, (known = { before: [], after: [] }));
    return known;
  };
  const seen = new Set<string>();
  for (const edges of edgeSets) {
    for (const [from, list] of Object.entries(edges)) {
      for (const link of list) {
        const fr = !!link.from_is_reverse;
        const tr = !!link.to_is_reverse;
        const key = `${from}${fr ? "-" : "+"}>${link.to}${tr ? "-" : "+"}`;
        if (seen.has(key)) continue;
        seen.add(key);
        if (fr) of(from).before.push({ id: link.to, reverse: !tr });
        else of(from).after.push({ id: link.to, reverse: tr });
        if (tr) of(link.to).after.push({ id: from, reverse: !fr });
        else of(link.to).before.push({ id: from, reverse: fr });
      }
    }
  }
  return links;
}

/* ── Which way each node is drawn ───────────────────────────────────── */

/** The reference's nodes by its walk; every other node by the first row
    that draws it: its part's strand, as drawn on the reference's. */
function nodesDrawn(
  refSteps: Step[],
  lanes: LinearLane[],
): Map<string, LinearNode> {
  const nodes = new Map<string, LinearNode>();
  for (const step of refSteps) {
    if (!nodes.has(step.id))
      nodes.set(step.id, {
        id: step.id,
        onReference: true,
        reverse: step.reverse,
      });
  }
  for (const lane of lanes) {
    for (const row of lane.rows) {
      const strand = new Map<string, boolean>();
      for (const step of row.steps)
        if (!strand.has(step.node)) strand.set(step.node, step.reverse);
      for (const part of row.parts) {
        for (const id of part.nodes) {
          if (nodes.has(id)) continue;
          /* As drawn: the step's own strand, turned again inside an
             inverted run. */
          nodes.set(id, {
            id,
            onReference: false,
            reverse: (strand.get(id) ?? false) !== !!part.inverted,
          });
        }
      }
    }
  }
  return nodes;
}
