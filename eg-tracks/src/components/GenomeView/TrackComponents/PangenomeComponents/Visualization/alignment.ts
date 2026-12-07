/* ══════════════════════════════════════════════════════════════════════════
   gbz-base's rule for what a bubble is, and the placement of a bubble on
   the reference: what rowAlign.ts builds the linear view's rows on.

   A bubble is one stretch where a haplotype's walk and the reference's
   differ: the haplotype's bases on one side, the reference's on the other.
   The rule is gbz-base's (`align` in its subgraph.rs), followed exactly,
   so that what the browser draws can be checked against `query --cigar`:
   both sides' bases are joined; the matching prefix and suffix come off
   base by base, across node boundaries; what is left is classified by its
   two lengths with vg's scores (match +1, mismatch -4, gap open -6, gap
   extend -1): nothing on the haplotype's side is a deletion, nothing on
   the reference's an insertion, both nothing a match (the same bases
   through other nodes); otherwise the shorter side is paired base for
   base and the surplus is one gap after it, unless an insertion plus a
   deletion scores better, which makes it a replacement with no pairing at
   all. gbz-base writes the pairs before the gap, and M for match and
   mismatch alike.

   Placement (rule C of the browser's own): the bubble's reference span is
   filled from its left end; bases beyond it are shown after the bases
   they replace, as a mark that takes no room on the reference axis;
   reference the haplotype lacks is white. A replacement pairs nothing, so
   it is one mark with all its own bases and one white over all the
   reference it skips (since 2026-12-04). `Part` is that placement, in
   bases along the reference, and is the only placement anything draws.

   Where the bubbles are - which steps anchor and which are a bubble's
   haplotype side - is rowAlign.ts's pointer rule, not gbz-base's
   weighted longest common subsequence (PLAN-rows.md, 2026-11-03).

   Since 2026-12-06 a bubble is first cut where the graph's edges pin its
   two sides to each other (`edgeCuts`; PLAN-rule-c-edges.md in
   eg3/claude-memory), and gbz-base's rule runs on each piece. gbz-base's
   rule sees bases only, so where one bubble holds an insertion next to an
   SNV it called the wrong base inserted; the edges say which node is.
   The browser's CIGAR differs from gbz-base's at a cut bubble, and only
   there.
   ══════════════════════════════════════════════════════════════════════════ */

/** One step of a walk: a node, and whether it is read on the other strand. */
export interface Step {
  id: string;
  reverse: boolean;
}

/** One piece of a haplotype's walk through the band, or the reference's. */
export interface Walk {
  name: string;
  /** `SAMPLE#HAP`, from the name. */
  key: string;
  steps: Step[];
  isReference: boolean;
  /** The worker found the piece through its path's reverse sequence. It
      is written in the path's own direction either way, so this changes
      nothing here; kept for the record. */
  backward?: boolean;
  /** gbz-base's own CIGAR, when the JSON carries one (`query --cigar`):
      what the check compares against. */
  cigar?: string;
}

/** What the alignment needs of a subgraph. */
export interface Graph {
  /** Node id -> its forward-strand sequence. */
  seq: Map<string, string>;
  walks: Walk[];
  reference: Walk | null;
  /** Handle (`12+`, `12-`) -> the handles an edge leads to from it, every
      edge both ways it can be read (`edgeMap`). Absent where the edges are
      not known: no bubble is cut then (`edgeCuts`). */
  next?: Map<string, Set<string>>;
  /** Carried through from a fixture, for the check. */
  note?: string;
  expect?: Record<string, { cigar?: string; classes?: string[] }>;
}

/* ── Loading ─────────────────────────────────────────────────────────── */

/**
 * A graph from subgraph JSON - the gbz worker's, with nodes and edges
 * keyed by node id, or gbz-base's `query --format json`, which lists them.
 * The reference is the walk flagged `is_reference`, or the first walk where
 * nothing is flagged, which is where gbz-base writes it.
 */
export function loadGraph(json: any): Graph {
  const seq = new Map<string, string>();
  if (Array.isArray(json.nodes)) {
    for (const node of json.nodes) seq.set(String(node.id), String(node.sequence ?? ""));
  } else {
    for (const [id, sequence] of Object.entries(json.nodes ?? {})) seq.set(id, String(sequence));
  }
  const raw: any[] = json.paths ?? [];
  const flagged = raw.some((p) => p.is_reference === true);
  const walks: Walk[] = raw.map((p, i) => {
    const name = String(p.name ?? `walk-${i}`);
    const match = /^(.*?)#(\d+)#/.exec(name);
    return {
      name,
      key: match ? `${match[1]}#${match[2]}` : name,
      steps: (p.path ?? []).map((s: any) => ({ id: String(s.id), reverse: !!s.is_reverse })),
      isReference: flagged ? p.is_reference === true : i === 0,
      ...(p.backward === true ? { backward: true } : {}),
      ...(p.cigar ? { cigar: String(p.cigar) } : {}),
    };
  });
  return {
    seq,
    walks,
    reference: walks.find((w) => w.isReference) ?? null,
    next: edgeMap(json.edges, json.around?.edges),
    note: json.note,
    expect: json.expect,
  };
}

