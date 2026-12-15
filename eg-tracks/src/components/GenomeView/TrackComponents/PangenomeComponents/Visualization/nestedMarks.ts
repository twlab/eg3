import { reverseComplement } from "./alignment";
import type { Step } from "./alignment";
import { axisOf, siteReads, stepsBetween } from "../../../../../getRemoteData/gbz/pointer";
import type { Carriers, InnerSite, JunctionVersions } from "../../../../../getRemoteData/gbz/subgraph";
import { packedOf } from "../../../../../getRemoteData/gbz/tallyWire";
import type { LinearLane } from "./linearModel";
import type { RefAxis } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   Rule D: a nested allele inside a bubble (PLAN-nested.md in
   eg3/claude-memory, built on the rows 2026-11-03 for insertion sites;
   PLAN-bubble-sites.md, the same day, for any bubble; PLAN-merge.md, the
   same day, for the merge of overlapping sites; the pictures are
   diagrams/nested-on-rows.html, nested-bubbles.html, nested-merge.html).

   A site inside an insertion has no reference base, so every row carrying
   the insertion gets the same "+6" mark, and TTTTGT cannot be told from
   TTTCGT. Rule D is the row's own rule one level down. A site is a pair
   of anchors, the anchor before and the anchor after (the code's word:
   junction), that a walk reads with a bubble between: an insertion when
   the two are consecutive reference steps, a deletion or a
   deletion-insertion when they are not. The worker tallies what every
   haplotype in the band reads there (subgraph.ts, countCarriers, by the
   same pointer pass the rows are placed with): each version, the run of
   nodes between the two anchors on the reference's strand (nothing, for
   a deletion), with how many haplotypes read it; how many read straight
   across; and how many anchor other nodes over the stretch. Two or more
   versions make the site nested. The commonest version (most haplotypes;
   ties to fewer nodes, then the node list) stands where the reference
   would: the row's version is placed over it by the pointer, both
   bracketed by the site's two anchors, and each bubble between nodes the
   two share is classed by gbz-base's rule, as on the bar. So a chip in
   the label marks a base that differs from the commonest between shared
   nodes, which is what the graph states; two versions with no node in
   common are one deletion-insertion, nothing guessed.

   The merge: where pairs overlap on the reference and the stretch between
   the outer anchors is sealed in the graph (a snarl: every walk through
   it enters by the one anchor and leaves by the other), the worker
   tallies one merged site under the outer anchors, every walk's version
   its steps between the two, reference nodes included. On a row, the
   first bubble inside a merged site carries the merged reading; its other
   bubbles there carry none. The pairs inside that are sealed themselves
   are the site's sites inside, listed on the card as vg deconstruct lists
   nested snarls.

   Every haplotype in the band counts, through the worker's tally; the
   marks are worked out here once per model and drawn by barRaster.ts.
   ══════════════════════════════════════════════════════════════════════════ */

/** One version at a site, as the card lists it. */
export interface NestedVersion {
  /** The nodes, as handles on the reference's strand; "" for nothing. */
  key: string;
  nodes: Step[];
  bases: number;
  /** Its bases ("" for nothing); null when they are not in the band and
      too long to have been sent (VERSION_BASES_CAP). */
  seq: string | null;
  /** Haplotypes reading it. */
  count: number;
  commonest: boolean;
  /** The row's own. */
  mine: boolean;
  /** The row's own allele where the band's tally does not hold it: a
      haplotype is tallied once, and this row is a further pass of one whose
      counted pass reads another allele. Listed last, its count 0. */
  untallied?: boolean;
}

/** A sealed pair inside a merged site, as the card lists it. */
export interface InsideSite {
  key: string;
  /** Its reference stretch, absolute; refLen 0 at an insertion site. */
  refAt: number;
  refLen: number;
  versions: Array<{ seq: string | null; bases: number; count: number }>;
  straight: number;
  /** Readers of the merged site that do not read this pair's two anchors
      with a bubble between nor straight across it: they skip it. */
  skip: number;
}

/** What a site mark says (PLAN-site-marks.md, 2026-11-15): "nested" where the row differs
    inside a smaller sealed site of a merged site, drawn teal; else "multiallelic", two or more
    alleles here besides the reference's, drawn violet. Nested wins. */
export type SiteMarkKind = "nested" | "multiallelic";

