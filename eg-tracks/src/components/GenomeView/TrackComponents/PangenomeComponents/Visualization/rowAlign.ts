import { alignDiverging, alignLengths, edgeCuts, placeClosed, stepSeq } from "./alignment";
import type { Aligned, BrowserClass, Graph, Part, Step } from "./alignment";
import type { JsonStop } from "../../../../../getRemoteData/gbz/subgraph";
import { flipRun, layOut } from "../../../../../getRemoteData/gbz/pointer";
import { OWN_SITE_BP } from "../../../../../getRemoteData/gbz/walkOn";
import type { NestedMark, SiteMarkKind } from "./nestedMarks";

/* OWN_SITE_BP (walkOn.ts, where the fetch's floor reads it too): the
   longest site, in reference bases, a pass still owns. */
export { OWN_SITE_BP };

export { layOut };

/* ══════════════════════════════════════════════════════════════════════════
   One walk placed on the reference: the rule the linear view draws by.

   PLAN-rows.md in eg3/claude-memory (2026-11-03). A walk is one fragment
   of a haplotype's path as the GBWT lists it: a linear stretch of the
   haplotype's own sequence, step by step, each step a node read on the
   reference's strand or the other. It is placed by one pass over its
   steps with one pointer `p` into the band's reference walk - the next
   reference step not yet placed - and a list of steps still pending:

   1. A step whose node the reference walk reads at or after `p`, on the
      reference's strand, is an anchor: drawn plain at that place. First
      the bubble closes: the reference from `p` to the anchor is its
      reference side, the pending steps' bases its haplotype side (rule 3).
      Then `p` moves past the anchor and the pending list empties. Where
      the reference reads the node more than once, the first place at or
      after `p`.
   2. Such a step on the other strand starts an inverted run: it and the
      steps after it, as long as every step among them that the reference
      reads at or after `p` is on the other strand and earlier along the
      reference than the one before it; steps the reference does not read
      may lie between. The run covers the reference from its last node to
      its first, drawn arrowed: read on the other strand. Inside it, the
      run's steps read back to front with every strand flipped are a
      forward walk over that reference, placed by rules 1 and 3 (no run
      inside a run: such a step is pending). Then `p` moves past the run's
      first node.
   3. A step that reads a reference node at or behind where the pass has
      reached (the first base of the node it last anchored, or of its last
      run's first node), on either strand, in the band or off it, ends the
      pass: it and the steps after it are a further pass, a row of their
      own (`tail`), and the end is a jump (2026-12-04, the user's "Pass +
      small mark": copies are always passes, never insertion marks; until
      then such a step was pending, and a copy closing ahead was a mark
      while one closing past the band's edge was a row). A step of an
      inverted run that goes on down behind it ends the run, and the pass,
      the same way. A node the reference reads off the band ahead is passed
      over: the pass has reached it, and rule 4 closes the site there.
      Every other step is pending: a node the reference does not read (so
      only such nodes are ever a site's own side). Its
      bases, as the haplotype reads them, are the haplotype's own at the
      next anchor, where gbz-base's rule (alignment.ts: alignDiverging,
      placeClosed) says what the bubble is: a deletion (white), an
      insertion (a mark, taking no room), a substitution (letters), a
      deletion-insertion (letters on hatching, the surplus a mark or a
      white). A part's card names each node it holds and, for a node the
      reference reads elsewhere, where.
   4. The head and the tail, pending steps with no anchor to close on,
      from the junction outward: the first node the reference reads beyond
      the band on that side closes a site the band's edge cuts, and the row
      covers the reference to that edge: with no steps before it a deletion
      running out of the band (OutOfBand: white to the band's edge), with
      steps a bubble whose reference side runs out of the band (`cut`),
      classed by rule C on the two sides' lengths (until 2026-12-04 the
      steps were a mark beside that white: an insertion and a deletion where
      the band holding both anchors draws one deletion-insertion);
      a node past the band read on the other strand from a forward anchor
      starts an inverted run there, and closes the site at the run's lowest
      node (on the left, highest), followed as far as the walk holds it, as
      rule 2 does in a band holding the run (2026-12-04; until then a "turn"
      that covered nothing); at the end of a pass a further pass follows
      (rule 3), a jump (the steps before it a mark, and the card says where
      it goes on). Where linearModel.ts joined two walks of a path the fetch
      cut, nothing past the cut is read as this end's, but a run is followed
      across it as the pointer follows it;
      none an open end (OpenEnd: missing data, a cap at the junction).
   5. A walk with no anchor and no inverted run spans the band when it has
      a node the reference reads before the band at one end and one after
      at the other (a white over the band with both sizes); any other such
      walk draws no row.

   What the pointer changes against gbz-base, which anchors by a weighted
   longest common subsequence: the pointer anchors every shared node it
   meets in order. The two agree wherever the walk reads the reference's
   nodes in order, which is nearly always (testing/tools/checkBrowser.ts).
   ══════════════════════════════════════════════════════════════════════════ */