/* ── Sequences ───────────────────────────────────────────────────────── */

const COMPLEMENT: Record<string, string> = {
  A: "T", C: "G", G: "C", T: "A", N: "N",
  a: "t", c: "g", g: "c", t: "a", n: "n",
};

export function reverseComplement(s: string): string {
  let out = "";
  for (let i = s.length - 1; i >= 0; i--) out += COMPLEMENT[s[i]] ?? s[i];
  return out;
}

/** A step's bases as the walk reads them. */
export const stepSeq = (g: Graph, s: Step): string => {
  const forward = g.seq.get(s.id) ?? "";
  return s.reverse ? reverseComplement(forward) : forward;
};

/** An oriented node, as gbz-base's handles are: `12+` and `12-` differ. */
export const handle = (s: Step) => `${s.id}${s.reverse ? "-" : "+"}`;

/** A run of steps read the other way: back to front, each on the other
    strand. What the reference sees of an inverted stretch. */
export const flip = (steps: Step[]): Step[] =>
  [...steps].reverse().map((s) => ({ id: s.id, reverse: !s.reverse }));

/* ── The graph's edges, and where they cut a bubble ─────────────────── */

/** An edge as the worker writes it (under the node it leaves) or as
    gbz-base lists it. */
interface AnyLink {
  from?: string | number;
  to: string | number;
  from_is_reverse?: boolean;
  to_is_reverse?: boolean;
}
export type EdgeSet = Record<string, AnyLink[]> | AnyLink[];

/** The edges by handle: for F(fr) -> T(tr), F as read leads to T as read,
    and T read the other way leads to F read the other way (the same edge,
    walked backwards). */
export function edgeMap(...sets: Array<EdgeSet | undefined | null>): Map<string, Set<string>> {
  const next = new Map<string, Set<string>>();
  const add = (a: string, b: string) => {
    let list = next.get(a);
    if (!list) next.set(a, (list = new Set()));
    list.add(b);
  };
  const one = (from: string, link: AnyLink) => {
    const fr = !!link.from_is_reverse;
    const tr = !!link.to_is_reverse;
    const to = String(link.to);
    add(`${from}${fr ? "-" : "+"}`, `${to}${tr ? "-" : "+"}`);
    add(`${to}${tr ? "+" : "-"}`, `${from}${fr ? "+" : "-"}`);
  };
  for (const set of sets) {
    if (!set) continue;
    if (Array.isArray(set)) for (const link of set) one(String(link.from), link);
    else for (const [from, links] of Object.entries(set)) for (const link of links) one(from, link);
  }
  return next;
}

/**
 * Where the graph's edges place a bubble's own nodes against its reference
 * nodes (PLAN-rule-c-edges.md; the user, 2026-12-06: "implement the fix
 * with graph's edges and update rule C").
 *
 * `hap` is the walk's own steps between two anchors and `ref` the
 * reference's between the same two, both as read on the reference's strand.
 * A place is a boundary of the reference's steps: 0 before ref[0], m after
 * the last. Each own node lies over a stretch of places, from where it
 * starts to where it ends, each at or after the one before it.
 *
 * An edge is an order: where one leads from u to v, u ends at or before
 * the place v starts (it abuts v, or what lies between was skipped). So
 *   - an edge hap[k] -> ref[j] says hap[k] ends at or before place j;
 *   - an edge ref[j-1] -> hap[k] says hap[k] starts at or after place j.
 * From these, the latest place each own node can end (`ends`, which no
 * node after it can end before) and the earliest it can start (`starts`,
 * which no node before it can start after). Between two own nodes in a row
 * (and before the first, after the last):
 *   - the one before surely ends where the one after surely starts: the
 *     bubble is cut there, on both sides;
 *   - it surely ends before the other starts: the reference between the
 *     two places is skipped outright (the walk's own edge passes over it),
 *     a piece with no own node, cut out on both sides;
 *   - else the edges do not say, and the two stay in one piece.
 * Returned as [i, j] pairs in order (own nodes before i with reference
 * steps before j), the bubble's two ends left out. None where nothing is
 * known, where a node would have to start after it ends (the edges run in a
 * circle), or where a side reads a node twice (one edge, two places). Only
 * the edges among the site's own nodes are read, so that every band cuts a
 * site alike: a circle through a node outside the site (a tandem repeat's,
 * another haplotype's node) is not seen, and the direct edges are followed.
 *
 * Insertions in a row are one: a cut with no reference between it and the
 * cuts either side is dropped. And an insertion beside a deletion is one
 * deletion-insertion, left whole to rule C.
 */