/** What a nested mark shows. */
export interface NestedMark {
  /** "left>right" by the two anchors' node ids. */
  site: string;
  /** The site's first reference base (the base after the left anchor); at
      an insertion site, where the insertion goes in. With refLen, the
      stretch the site's lines bracket and its bullet is centred over. */
  refAt: number;
  /** Nested or multiallelic (SiteMarkKind), by what this row reads. */
  kind: SiteMarkKind;
  /** The site's own kind, the same for every row and as its lines and its
      count say it (SiteSpan.kind): nested where any allele holds a smaller
      sealed site. The bullet's colour (PLAN-site-bullets.md, round 2). */
  siteKind: SiteMarkKind;
  /** Every smaller sealed site the site's alleles hold, by its two nodes'
      ids: the card's violet nodes, whichever allele the row reads. */
  innerSites: Array<{ from: string; to: string }>;
  /** The row's own smaller sealed sites inside the merged site, where it differs: each pair's
      key and reference stretch. Empty unless nested. */
  nestedPairs: Array<{ key: string; refAt: number; refLen: number }>;
  /** Whether the site seals in the graph: a merged site always does; a single pair as the
      worker found it. */
  sealed: boolean;
  /** Step 2: the sealed sites inside the alleles that the row's own allele holds (the worker's
      `inner`), each with its readings as the card says them. */
  inner: Array<{ from: string; to: string; readings: Array<{ seq: string | null; bases: number; count: number }> }>;
  /** The reference between the anchors, in bases: 0 at an insertion site. */
  refLen: number;
  /** How many versions there are. */
  versions: number;
  /** The row's version's place among them, 1 the commonest. */
  rank: number;
  /** Haplotypes reading the row's version; of how many. */
  count: number;
  total: number;
  /** Reading straight across. */
  straight: number;
  /** Anchoring other nodes over the stretch. */
  others: number;
  list: NestedVersion[];
  /** The row's version's bases. */
  seq: string;
  /** What the mark's label says: the row's bases against the reference's
      between the anchors, "+6" or "−4"; nothing when they are as many. */
  label: string;
  /** A merged site: how many pairs it was made from, how many haplotypes
      anchor only one or neither outer anchor, and the sealed pairs
      inside. */
  merged?: { pairs: number; partial: number; inside: InsideSite[]; source: "band" | "chains" };
}

const handle = (s: Step) => `${s.id}${s.reverse ? "-" : "+"}`;
const versionKey = (steps: Step[]) => steps.map(handle).join(" ");

/** What a mark's label says (the user, 2026-11-10: "just have + or -
    comparing to ref in that bubble, nothing for same"): the row's bases
    against the reference's between the anchors, "+6", "−4", or nothing
    when they are as many. The spelled forms with chips on what differed
    from the commonest reading are gone. */
export const labelOf = (bases: number, refLen: number): string =>
  bases > refLen ? `+${(bases - refLen).toLocaleString("en-US")}` : bases < refLen ? `−${(refLen - bases).toLocaleString("en-US")}` : "";

/* ── The model's pass ───────────────────────────────────────────────── */

interface Tallied {
  key: string;
  /** Made when read: an allele that came packed keeps its nodes as a string
      until then (gbz/tallyWire.ts). */
  readonly nodes: Step[];
  /** How many nodes, known without making them. */
  size: number;
  bases: number;
  count: number;
}

type Reads = ReturnType<typeof siteReads<{ node: string; reverse: boolean }>>;

/**
 * Rule D over a model's lanes: every bubble that is a site (its bases
 * differ from the reference's between its anchors) gets its nested
 * reading each way of counting (`nested` on the bubble's first changed
 * part: the mark of an insertion, the white of a deletion, the letters of
 * the rest), where that way finds two or more versions. Inside a merged
 * site the row's first bubble carries the merged reading. `refSample` is
 * the reference sample, whose own walks count nowhere.
 */