/** One step of a walk, in the haplotype's own coordinates. */
export interface RowStep {
  node: string;
  start: number;
  end: number;
  reverse: boolean;
}

/** The band's reference walk as the rule reads it. */
export interface RefAxis {
  steps: Step[];
  /** Absolute reference coordinate of each step's first base, and one
      more for the end. */
  pos: number[];
  /** Node id -> every index of the walk that reads it, ascending. */
  indexes: Map<string, number[]>;
  /** Node id -> where the reference reads it outside the band. */
  elsewhere: Record<string, number>;
  /** The reference's steps past the walk's ends, where the fetch read them
      (subgraph.ts referenceBeyond): `before` ends at the first step's
      place, `after` starts at the end; `from` is the first step's place. */
  beyond?: { before?: { from: number; steps: Step[] }; after?: { from: number; steps: Step[] } };
}

export type PartKind = Part["kind"];

/** A part of a row placed on the axis, in absolute reference bases. */
export interface PlacedPart {
  kind: PartKind;
  ref: number;
  /** Reference bases it covers; for a mark, its inserted bases. */
  len: number;
  /** The haplotype's bases it holds, as drawn, on the reference's strand. */
  seq?: string;
  /** Where those bases are in the haplotype's own coordinates, lowest
      first, and whether they run backwards there. */
  own?: { from: number; to: number; reverse: boolean };
  /** The nodes whose bases it holds, in the order the walk reads them. */
  nodes: string[];
  /** The bubble it came from, as an index into the row's bubbles; null
      for an anchor, a mark at an end, a span. */
  bubble: number | null;
  /** Inside an inverted run: drawn arrowed. */
  inverted?: boolean;
  /** A white standing for reference that runs out of the band at both
      ends (a span): the reference from `refFrom` to `refTo`, which the
      haplotype has `instead` bases of its own in place of. */
  span?: { refFrom: number; refTo: number; instead: number };
  /** A mark at an end before the walk turns back. */
  jump?: Jump;
  /** A mark at an insertion site with two or more versions among the
      haplotypes in the band: rule D (nestedMarks.ts). */
  nested?: NestedMark;
  /** The multiallelic or nested site the part is inside, where it differs
      from the reference there: the site's key and kind (nestedMarks.ts
      addSiteParts). The bar gives it a bullet with no number. */
  inSite?: { key: string; kind: SiteMarkKind };
  /** The copies stretch the part is inside, by its key (copyStretch.ts
      CopySpan), where the tool's check is on and the part is a change
      there. Set on the model as drawn (copiesOver), never on the fetch's. */
  inCopies?: string;
  /** An inversion found from bases, not from the walk's strand: the block
      of a same-length change whose bases are the reference's reverse
      complement, and the plain part inside it (baseNames.ts, HGVS). The
      walk reads its own nodes forward here: zoomed out its bases are not
      counted as read on the other strand. Set on the model as drawn
      (namesOver), never on the fetch's. */
  byBases?: true;
}

/** A bubble as the cards read it: what gbz-base's rule made of it. */
export interface RowBubble {
  cls: BrowserClass;
  /** Its reference side, absolute, and its two sides' bases. */
  refAt: number;
  refLen: number;
  hapSeq: string;
  refSeq: string;
  /** gbz-base's alignment of the two sides; null for an inverted run. */
  aligned: Aligned | null;
  /** The steps of the walk in it, [from, to). */
  steps: [number, number];
  /** Inside an inverted run: its bases are taken on the flipped strand. */
  inverted: boolean;
  /** An inverted run: the bubbles inside it, as indexes. */
  inside?: number[];
  /** An inversion found from bases (baseNames.ts): the walk reads its own
      nodes forward here, and their bases are the reference's reverse
      complement. A piece of the site `within` gives. */
  byBases?: true;
  /** A piece of a site the graph's edges cut (alignment.ts edgeCuts): the
      whole site between its two anchors, which rule D's sites are (its
      place, its length, and the walk's steps in it as `steps` gives
      them). The bubble itself is the piece. */
  within?: { refAt: number; refLen: number; steps: [number, number] };
  /** A site cut by the band's edge (rule 4): its anchor after, or before,
      is a node the reference reads past the band. Its reference side runs
      out of the band as this says, and `refSeq` holds only what the band
      fetched of it. */
  cut?: OutOfBand;
  /** A site over the whole band with no anchor in it (a walk the fetch's
      floor found, subgraph.ts floorWalks): the walk's own coordinate at its
      anchor after, which a band holding that anchor reads off it. */
  ownAfter?: number;
}