export function edgeCuts(next: Map<string, Set<string>> | undefined, hap: Step[], ref: Step[]): Array<[number, number]> {
  const n = hap.length;
  const m = ref.length;
  if (!next || n < 1 || m < 1) return [];
  const hapAt = new Map<string, number>();
  const refAt = new Map<string, number>();
  for (let i = 0; i < n; i++) {
    const key = handle(hap[i]);
    if (hapAt.has(key)) return [];
    hapAt.set(key, i);
  }
  for (let j = 0; j < m; j++) {
    const key = handle(ref[j]);
    if (refAt.has(key) || hapAt.has(key)) return [];
    refAt.set(key, j);
  }
  /* starts[k]: the earliest place hap[k] can start; ends[k]: the latest it
     can end. */
  const starts = new Array<number>(n).fill(0);
  const ends = new Array<number>(n).fill(m);
  for (let k = 0; k < n; k++) {
    for (const to of next.get(handle(hap[k])) ?? []) {
      const j = refAt.get(to);
      if (j !== undefined && j < ends[k]) ends[k] = j;
    }
  }
  for (let j = 1; j <= m; j++) {
    for (const to of next.get(handle(ref[j - 1])) ?? []) {
      const k = hapAt.get(to);
      if (k !== undefined && j > starts[k]) starts[k] = j;
    }
  }
  /* In order along the walk. */
  for (let k = 1; k < n; k++) starts[k] = Math.max(starts[k], starts[k - 1]);
  for (let k = n - 2; k >= 0; k--) ends[k] = Math.min(ends[k], ends[k + 1]);
  for (let k = 0; k < n; k++) if (starts[k] > ends[k]) return [];
  const cuts: Array<[number, number]> = [];
  for (let i = 0; i <= n; i++) {
    /* Between hap[i-1] and hap[i]; the anchor before ends at place 0, the
       anchor after starts at place m. */
    const ended = i === 0 ? 0 : ends[i - 1];
    const started = i === n ? m : starts[i];
    if (ended > started) continue;
    if (!(i === 0 && ended === 0) && !(i === n && ended === m)) cuts.push([i, ended]);
    if (started > ended && !(i === n && started === m)) cuts.push([i, started]);
  }
  /* Insertions in a row are one. */
  const kept: Array<[number, number]> = [];
  cuts.forEach((cut, k) => {
    const before = kept.length ? kept[kept.length - 1][1] : 0;
    const after = k + 1 < cuts.length ? cuts[k + 1][1] : m;
    if (before === cut[1] && after === cut[1]) return;
    kept.push(cut);
  });
  /* An insertion and a deletion side by side are one deletion-insertion:
     pieces in a row that each have one side only (no reference, or no own
     node), some of each, stay one piece, and rule C classes it by its
     bases as before (an SNV where they are a base each). The graph has
     those nodes one after the other, not side by side, so it pairs none
     of them with anything. The whole run goes together (not two by two
     from one end), so a site read the other way round is cut the same
     (the review, 2026-12-06). */
  const bounds: Array<[number, number]> = [[0, 0], ...kept, [n, m]];
  const oneSided = (p: number): "ins" | "del" | null => (bounds[p + 1][0] === bounds[p][0] ? "del" : bounds[p + 1][1] === bounds[p][1] ? "ins" : null);
  const out: Array<[number, number]> = [];
  for (let p = 0; p < bounds.length - 1; ) {
    /* The pieces p..last: a run of one-sided ones, or one piece alone. */
    let last = p;
    const kinds = new Set<string>();
    if (oneSided(p)) {
      kinds.add(oneSided(p)!);
      while (last + 1 < bounds.length - 1 && oneSided(last + 1)) {
        last += 1;
        kinds.add(oneSided(last)!);
      }
    }
    if (kinds.size < 2) for (let b = p + 1; b <= last; b++) out.push(bounds[b]);
    if (last + 1 < bounds.length - 1) out.push(bounds[last + 1]);
    p = last + 1;
  }
  return out;
}