export function addNestedMarks(lanes: LinearLane[], axis: RefAxis, seqOf: (s: Step) => string, carriers: Carriers | undefined, refSample: string): void {
  /* No tally yet - the rows are drawn before it arrives (siteTally.ts) - or
     one with no site of either kind: a mark is made only from a site of the
     tally (`mergedByPair`, `band` below), so there is none to make, and the
     pointer is not run over every row to find that out (2026-12-15). */
  if (!carriers?.versions && !carriers?.merged) return;
  const kAt = new Map<number, number>();
  axis.pos.forEach((at, k) => kAt.set(at, k));
  const siteKey = (k0: number, k1: number) => `${axis.steps[k0].id}>${axis.steps[k1].id}`;
  const onScreen = lanes.filter((lane) => !lane.isReference && lane.sample !== refSample && lane.rows.length);
  const pointerAxis = axisOf(axis.steps, axis.pos, (id) => axis.elsewhere[id]);

  /* What each lane on screen reads, row by row, by the same pass the
     worker tallies the band with. */
  const laneReads = new Map<string, Reads[]>();
  for (const lane of onScreen) laneReads.set(lane.key, lane.rows.map((row) => siteReads(pointerAxis, row.steps)));

  /* The merged sites by the pairs they hold, with their anchors' step
     indexes: the first place the reference reads the left node, and the
     first it reads the right node after it. */
  const mergedByPair = new Map<string, { key: string; k0: number; k1: number; site: NonNullable<Carriers["merged"]>[string] }>();
  for (const [key, site] of Object.entries(carriers?.merged ?? {})) {
    const [left, right] = key.split(">");
    /* From the axis's index of each node's places, which are in order (as
       siteSpansOf's `place`), not by searching the reference walk twice for
       every merged site. */
    const k0 = axis.indexes.get(left)?.[0] ?? -1;
    const k1 = k0 < 0 ? -1 : ((axis.indexes.get(right) ?? []).find((k) => k > k0) ?? -1);
    if (k0 < 0 || k1 < 0) continue;
    for (const pair of site.pairs) mergedByPair.set(pair, { key, k0, k1, site });
  }

  const bandOrder = (a: { count: number; size: number; key: string }, b: { count: number; size: number; key: string }) =>
    b.count - a.count || a.size - b.size || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0);
  const seqOfVersion = (nodes: Step[]): string | null => {
    let out = "";
    for (const s of nodes) {
      const bases = seqOf(s);
      if (!bases.length) return null;
      out += bases;
    }
    return out;
  };
  /** Step 2 (PLAN-site-marks.md): the worker's inner sites a row's allele holds: it reads the
      first node once, then the last once. */
  const heldInner = (nodes: Step[], list: InnerSite[] | undefined): NestedMark["inner"] => {
    if (!list?.length) return [];
    const at = new Map<string, number>();
    const twice = new Set<string>();
    const hand = (n: { id: string; reverse: boolean }) => `${n.id}${n.reverse ? "-" : "+"}`;
    nodes.forEach((n, i) => {
      const h = hand(n);
      if (at.has(h)) twice.add(h);
      else at.set(h, i);
    });
    const place = (n: { id: string; reverse: boolean }) => (twice.has(hand(n)) ? undefined : at.get(hand(n)));
    return list
      .filter((site) => {
        const a = place(site.from);
        const b = place(site.to);
        return a !== undefined && b !== undefined && a < b;
      })
      .map((site) => ({
        from: hand(site.from),
        to: hand(site.to),
        readings: site.readings.map((r) => lazySeq(r)),
      }));
  };
  /* An allele's bases, worked out when first read: a card reads them, the bar does not, and an
     allele that came packed has its nodes made only then. */
  const lazySeq = (v: { nodes: Step[]; bases: number; count: number }): { seq: string | null; bases: number; count: number } => {
    let seq: string | null | undefined;
    return {
      get seq() {
        if (seq === undefined) seq = seqOfVersion(v.nodes);
        return seq;
      },
      bases: v.bases,
      count: v.count,
    };
  };
  /* A site's alleles in the band's order, worked out once a site: every row
     that reads the site is given the same list, which nothing changes (`mark`
     makes its own from it). */
  const talliedKnown = new Map<JunctionVersions["versions"], Tallied[]>();
  const tallied = (versions: JunctionVersions["versions"]): Tallied[] => {
    let ranked = talliedKnown.get(versions);
    if (!ranked) {
      ranked = versions
        .map((v): Tallied => {
          /* The key and the size from the packed form where there is one: the same string and
             the same count as the nodes give. */
          const packed = packedOf(v);
          return {
            key: packed ? packed.key : versionKey(v.nodes),
            get nodes() {
              return v.nodes;
            },
            size: packed ? packed.size : v.nodes.length,
            bases: v.bases,
            count: v.count,
          };
        })
        .sort(bandOrder);
      talliedKnown.set(versions, ranked);
    }
    return ranked;
  };

  /* The pairs sealed on their own, in the tally's order, each with the
     places the reference reads its two nodes (the axis's index, in order)
     and how many haplotypes read a version of it; and, by a place on the
     reference walk, the pairs whose left node is read there. Made at the
     first merged site a row reads: once a model, not once for every merged
     site on every row (the speed-up of 2026-12-15: on MHC:4069195-4075985
     with nine haplotypes that search was 8 of the page's 9 seconds). */
  interface SealedPair {
    order: number;
    key: string;
    pair: JunctionVersions;
    rights: number[];
    own: number;
  }
  let sealedAt: Map<number, SealedPair[]> | null = null;
  const sealedPairsAt = (): Map<number, SealedPair[]> => {
    if (sealedAt) return sealedAt;
    sealedAt = new Map();
    let order = 0;
    for (const [key, pair] of Object.entries(carriers?.versions ?? {})) {
      order += 1;
      if (!pair.sealed) continue;
      const [left, right] = key.split(">");
      const one: SealedPair = { order, key, pair, rights: axis.indexes.get(right) ?? [], own: pair.versions.reduce((n, v) => n + v.count, 0) };
      for (const k of axis.indexes.get(left) ?? []) {
        const list = sealedAt.get(k);
        if (list) list.push(one);
        else sealedAt.set(k, [one]);
      }
    }
    return sealedAt;
  };
  /* A merged site's sealed pairs inside, in the order the card lists them,
     each with the place the reference reads its left node: the same for
     every row, so found once a merged site. */
  const insideKnown = new Map<string, Array<{ one: SealedPair; p0: number }>>();
  const insidePairs = (mergedKey: string, k0: number, k1: number): Array<{ one: SealedPair; p0: number }> => {
    const known = insideKnown.get(mergedKey);
    if (known) return known;
    const at = sealedPairsAt();
    const found: Array<{ one: SealedPair; p0: number }> = [];
    const met = new Set<SealedPair>();
    /* A pair is inside when the first place at or after k0 the reference
       reads its left node (p0) has, after it, a place it reads the right
       one (p1, the first) no later than k1. p1 is after p0, so p0 is before
       k1: every such pair is met going up the walk from k0, and the first
       place it is met at is its p0. */
    for (let k = k0; k < k1; k++) {
      const list = at.get(k);
      if (!list) continue;
      for (const one of list) {
        if (met.has(one)) continue;
        met.add(one);
        const p1 = one.rights.find((r) => r > k) ?? -1;
        if (p1 < 0 || p1 > k1) continue;
        found.push({ one, p0: k });
      }
    }
    /* The order they were listed in before - the tally's - and then, as
       before, by where on the reference and how long, ties as listed. */
    found.sort((a, b) => a.one.order - b.one.order);
    found.sort((a, b) => axis.pos[a.p0 + 1] - axis.pos[b.p0 + 1] || a.one.pair.refLen - b.one.pair.refLen);
    insideKnown.set(mergedKey, found);
    return found;
  };

  /** The sealed pairs inside a merged site, from the worker's pair
      tallies, with how many of the merged site's readers skip each. A list
      of its own for each mark, as before. */
  const insideOf = (mergedKey: string, k0: number, k1: number, readers: number): InsideSite[] =>
    insidePairs(mergedKey, k0, k1).map(({ one, p0 }) => ({
      key: one.key,
      refAt: axis.pos[p0 + 1],
      refLen: one.pair.refLen,
      versions: one.pair.versions.map((v) => lazySeq(v)),
      straight: one.pair.straight,
      skip: Math.max(0, readers - one.own - one.pair.straight),
    }));

  /** A merged site's own kind, as siteSpansOf says it. */
  const mergedKind = (key: string, site: NonNullable<Carriers["merged"]>[string]): SiteMarkKind =>
    site.inner?.length || site.pairs.some((pair) => pair !== key && !!carriers?.versions?.[pair]?.sealed) ? "nested" : "multiallelic";
  const innerSitesOf = (list: InnerSite[] | undefined): NestedMark["innerSites"] => (list ?? []).map((site) => ({ from: site.from.id, to: site.to.id }));

  const mark = (
    k0: number,
    k1: number,
    refLen: number,
    mine: string,
    ranked: Tallied[],
    straight: number,
    others: number,
    total: number,
    how: { kind: SiteMarkKind; siteKind: SiteMarkKind; nestedPairs: NestedMark["nestedPairs"]; sealed: boolean; inner: NestedMark["inner"]; innerSites: NestedMark["innerSites"] },
    /* The row's own steps between the anchors, on the reference's strand. */
    mineNodes: Step[],
    merged?: NestedMark["merged"],
  ): NestedMark | null => {
    /* Two or more alleles make the mark; a nested difference makes it too, its own being the
       alternative (no such case in the saved regions, 2026-11-15). */
    if (ranked.length < 2 && how.kind !== "nested") return null;
    /* Each allele's nodes and bases are made when read: the bar reads the row's own (below),
       a card the others. */
    const list: NestedVersion[] = ranked.map((v, i) => {
      let seq: string | null | undefined;
      return {
        key: v.key,
        get nodes() {
          return v.nodes;
        },
        bases: v.bases,
        get seq() {
          if (seq === undefined) seq = seqOfVersion(v.nodes);
          return seq;
        },
        count: v.count,
        commonest: i === 0,
        mine: v.key === mine,
      };
    });
    const inTally = list.length;
    const rank = list.findIndex((v) => v.mine) + 1;
    /* The row's allele is not in the tally (a haplotype is tallied once;
       this row is a further pass reading another allele): its bases are
       counted from its own steps, never taken as none, and it is listed
       last so the card can draw it (the review, 2026-12-06: an SNV drawn
       as a deletion). */
    if (!rank) {
      const seq = seqOfVersion(mineNodes);
      list.push({ key: mine, nodes: mineNodes, bases: mineNodes.reduce((n, s) => n + seqOf(s).length, 0), seq, count: 0, commonest: false, mine: true, untallied: true });
    }
    const own = list.find((v) => v.mine);
    const seq = own?.seq ?? "";
    const label = labelOf(own?.bases ?? 0, refLen);
    return {
      site: siteKey(k0, k1),
      refAt: axis.pos[k0 + 1],
      kind: how.kind,
      siteKind: how.siteKind,
      innerSites: how.innerSites,
      nestedPairs: how.nestedPairs,
      sealed: how.sealed,
      inner: how.inner,
      refLen,
      versions: inTally,
      rank,
      count: own?.count ?? 0,
      total,
      straight,
      others,
      list,
      seq,
      label,
      ...(merged ? { merged } : {}),
    };
  };

  for (const lane of onScreen) {
    lane.rows.forEach((row, n) => {
      const reads = laneReads.get(lane.key)![n];
      const mergedDone = new Set<string>();
      const piecesDone = new Set<string>();
      /* Each bubble's first changed part - the lowest on the reference, the
         earlier in the row of two at one place - found for all the row's
         bubbles in one pass over its parts, not one pass per bubble. */
      const firstChanged = new Map<number, (typeof row.parts)[number]>();
      for (const part of row.parts) {
        if (part.kind === "match" || typeof part.bubble !== "number") continue;
        const had = firstChanged.get(part.bubble);
        if (!had || part.ref < had.ref) firstChanged.set(part.bubble, part);
      }
      /* The row's bubbles by the pair of anchors each lies between: for
         each pair the first of them, with its place among the row's bubbles
         and its reference stretch. Made when the row first reads a merged
         site. */
      let rowPairs: Map<string, { at: number; refAt: number; refLen: number }> | null = null;
      const pairsOfRow = (): Map<string, { at: number; refAt: number; refLen: number }> => {
        if (rowPairs) return rowPairs;
        rowPairs = new Map();
        row.bubbles.forEach((other, at) => {
          if (other.cls === "inversion" || other.cls === "match") return;
          const span = other.within ?? other;
          const a = (kAt.get(span.refAt) ?? 0) - 1;
          const z = kAt.get(span.refAt + span.refLen);
          if (a < 0 || z === undefined || z >= axis.steps.length) return;
          const pair = siteKey(a, z);
          if (!rowPairs!.has(pair)) rowPairs!.set(pair, { at, refAt: span.refAt, refLen: span.refLen });
        });
        return rowPairs;
      };
      row.bubbles.forEach((bubble, b) => {
        if (bubble.cls === "inversion" || bubble.cls === "match") return;
        /* A piece of a site the graph's edges cut (rowAlign.ts `within`):
           the site is the whole stretch between its two anchors, and one
           piece of it carries its reading, the first with a changed part. */
        const whole = bubble.within ?? bubble;
        const k0 = (kAt.get(whole.refAt) ?? 0) - 1;
        const k1 = kAt.get(whole.refAt + whole.refLen);
        if (k0 < 0 || k1 === undefined || k1 >= axis.steps.length) return;
        /* The bubble's first changed part carries the reading. */
        const first = firstChanged.get(b);
        if (!first) return;
        const key = siteKey(k0, k1);
        if (bubble.within) {
          const id = `${key}@${bubble.within.steps[0]}:${bubble.within.steps[1]}:${bubble.inverted}`;
          if (piecesDone.has(id)) return;
          piecesDone.add(id);
        }

        /* Inside a merged site: the row's first bubble there carries the
           merged reading, its steps between the outer anchors. */
        const mg = mergedByPair.get(key);
        if (mg) {
          if (mergedDone.has(mg.key)) return;
          mergedDone.add(mg.key);
          const own = stepsBetween(reads, row.steps, mg.k0, mg.k1);
          if (!own) return;
          const between: Step[] = own.map((s) => ({ id: s.node, reverse: s.reverse }));
          const mine = versionKey(between);
          const bandList = tallied(mg.site.versions);
          const readers = mg.site.versions.reduce((t, v) => t + v.count, 0) + mg.site.straight;
          const inside = insideOf(mg.key, mg.k0, mg.k1, readers);
          /* Nested (PLAN-site-marks.md): the row's own bubbles inside the merged site that
             are pairs sealed on their own, other than its outer pair: each once, in the
             order the row has them. Looked up among the row's bubbles by their pair
             (`pairsOfRow`), not by going over all the row's bubbles for every merged site. */
          const ownPairs = pairsOfRow();
          const heldPairs: Array<{ at: number; key: string; refAt: number; refLen: number }> = [];
          const asked = new Set<string>();
          for (const pair of mg.site.pairs) {
            if (asked.has(pair)) continue;
            asked.add(pair);
            if (pair === mg.key || !carriers?.versions?.[pair]?.sealed) continue;
            const inRow = ownPairs.get(pair);
            if (inRow) heldPairs.push({ at: inRow.at, key: pair, refAt: inRow.refAt, refLen: inRow.refLen });
          }
          heldPairs.sort((p, q) => p.at - q.at);
          const nestedPairs: NestedMark["nestedPairs"] = heldPairs.map(({ key: pair, refAt, refLen }) => ({ key: pair, refAt, refLen }));
          /* Step 2: the sealed sites inside the merged site's alleles that this row's allele holds. */
          const held = heldInner(between, mg.site.inner);
          const how = {
            kind: (nestedPairs.length || held.length ? "nested" : "multiallelic") as SiteMarkKind,
            siteKind: mergedKind(mg.key, mg.site),
            nestedPairs,
            sealed: true,
            inner: held,
            innerSites: innerSitesOf(mg.site.inner),
          };
          const all = mark(mg.k0, mg.k1, mg.site.refLen, mine, bandList, mg.site.straight, 0, carriers?.versionTotal ?? carriers?.total ?? 0, how, between, {
            pairs: mg.site.pairs.length,
            partial: mg.site.partial,
            inside,
            source: mg.site.source ?? "band",
          });
          if (all) first.nested = all;
          return;
        }

        /* The row's steps between the two anchors, on the reference's
           strand, by the pointer's own reading, as the tally and the
           merged sites take them. A bubble read on the other strand (a
           whole reverse pass, or one inside an inverted run) has no steps
           of its own recorded (rowAlign.ts placeBubble gives [0, 0]), so
           its allele was taken as nothing and never matched the tally: an
           SNV drawn as a deletion (the review, 2026-12-06: 56 of the 59
           marks whose allele seemed missing from the tally). */
        const between = stepsBetween(reads, row.steps, k0, k1);
        let steps: Step[] = between
          ? between.map((s) => ({ id: s.node, reverse: s.reverse }))
          : row.steps.slice(whole.steps[0], whole.steps[1]).map((s) => ({ id: s.node, reverse: s.reverse }));
        if (!between && bubble.inverted) steps = [...steps].reverse().map((s) => ({ id: s.id, reverse: !s.reverse }));
        const mine = versionKey(steps);

        /* Every haplotype in the band: the worker's tally. */
        const band = carriers?.versions?.[key];
        const bandList: Tallied[] = tallied(band?.versions ?? []);
        const refLen = band?.refLen ?? whole.refLen;
        /* Step 2: the sealed sites inside this site's alleles that this row's allele holds. */
        const held = heldInner(steps, band?.inner);
        const all = band
          ? mark(
              k0,
              k1,
              refLen,
              mine,
              bandList,
              band.straight,
              band.others ?? 0,
              carriers?.versionTotal ?? carriers?.total ?? 0,
              {
                /* A single pair is nested only by step 2: no parent is known for it. */
                kind: held.length ? "nested" : "multiallelic",
                siteKind: band.inner?.length ? "nested" : "multiallelic",
                nestedPairs: [],
                sealed: !!band.sealed,
                inner: held,
                innerSites: innerSitesOf(band.inner),
              },
              steps,
            )
          : null;
        if (all) first.nested = all;
      });
    });
  }
}