/** Where a walk's end turns back along the reference: the walk goes on
    at a node the reference reads behind the junction. `to` is where the
    walk is there: where it reaches the node (its end, going on); where it
    left it (its start, coming from). */
export interface Jump {
  side: "left" | "right";
  ref: number;
  to: number;
  reverse: boolean;
  /** This end is where the walk came from. */
  before: boolean;
}

/** A deletion whose far end is outside the band: the haplotype leaves the
    reference at `ref` for a node the reference reads at `refTo` (to the
    right) or arrives at `ref` from one it reads ending at `refFrom`. */
export interface OutOfBand {
  side: "left" | "right";
  ref: number;
  bp: number;
  refFrom: number;
  refTo: number;
  /** The node outside the band it goes to or comes from. */
  node: string;
  /** The haplotype's own coordinate at the junction. */
  own: number;
  /** The walk comes to that node on the other strand, or not from an
      anchor: the stretch is where a reverse reading starts past the band,
      not a site of the walk's own level, and covers nothing (rowsShown.ts). */
  turns?: true;
}

/** Where a row stops short of the reference with nothing after it: the
    walk leaves the reference at the junction and, in the graph, never
    comes back. Not an allele: missing data. */
export interface OpenEnd {
  side: "left" | "right";
  ref: number;
  /** The reference node the walk leaves the reference by. */
  from: string;
  /** The run's first node, the one the walk goes into. */
  into: { id: string; reverse: boolean } | null;
  bases: number;
  nodes: string[];
  own: { from: number; to: number; reverse: boolean };
  /** Which end of the walk, in its own direction, the run is at. */
  at: "start" | "end";
  /** Why the fetch stopped following it (walkOn.ts). */
  stop?: JsonStop;
}

export interface RowPlacement {
  /** The reference the row covers, lowest first; null for a span. */
  anchored: [number, number] | null;
  /** The walk's steps from the first that reads reference the pass has
      passed (rule 3, pointer.ts `rest`): the model lays these out as a
      further row of the haplotype (PLAN-rows.md 7). */
  tail?: RowStep[];
  spanning: boolean;
  parts: PlacedPart[];
  bubbles: RowBubble[];
  outOfBand: OutOfBand[];
  openEnds: OpenEnd[];
  jumps: Jump[];
}

/* ── A walk placed ───────────────────────────────────────────────────── */

/* The pointer's pass itself is getRemoteData/gbz/pointer.ts (layOut),
   shared with the worker, which tallies rule D's versions from the same
   bubbles the rows are drawn from. */

/**
 * Rule C on a site: its two sides' matching ends trimmed (alignDiverging)
 * for a site of at most OWN_SITE_BP, whose reference side every band holding
 * an anchor of it reads whole (subgraph.ts referenceBeyond); a longer one, or
 * one whose reference side was not read, classed by its two lengths, nothing
 * trimmed. So a size the user reads is the same at every zoom (2026-12-04:
 * NA18508#1's 54 kb site at 38,977,794 was +37,290 from a 2.5 kb view, whose
 * fetch did not read its far end, and +37,289 from a 25 kb view, which
 * trimmed one matching base there).
 */
const ruleC = (hapSeq: string, refSeq: string | null, refLen: number): Aligned =>
  refSeq !== null && refLen <= OWN_SITE_BP ? alignDiverging(hapSeq, refSeq) : alignLengths(hapSeq.length, refLen);

const reachedAt = (at: number, s: RowStep) => (s.reverse ? at + (s.end - s.start) : at);
const leftAt = (at: number, s: RowStep) => (s.reverse ? at : at + (s.end - s.start));

/**
 * A walk placed on the reference by the rule above. `origin` and `end`
 * are the band's; `ends` is why the fetch stopped following each end
 * short of the reference, in the walk's own direction (walkOn.ts).
 */