/* ── gbz-base's bubble rule ───────────────────────────────────────── */

export type OpKind = "M" | "I" | "D";
export interface Op {
  op: OpKind;
  len: number;
}

export function pushOp(ops: Op[], op: OpKind, len: number): void {
  if (len <= 0) return;
  const last = ops[ops.length - 1];
  if (last && last.op === op) last.len += len;
  else ops.push({ op, len });
}

export const cigarOf = (ops: Op[]) => ops.map((o) => `${o.len}${o.op}`).join("");

/* vg's scores, as gbz-base applies them: a mismatch costs 4 a base, a gap
   6 to open and 1 for each further base. */
export const mismatchPenalty = (len: number) => 4 * len;
export const gapPenalty = (len: number) => (len === 0 ? 0 : 6 + (len - 1));

export function prefixMatches(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let k = 0;
  while (k < n && a[k] === b[k]) k += 1;
  return k;
}

export function suffixMatches(a: string, b: string): number {
  const n = Math.min(a.length, b.length);
  let k = 0;
  while (k < n && a[a.length - 1 - k] === b[b.length - 1 - k]) k += 1;
  return k;
}

/** What a closed bubble is, by the two lengths left after trimming. */
export type BubbleClass =
  | "match"
  | "deletion"
  | "insertion"
  | "substitution"
  | "mismatch+gap"
  | "replacement";

export interface Aligned {
  prefix: number;
  suffix: number;
  hapMiddle: number;
  refMiddle: number;
  cls: BubbleClass;
  /** Bases paired one over one in the middle: the shorter side for a
      substitution or a mismatch+gap, none otherwise. */
  paired: number;
  /** The two scores the choice was made on, where there was one. */
  score: { mismatchIndel: number; insertionDeletion: number } | null;
  ops: Op[];
}

/**
 * Rule C on the bases of two diverging stretches: gbz-base's `align`, with
 * one change of the browser's own. The equal bases at the two ends are
 * trimmed, and what is left is classed by its two lengths (`classed`).
 *
 * The change (the user, 2026-12-06: "same length is always an mnv"): two
 * sides of the same length are always paired base for base, an SNV or an
 * MNV, whatever their length. gbz-base's score pairs them up to five bases
 * and writes six or more as an insertion and a deletion; nothing in the
 * graph tells five from six, and neither HGVS nor the Sequence Ontology
 * draws a line there.
 */
export function alignDiverging(hapSeq: string, refSeq: string): Aligned {
  return trimmed(hapSeq, refSeq, true);
}

/** gbz-base's `align` unchanged, for comparing with its CIGARs
    (testing/tools/checkBrowser.ts): the score alone decides. */
export function alignGbzBase(hapSeq: string, refSeq: string): Aligned {
  return trimmed(hapSeq, refSeq, false);
}

function trimmed(hapSeq: string, refSeq: string, sameLengthPaired: boolean): Aligned {
  const hapLen = hapSeq.length;
  const refLen = refSeq.length;
  const prefix = prefixMatches(hapSeq, refSeq);
  let suffix = suffixMatches(hapSeq, refSeq);
  if (prefix + suffix > hapLen) suffix = hapLen - prefix;
  if (prefix + suffix > refLen) suffix = refLen - prefix;
  return classed(prefix, suffix, hapLen - prefix - suffix, refLen - prefix - suffix, sameLengthPaired);
}

/**
 * Rule C on two sides known by their lengths alone, nothing trimmed: a site
 * whose anchor after (or before) lies past the band's edge, so that only part
 * of its reference side was fetched (rowAlign.ts, the head and the tail). Its
 * class comes from the walk's nodes and the reference's positions, not from
 * comparing bases; where the band holding both anchors trims nothing, the two
 * agree.
 */
export const alignLengths = (hapLen: number, refLen: number): Aligned => classed(0, 0, hapLen, refLen, true);

/** What is left between the trimmed ends, classed by its two lengths.
    With `sameLengthPaired`, two sides of the same length are paired
    whatever the score says (alignDiverging). */