/** How many of an anchor's bases a site's section takes in, at most. */
export const ANCHOR_SHOWN_BP = 5;

/** A site with more than one allele besides the reference's, or a smaller
    sealed site inside one of its alleles, as the view marks it whatever
    the rows read (PLAN-site-bullets.md, 2026-12-06): its reference
    stretch, for the thin lines down the rows and the count above the
    reference bar. */
export interface SiteSpan {
  /** "left>right" by the two anchors' node ids: a NestedMark's `site`. */
  key: string;
  refAt: number;
  /** 0 at an insertion site. */
  refLen: number;
  /** The anchors' bases the site's section takes in (the user, 2026-12-06:
      "I want the nested and multi to include the anchor sites"; asked how
      much, "a few bases at most"): the left anchor's last bases and the
      right anchor's first, at most ANCHOR_SHOWN_BP of each. */
  before: number;
  after: number;
  /** Nested where an allele holds a smaller sealed site, or a pair inside
      the merged site is sealed on its own; else multiallelic. */
  kind: SiteMarkKind;
  /** The alleles there, the reference's among them. */
  alleles: number;
}

/** Every site of the band the rows could carry a site mark at, by the
    same rule as addNestedMarks' `mark`: two or more alleles besides the
    reference's, or a nested difference. From the worker's tally alone, so
    it is the same list for every lane. */