export function placeRow(
  graph: Graph,
  axis: RefAxis,
  steps: RowStep[],
  origin: number,
  end: number,
  ends?: { head?: JsonStop; tail?: JsonStop },
): RowPlacement {
  const parts: PlacedPart[] = [];
  const bubbles: RowBubble[] = [];
  const outOfBand: OutOfBand[] = [];
  const openEnds: OpenEnd[] = [];
  const jumps: Jump[] = [];
  let tail: RowStep[] | undefined;
  const lenOf = (s: RowStep) => s.end - s.start;
  const seqOf = (s: RowStep) => stepSeq(graph, { id: s.node, reverse: s.reverse });
  /* Where a list joins two walks of one path the fetch cut (linearModel.ts),
     the second's first step does not start where the step before ends in
     the haplotype's own coordinates: the stretch between was not fetched. */
  const placeOf = new Map<RowStep, number>(steps.map((s, i) => [s, i]));
  const cutBefore = (s: RowStep): boolean => {
    const i = placeOf.get(s) ?? 0;
    return i > 0 && steps[i - 1].end !== s.start;
  };
  /** Where the reference reads a node, anywhere: on the band's walk (its
      first base there) or outside the band. */
  const positionOf = (id: string): number | undefined => {
    const here = axis.indexes.get(id);
    return here ? axis.pos[here[0]] : axis.elsewhere[id];
  };
  /* The pointer reads the nodes off the band by where the reference reads
     them (referenceAt, exact: walkOn.ts referenceRead), so a step back onto
     reference the pass has passed ends it (pointer.ts, 2026-12-04). */
  const pointerAxis = { ...axis, outside: (id: string) => axis.elsewhere[id] };
  const laid = layOut(pointerAxis, steps, 0, axis.steps.length, true);


  /* The own coordinates of a range [a, b) of bases along a list of steps
     read in order, or, inside an inverted run, back to front. */
  const ownRange = (list: RowStep[], a: number, b: number, flipped: boolean) => {
    if (!list.length) return { from: 0, to: 0, reverse: flipped };
    if (!flipped) return { from: list[0].start + a, to: list[0].start + b, reverse: false };
    /* Flipped, the list runs back to front (flipRun keeps each step's own
       start and end): its first step is the highest, and the flipped bases
       begin at its end. */
    const last = list[0].end;
    return { from: last - b, to: last - a, reverse: true };
  };
  /* The nodes whose bases fall in [a, b) of the bases along `list`. */
  const nodesIn = (list: RowStep[], a: number, b: number): string[] => {
    const out: string[] = [];
    let at = 0;
    for (const s of list) {
      const len = lenOf(s);
      if (at < b && at + len > a) out.push(s.node);
      at += len;
    }
    return out;
  };
  /* A step's place in the walk, -1 for one that is not the walk's own (a
     flipped copy inside an inverted run): from a table of the walk's steps,
     the first place of each, made when first asked - every bubble asks for
     each of its steps, and the walk was searched for every one of them
     (2026-12-15). The walk's list is not changed while it is placed. */
  let stepAt: Map<RowStep, number> | null = null;
  const indexOf = (s: RowStep): number => {
    if (!stepAt) {
      stepAt = new Map();
      for (let i = 0; i < steps.length; i++) if (!stepAt.has(steps[i])) stepAt.set(steps[i], i);
    }
    return stepAt.get(s) ?? -1;
  };

  /* A bubble: the pending steps' bases, as the haplotype reads them on
     the strand the bubble is placed on, against the reference from p to
     k; gbz-base's rule says what it is. `list` is the pending steps in the
     order they are read on that strand. */
  const bubble = (list: RowStep[], refIdx: [number, number], flipped: boolean): void => {
    const hapSeq = list.map(seqOf).join("");
    let refSeq = "";
    for (let k = refIdx[0]; k < refIdx[1]; k++) refSeq += stepSeq(graph, axis.steps[k]);
    if (!hapSeq.length && !refSeq.length) return;
    /* Cut first where the graph's edges place its own nodes (placePieces),
       then gbz-base's rule on each piece. */
    if (placePieces(list, axis.steps.slice(refIdx[0], refIdx[1]), axis.pos[refIdx[0]], flipped)) return;
    placeBubble(list, hapSeq, axis.pos[refIdx[0]], refSeq.length, refSeq, ruleC(hapSeq, refSeq, refSeq.length), flipped);
  };
  /* A site whose reference side is held whole (`refSteps`, from `refAt`),
     cut where the graph's edges place the walk's own nodes against the
     reference's (alignment.ts edgeCuts; PLAN-rule-c-edges.md): each piece a
     bubble of its own, by rule C, all naming the whole site (`within`).
     False where the edges cut nothing, and for a site rule C classes by its
     lengths alone (over OWN_SITE_BP): the caller places it as one bubble.
     The same for a site inside the band, one the band's edge cuts and one
     over the whole band, so every band draws a site alike. `first` is
     given to the first piece placed (the band's edge, for the tube). */
  const placePieces = (list: RowStep[], refSteps: Step[], refAt: number, flipped: boolean, first?: OutOfBand, ownAfter?: number): boolean => {
    const lens = refSteps.map((s) => (graph.seq.get(s.id) ?? "").length);
    const refLen = lens.reduce((sum, len) => sum + len, 0);
    if (refLen > OWN_SITE_BP) return false;
    const cuts = edgeCuts(
      graph.next,
      list.map((s) => ({ id: s.node, reverse: s.reverse })),
      refSteps,
    );
    if (!cuts.length) return false;
    const idx = list.map(indexOf).filter((i) => i >= 0);
    const within: RowBubble["within"] = { refAt, refLen, steps: idx.length ? [Math.min(...idx), Math.max(...idx) + 1] : [0, 0] };
    let i0 = 0;
    let j0 = 0;
    let at = refAt;
    let placed = 0;
    for (const [i, j] of [...cuts, [list.length, refSteps.length] as [number, number]]) {
      const piece = list.slice(i0, i);
      const pieceHap = piece.map(seqOf).join("");
      let pieceRef = "";
      for (let k = j0; k < j; k++) pieceRef += stepSeq(graph, refSteps[k]);
      if (pieceHap.length || pieceRef.length) {
        placeBubble(piece, pieceHap, at, pieceRef.length, pieceRef, ruleC(pieceHap, pieceRef, pieceRef.length), flipped, placed === 0 ? first : undefined, within);
        if (ownAfter !== undefined) bubbles[bubbles.length - 1].ownAfter = ownAfter;
        placed += 1;
      }
      at += pieceRef.length;
      i0 = i;
      j0 = j;
    }
    return true;
  };
  /* A bubble, its sides and their alignment known: recorded, and placed by
     rule C. */
  const placeBubble = (list: RowStep[], hapSeq: string, refAt: number, refLen: number, refSeq: string, aligned: Aligned, flipped: boolean, cut?: OutOfBand, within?: RowBubble["within"]): void => {
    const index = bubbles.length;
    /* The steps' indexes in the walk, lowest first. */
    const idx = list.map(indexOf).filter((i) => i >= 0);
    bubbles.push({
      cls: aligned.cls,
      refAt,
      refLen,
      hapSeq,
      refSeq,
      aligned,
      steps: idx.length ? [Math.min(...idx), Math.max(...idx) + 1] : [0, 0],
      inverted: flipped,
      ...(cut ? { cut } : {}),
      ...(within ? { within } : {}),
    });
    for (const part of placeClosed(aligned, 0, hapSeq)) {
      const placed: PlacedPart = {
        kind: part.kind,
        ref: refAt + part.ref,
        len: part.len,
        ...("seq" in part ? { seq: part.seq } : {}),
        ...(part.hap ? { own: ownRange(list, part.hap[0], part.hap[1], flipped) } : {}),
        nodes: part.hap ? nodesIn(list, part.hap[0], part.hap[1]) : [],
        bubble: index,
        ...(flipped ? { inverted: true } : {}),
      };
      parts.push(placed);
    }
  };
  const anchor = (step: RowStep, k: number, flipped: boolean) => {
    parts.push({
      kind: "match",
      ref: axis.pos[k],
      len: axis.pos[k + 1] - axis.pos[k],
      own: { from: step.start, to: step.end, reverse: flipped },
      nodes: [step.node],
      bubble: null,
      ...(flipped ? { inverted: true } : {}),
    });
  };
  for (const piece of laid.pieces) {
    if (piece.kind === "anchor") anchor(piece.step, piece.k, false);
    else if (piece.kind === "bubble") bubble(piece.pending, piece.ref, false);
    else {
      const from = axis.pos[piece.ref[0]];
      const to = axis.pos[piece.ref[1]];
      const run = piece.steps;
      /* The run read back to front on the other strand is a forward walk
         over the reference it covers: placed by the same rule. */
      const flipped: RowStep[] = flipRun(run);
      const index = bubbles.length;
      const idx = run.map(indexOf);
      bubbles.push({
        cls: "inversion",
        refAt: from,
        refLen: to - from,
        hapSeq: flipped.map(seqOf).join(""),
        refSeq: axis.steps.slice(piece.ref[0], piece.ref[1]).map((s) => stepSeq(graph, s)).join(""),
        aligned: null,
        steps: [Math.min(...idx), Math.max(...idx) + 1],
        inverted: false,
        inside: [],
      });
      parts.push({
        kind: "inverted",
        ref: from,
        len: to - from,
        seq: bubbles[index].hapSeq,
        own: { from: run[0].start, to: run[run.length - 1].end, reverse: true },
        nodes: run.map((s) => s.node),
        bubble: index,
      });
      const inner = layOut(pointerAxis, flipped, piece.ref[0], piece.ref[1], false);
      const before = bubbles.length;
      for (const one of inner.pieces) {
        if (one.kind === "anchor") anchor(one.step, one.k, true);
        else if (one.kind === "bubble") bubble(one.pending, one.ref, true);
      }
      bubbles[index].inside = bubbles.slice(before).map((_, n) => before + n);
      /* Inner bubbles' steps, by the walk's own indexes rather than the
         flipped list's. */
      for (let b = before; b < bubbles.length; b++) {
        const [a, z] = bubbles[b].steps;
        const own = flipped.slice(a, z).map((s) => run.indexOf(run.find((r) => r.start === s.start)!) + idx[0]);
        if (own.length) bubbles[b].steps = [Math.min(...own), Math.max(...own) + 1];
      }
    }
  }

  /* The reference's bases over [from, to): the band's walk and what the
     fetch read past its ends, whole nodes, or null where they do not cover
     it all. */
  const referenceStepsOver = (from: number, to: number): Step[] | null => {
    const runs: Array<{ from: number; steps: Step[] }> = [
      ...(axis.beyond?.before ? [axis.beyond.before] : []),
      { from: axis.pos[0], steps: axis.steps },
      ...(axis.beyond?.after ? [axis.beyond.after] : []),
    ];
    const out: Step[] = [];
    let at = from;
    for (const run of runs) {
      let place = run.from;
      for (const step of run.steps) {
        const len = (graph.seq.get(step.id) ?? "").length;
        if (place === at && at < to) {
          out.push(step);
          at += len;
        }
        place += len;
      }
    }
    return at === to ? out : null;
  };
  const referenceOver = (from: number, to: number): string | null => {
    const over = referenceStepsOver(from, to);
    return over ? over.map((step) => stepSeq(graph, step)).join("") : null;
  };

  if (!laid.pieces.length) {
    /* Spanning: nodes the reference reads before and after the band,
       none placed in it. */
    let left = -1;
    let leftEnd = -Infinity;
    let right = -1;
    let rightAt = Infinity;
    /* Of this pass's steps only: a further pass is laid out on its own. */
    const passSteps = laid.rest ? steps.slice(0, steps.length - laid.rest.length) : steps;
    const further = laid.rest ? { tail: laid.rest } : {};
    /* Not across a cut of the fetch: what lies between was not read. */
    if (passSteps.some((s, k) => k > 0 && cutBefore(s))) return { anchored: null, spanning: false, parts, bubbles, outOfBand, openEnds, jumps, ...further };
    passSteps.forEach((s, k) => {
      const at = axis.elsewhere[s.node];
      if (at === undefined) return;
      if (at + lenOf(s) <= origin && at + lenOf(s) > leftEnd) {
        leftEnd = at + lenOf(s);
        left = k;
      } else if (at >= end && at < rightAt) {
        rightAt = at;
        right = k;
      }
    });
    if (left < 0 || right < 0) return { anchored: null, spanning: false, parts, bubbles, outOfBand, openEnds, jumps, ...further };
    /* A site of at most OWN_SITE_BP over the whole band, read forward: placed
       as the band holding one of its anchors places it (rule 4 and rule C on
       the whole reference side, read past the band by the fetch), not as a
       white across the band - so every band draws it alike, the narrow one
       inside it too (subgraph.ts floorWalks, 2026-12-04). */
    if (left < right && rightAt - leftEnd <= OWN_SITE_BP && !steps[left].reverse && !steps[right].reverse) {
      const whole = referenceOver(leftEnd, rightAt);
      if (whole !== null) {
        const between = steps.slice(left + 1, right);
        const hapSeq = between.map(seqOf).join("");
        /* Cut by the graph's edges as a band holding its anchors cuts it. */
        if (!placePieces(between, referenceStepsOver(leftEnd, rightAt) ?? [], leftEnd, false, undefined, steps[right].start)) {
          placeBubble(between, hapSeq, leftEnd, rightAt - leftEnd, whole, ruleC(hapSeq, whole, rightAt - leftEnd), false);
          bubbles[bubbles.length - 1].ownAfter = steps[right].start;
        }
        return { anchored: null, spanning: true, parts, bubbles, outOfBand, openEnds, jumps, ...further };
      }
    }
    const lo = Math.min(left, right);
    const hi = Math.max(left, right);
    let instead = 0;
    for (let k = lo + 1; k < hi; k++) instead += lenOf(steps[k]);
    parts.push({
      kind: "white",
      ref: origin,
      len: end - origin,
      own: { from: steps[lo].end, to: steps[hi].start, reverse: false },
      nodes: [],
      bubble: null,
      span: { refFrom: leftEnd, refTo: rightAt, instead },
    });
    return { anchored: null, spanning: true, parts, bubbles, outOfBand, openEnds, jumps, ...further };
  }

  /* The head and the tail: pending steps with no anchor to close on. */
  const lows = laid.pieces.flatMap((piece) => (piece.kind === "anchor" ? [piece.k] : piece.kind === "inverted" ? [piece.ref[0]] : []));
  const highs = laid.pieces.flatMap((piece) => (piece.kind === "anchor" ? [piece.k + 1] : piece.kind === "inverted" ? [piece.ref[1]] : []));
  const lowK = Math.min(...lows);
  const highK = Math.max(...highs);
  const anchoredFrom = axis.pos[lowK];
  const anchoredTo = axis.pos[highK];
  /* The reference the row covers: from its first anchor to its last, and on
     to the band's edge where a site cut by it closes past the band. */
  let reachFrom = anchoredFrom;
  let reachTo = anchoredTo;
  const endRun = (whole: RowStep[], side: "left" | "right") => {
    /* From the junction outward as far as the walk was fetched in one
       piece: where two walks of the path were joined (linearModel.ts), the
       stretch between was not fetched, and nothing past it is read as this
       end's - it is the other walk's, as when the two were apart. */
    let away = side === "right" ? whole : [...whole].reverse();
    if (away.length) {
      const neighbour = side === "right" ? null : steps[(placeOf.get(away[0]) ?? -2) + 1];
      if (side === "right" ? cutBefore(away[0]) : neighbour && cutBefore(neighbour)) away = [];
      for (let j = 1; j < away.length; j++) {
        if (side === "right" ? cutBefore(away[j]) : cutBefore(away[j - 1])) {
          away = away.slice(0, j);
          break;
        }
      }
    }
    if (!away.length) return;
    const run = side === "right" ? away : [...away].reverse();
    const junction = side === "left" ? anchoredFrom : anchoredTo;
    const mark = (count: number, jump?: Jump) => {
      const taken = away.slice(0, count);
      const bases = taken.reduce((n, s) => n + lenOf(s), 0);
      if (bases <= 0) return;
      const list = side === "right" ? taken : [...taken].reverse();
      parts.push({
        kind: "mark",
        ref: junction,
        len: bases,
        seq: list.map(seqOf).join(""),
        own: { from: list[0].start, to: list[list.length - 1].end, reverse: false },
        nodes: list.map((s) => s.node),
        bubble: null,
        ...(jump ? { jump } : {}),
      });
    };
    const out = away.findIndex((s) => positionOf(s.node) !== undefined);
    if (out >= 0) {
      const s = away[out];
      const at = positionOf(s.node)!;
      let far = side === "right" ? at : at + lenOf(s);
      const ahead = side === "right" ? far >= junction : far <= junction;
      if (ahead) {
        const edge = side === "right" ? laid.pieces[laid.pieces.length - 1] : laid.pieces[0];
        let level = edge.kind === "anchor" && s.reverse === edge.step.reverse;
        /* The node past the band read on the other strand from a forward
           anchor starts an inverted run there (pointer.ts): a band holding the
           run closes the steps before it as a site whose anchor after is the
           run's lowest node (rule 2), so this does too - the run's reads past
           the band followed down (on the left, up) as far as the walk holds
           them - and the site is at the walk's own level (2026-12-04: a band
           whose edge fell short of the run's lowest node drew the same bases
           as a mark with no site, the next band as a site). */
        if (!level && edge.kind === "anchor") {
          /* The run is followed across a cut of the fetch, as the pointer
             follows it; only the site's own bases stop there. */
          const runAway = side === "right" ? whole : [...whole].reverse();
          let edgeAt = at;
          for (let j = runAway.indexOf(s) + 1; j < runAway.length; j++) {
            const next = positionOf(runAway[j].node);
            if (next === undefined) continue;
            /* Down the run, and not behind the junction: a step there starts a further pass. */
            if (runAway[j].reverse !== s.reverse || (side === "right" ? next >= edgeAt || next < junction : next <= edgeAt || next + lenOf(runAway[j]) > junction)) break;
            edgeAt = next;
            far = side === "right" ? next : next + lenOf(runAway[j]);
          }
          level = true;
        }
        const bp = Math.abs(far - junction);
        const white: OutOfBand | null =
          bp > 0
            ? {
                side,
                ref: junction,
                bp,
                refFrom: side === "right" ? junction : far,
                refTo: side === "right" ? far : junction,
                node: s.node,
                own: side === "right" ? away[0].start : away[0].end,
                ...(level ? {} : { turns: true as const }),
              }
            : null;
        /* The band's edge cuts a site here: its anchor before (after, on the
           left) is the row's anchor at the junction, its anchor after the
           node `s`, which the reference reads past the band - on the strand
           it reads that anchor's node, as CHM13 reads every node. The walk's
           steps between are the site's haplotype side, the reference between
           its reference side. With bases between, the site is one bubble,
           classed by rule C on the two sides' lengths (the reference's bases
           past the band were not fetched): a deletion-insertion, drawn as a
           band holding both anchors draws it, not a mark and a white beside
           it. With none, it is the deletion running out of the band. */
        const closed = !!white && level;
        /* The row's span runs to the band's edge for a site of at most
           OWN_SITE_BP, the size the line's pieces count a site to (rowsShown.ts):
           the same in every band and at every zoom. */
        if (closed && bp <= OWN_SITE_BP) {
          if (side === "right") reachTo = end;
          else reachFrom = origin;
        }
        const between = side === "right" ? away.slice(0, out) : away.slice(0, out).reverse();
        const hapSeq = between.map(seqOf).join("");
        if (closed && white && hapSeq.length) {
          /* The reference side whole where the fetch read it past the band
             (subgraph.ts referenceBeyond): then the site is classed and
             placed by rule C exactly as the band holding both its anchors
             does it. Else what the band holds of it, and the class by the
             two lengths: no band holds such a site whole. */
          const whole = referenceOver(white.refFrom, white.refTo);
          /* Held whole, it is cut by the graph's edges as the band holding
             both its anchors cuts it. */
          if (whole !== null && placePieces(between, referenceStepsOver(white.refFrom, white.refTo) ?? [], white.refFrom, false, white)) return;
          let refSeq = whole ?? "";
          if (whole === null) for (let k = side === "right" ? highK : 0; k < (side === "right" ? axis.steps.length : lowK); k++) refSeq += stepSeq(graph, axis.steps[k]);
          placeBubble(between, hapSeq, white.refFrom, bp, refSeq, ruleC(hapSeq, whole, bp), false, white);
          return;
        }
        if (white) outOfBand.push(white);
        mark(out);
        return;
      }
      const jump: Jump = { side, ref: junction, to: side === "right" ? reachedAt(at, s) : leftAt(at, s), reverse: s.reverse, before: side === "left" };
      jumps.push(jump);
      mark(out, jump);
      return;
    }
    const bases = run.reduce((n, s) => n + lenOf(s), 0);
    if (bases <= 0) return;
    const first = away[0];
    const list = side === "right" ? run : run;
    openEnds.push({
      side,
      ref: junction,
      from: side === "right" ? axis.steps[highK - 1]?.id ?? "" : axis.steps[lowK]?.id ?? "",
      into: { id: first.node, reverse: first.reverse },
      bases,
      nodes: away.map((s) => s.node),
      own: { from: list[0].start, to: list[list.length - 1].end, reverse: false },
      at: side === "left" ? "start" : "end",
      ...(side === "left" ? (ends?.head ? { stop: ends.head } : {}) : ends?.tail ? { stop: ends.tail } : {}),
    });
  };
  endRun(laid.head, "left");
  if (laid.rest) {
    /* The walk goes on as a further pass (pointer.ts): the tail and the step
       that starts it are the end, a jump there and the tail's bases a mark
       with it. Where the tail first reads a node off the band ahead, that
       node closes the site as rule 4 says and there is no jump here: the pass
       goes on past the band and ends there, where a band holding it draws
       its end. Across a cut of the fetch (below) nothing is said either. */
    endRun([...laid.tail, laid.rest[0]], "right");
    tail = laid.rest;
  } else endRun(laid.tail, "right");
  parts.sort((a, b) => a.ref - b.ref || a.len - b.len);
  return { anchored: [reachFrom, reachTo], spanning: false, parts, bubbles, outOfBand, openEnds, jumps, ...(tail ? { tail } : {}) };
}