function classed(prefix: number, suffix: number, h: number, r: number, sameLengthPaired: boolean): Aligned {
  const ops: Op[] = [];
  pushOp(ops, "M", prefix);
  let cls: BubbleClass;
  let paired = 0;
  let score: Aligned["score"] = null;
  if (h === 0 && r === 0) cls = "match";
  else if (h === 0) {
    cls = "deletion";
    pushOp(ops, "D", r);
  } else if (r === 0) {
    cls = "insertion";
    pushOp(ops, "I", h);
  } else {
    const mm = Math.min(h, r);
    const mismatchIndel = mismatchPenalty(mm) + gapPenalty(h - mm) + gapPenalty(r - mm);
    const insertionDeletion = gapPenalty(h) + gapPenalty(r);
    score = { mismatchIndel, insertionDeletion };
    if ((sameLengthPaired && h === r) || mismatchIndel <= insertionDeletion) {
      cls = h === r ? "substitution" : "mismatch+gap";
      paired = mm;
      pushOp(ops, "M", mm);
      pushOp(ops, "I", h - mm);
      pushOp(ops, "D", r - mm);
    } else {
      cls = "replacement";
      pushOp(ops, "I", h);
      pushOp(ops, "D", r);
    }
  }
  pushOp(ops, "M", suffix);
  return { prefix, suffix, hapMiddle: h, refMiddle: r, cls, paired, score, ops };
}

/* ── A walk against the reference ────────────────────────────────────── */

/** A bubble's class as the browser says it: gbz-base's, or one of its own. */
export type BrowserClass = BubbleClass | "inversion" | "open";

/**
 * One stretch of a haplotype's bar, in bases along the reference walk.
 * The only placement anything draws from.
 */
export type Part = PartBody & {
  /** The bases it holds, as a range of its bubble's haplotype side; a white
      part holds none. */
  hap?: [number, number];
};
type PartBody =
  /** Bases that equal the reference under them: plain bar. */
  | { kind: "match"; ref: number; len: number }
  /** Paired base for base and differing: letters. */
  | { kind: "mismatch"; ref: number; len: number; seq: string }
  /** The haplotype's bases over reference they replace with no pairing
      claimed: letters in the hatched style. */
  | { kind: "replaced"; ref: number; len: number; seq: string }
  /** Reference the haplotype skips: white, its size written in it. */
  | { kind: "white"; ref: number; len: number }
  /** Bases with no room: a mark at `ref`, after the bases they replace. */
  | { kind: "mark"; ref: number; len: number; seq: string }
  /** A reference stretch read on the other strand: arrowed. The parts of
      what differs inside it follow, on the same span. */
  | { kind: "inverted"; ref: number; len: number; seq: string }
  /** A run touching the reference at one end only, placed outward from
      the junction at `ref` - leftward for side "left" - with no class. */
  | { kind: "open"; ref: number; len: number; seq: string; side: "left" | "right" };

/** The placement of a closed bubble from its alignment: rule C. */
export function placeClosed(aligned: Aligned, refAt: number, hapSeq: string): Part[] {
  const parts: Part[] = [];
  const { prefix, suffix, hapMiddle: h, refMiddle: r, cls, paired } = aligned;
  if (prefix) parts.push({ kind: "match", ref: refAt, len: prefix, hap: [0, prefix] });
  const ref0 = refAt + prefix;
  const middle = hapSeq.slice(prefix, hapSeq.length - suffix);
  if (cls === "deletion") parts.push({ kind: "white", ref: ref0, len: r });
  else if (cls === "insertion") parts.push({ kind: "mark", ref: ref0, len: h, seq: middle, hap: [prefix, prefix + h] });
  else if (cls === "substitution") parts.push({ kind: "mismatch", ref: ref0, len: h, seq: middle, hap: [prefix, prefix + h] });
  else if (cls === "mismatch+gap") {
    parts.push({ kind: "mismatch", ref: ref0, len: paired, seq: middle.slice(0, paired), hap: [prefix, prefix + paired] });
    if (h > paired) parts.push({ kind: "mark", ref: ref0 + paired, len: h - paired, seq: middle.slice(paired), hap: [prefix + paired, prefix + h] });
    if (r > paired) parts.push({ kind: "white", ref: ref0 + paired, len: r - paired });
  } else if (cls === "replacement") {
    /* What its ops say, I(h) and D(r): all its own bases one insertion at
       the site's first base, all the reference it skips one deletion. No
       base of either is laid over the other, as none is paired (the user,
       2026-12-04: "go back to showing deletion and insertion"; until then
       the first min(h, r) own bases were drawn hatched over the reference
       and the rest marked). */
    parts.push({ kind: "mark", ref: ref0, len: h, seq: middle, hap: [prefix, prefix + h] });
    parts.push({ kind: "white", ref: ref0, len: r });
  }
  if (suffix) parts.push({ kind: "match", ref: refAt + prefix + r, len: suffix, hap: [hapSeq.length - suffix, hapSeq.length] });
  return parts;
}