export function siteSpansOf(axis: RefAxis, carriers: Carriers | undefined): SiteSpan[] {
  const out: SiteSpan[] = [];
  /* The first place the reference reads the left node, and the first it
     reads the right one after it. */
  const place = (key: string): [number, number] | null => {
    const [left, right] = key.split(">");
    const k0 = axis.indexes.get(left)?.[0] ?? -1;
    const k1 = k0 < 0 ? -1 : ((axis.indexes.get(right) ?? []).find((k) => k > k0) ?? -1);
    return k0 < 0 || k1 < 0 ? null : [k0, k1];
  };
  /* The anchors' bases next to the site, as its section shows them. */
  const shown = (k: number) => Math.min(ANCHOR_SHOWN_BP, Math.max(0, (axis.pos[k + 1] ?? axis.pos[k]) - axis.pos[k]));
  const inMerged = new Set<string>();
  for (const [key, site] of Object.entries(carriers?.merged ?? {})) {
    const at = place(key);
    /* A merged site whose anchors are not both on the axis marks nothing
       (addNestedMarks): its pairs are then marked one by one, and keep
       their own lines. */
    if (!at) continue;
    for (const pair of site.pairs) inMerged.add(pair);
    inMerged.add(key);
    const nested = !!site.inner?.length || site.pairs.some((pair) => pair !== key && !!carriers?.versions?.[pair]?.sealed);
    if (site.versions.length < 2 && !nested) continue;
    out.push({ key, refAt: axis.pos[at[0] + 1], refLen: site.refLen, before: shown(at[0]), after: shown(at[1]), kind: nested ? "nested" : "multiallelic", alleles: site.versions.length + 1 });
  }
  for (const [key, band] of Object.entries(carriers?.versions ?? {})) {
    if (inMerged.has(key)) continue;
    const at = place(key);
    if (!at) continue;
    const nested = !!band.inner?.length;
    if (band.versions.length < 2 && !nested) continue;
    out.push({ key, refAt: axis.pos[at[0] + 1], refLen: band.refLen, before: shown(at[0]), after: shown(at[1]), kind: nested ? "nested" : "multiallelic", alleles: band.versions.length + 1 });
  }
  return out.sort((a, b) => a.refAt - b.refAt || a.refLen - b.refLen);
}

/** A site's alleles as its card draws them with no row in mind: the card
    of the count above the reference bar (the user, 2026-12-06: "hovering
    the top part of multi or nested show the popup too"). From the band's
    tally alone, in the order the rows' cards list them: by haplotypes
    reading, then fewer nodes, then the nodes. */
export interface SiteReading {
  refLen: number;
  /** Haplotypes reading straight across: the reference's allele. */
  straight: number;
  /** A merged site's haplotypes that reach one anchor only. */
  partial: number;
  total: number;
  /** `who`: the haplotypes reading the allele, by name, where the band's
      tally lists them (subgraph.ts versionWho); `straightWho` those
      reading the reference's. */
  alleles: Array<{ readonly nodes: Step[]; count: number; who?: string[] }>;
  straightWho?: string[];
  /** The smaller sealed sites inside, by their two nodes' ids. */
  nested: Array<{ from: string; to: string }>;
}

export function siteReadingOf(carriers: Carriers | undefined, key: string): SiteReading | null {
  const merged = carriers?.merged?.[key];
  const band = merged ?? carriers?.versions?.[key];
  if (!band) return null;
  const names = carriers?.versionWho;
  const named = (who: number[] | undefined) => (who && names ? who.map((n) => names[n] ?? `#${n}`) : undefined);
  const alleles = band.versions
    .map((v) => {
      const packed = packedOf(v);
      const who = named(v.who);
      return {
        key: packed ? packed.key : versionKey(v.nodes),
        size: packed ? packed.size : v.nodes.length,
        count: v.count,
        ...(who ? { who } : {}),
        get nodes() {
          return v.nodes;
        },
      };
    })
    .sort((a, b) => b.count - a.count || a.size - b.size || (a.key < b.key ? -1 : a.key > b.key ? 1 : 0));
  const nested = [
    ...(band.inner ?? []).map((site) => ({ from: site.from.id, to: site.to.id })),
    ...(merged?.pairs ?? [])
      .filter((pair) => pair !== key && !!carriers?.versions?.[pair]?.sealed)
      .map((pair) => {
        const [from, to] = pair.split(">");
        return { from, to };
      }),
  ];
  const straightWho = named(band.straightWho);
  return { refLen: band.refLen, straight: band.straight, partial: merged?.partial ?? 0, total: carriers?.versionTotal ?? carriers?.total ?? 0, alleles, ...(straightWho ? { straightWho } : {}), nested };
}

/** Which site each changed part of a row is inside (PlacedPart.inSite):
    every part that differs from the reference within a site's stretch, an
    insertion at its edges included (it goes in after the left anchor or
    before the right one). The bar gives each a bullet (barRaster.ts; the
    user, 2026-12-06: "if its an snv or mnv still have a bullet the color
    of the multi or nested"). By place alone, from the same list the lines
    are drawn from, so a bullet and the lines round it always agree. Where
    sites overlap, a nested one is taken. */
export function addSiteParts(lanes: LinearLane[], sites: SiteSpan[]): void {
  if (!sites.length) return;
  const longest = sites.reduce((most, site) => Math.max(most, site.refLen), 0);
  for (const lane of lanes) {
    if (lane.isReference) continue;
    for (const row of lane.rows) {
      for (const part of row.parts) {
        /* A mark where the walk turns back is no allele of a site: it
           keeps its size. */
        if (part.kind === "match" || part.kind === "inverted" || part.jump) continue;
        if (part.nested) {
          part.inSite = { key: part.nested.site, kind: part.nested.siteKind };
          continue;
        }
        const from = part.ref;
        const to = part.kind === "mark" ? part.ref : part.ref + part.len;
        /* The last site starting at or before the part, then back while one could still reach it. */
        let lo = 0;
        let hi = sites.length;
        while (lo < hi) {
          const mid = (lo + hi) >> 1;
          if (sites[mid].refAt <= from) lo = mid + 1;
          else hi = mid;
        }
        let found: SiteSpan | null = null;
        for (let i = lo - 1; i >= 0 && sites[i].refAt + longest >= to; i--) {
          const site = sites[i];
          if (to > site.refAt + site.refLen) continue;
          if (!found || (site.kind === "nested" && found.kind !== "nested")) found = site;
          if (found.kind === "nested") break;
        }
        if (found) part.inSite = { key: found.key, kind: found.kind };
      }
    }
  }
}

/** The bases a version's step holds, from the band's nodes or the
    worker's extra ones (versionNodes); "" when neither has them. */
export function versionSeqOf(seq: Map<string, string>, extra: Record<string, string> | undefined): (s: Step) => string {
  return (s) => {
    const forward = seq.get(s.id) ?? extra?.[s.id] ?? "";
    return s.reverse ? reverseComplement(forward) : forward;
  };
}
