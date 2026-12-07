import { reverseComplement, stepSeq } from "./alignment";
import type { LinearLane, LinearModel, Row } from "./linearModel";
import type { PlacedPart } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   The copies stretch (PLAN-copies-stretch.md in eg3/claude-memory; the
   user, 2026-12-07: "The most important detail about the copies check base
   by base is to let the user know that in this stretch of copies, some hap
   has more, some hap has less, some hap has a sub").

   A copies stretch is a run of the REFERENCE's bases that repeats one unit
   back to back: base i equals base i + unit length all along, by exact
   equality, no score. Part of a unit at an end counts in its length. The
   unit is the shortest piece that repeats it (AT, never ATAT).

   Two copies of anything is too little to mean much (seven reference bases
   in ten lie in such a run), so a run is a stretch only when it passes a
   LIMIT, and the limit comes from a named source the user picks in the
   tool (the user: "implement both and let the user pick ... let the user
   change the filter too"):

     TRExplorer   Weisburd et al. 2026, the TRExplorer tandem repeat
                  catalog: "at least 9 bp and ... at least three repeats of
                  any 1-1,000 bp motif", perfect repeats.
     GIAB         the Genome in a Bottle stratifications v3.6: homopolymers
                  of 7 bases or more, "dinucleotide repeats >= 10 base
                  pairs / trinucleotide repeats >= 14 base pairs /
                  quadnucleotide repeats >= 19 base pairs"; no exact rule
                  for a longer unit.
     custom       the same table with the user's own numbers.

   The user's algorithm (2026-12-07: "keep note of the location of these
   stretches, and we are doing the hap alignment we can check if the
   current node is between a ref walk copy stretch"): the band's reference
   is scanned once and the stretches kept as a list; every changed part of
   every row is then looked up in it by its place. A stretch is SHOWN only
   where some row has a change inside it ("I don't want to show every
   stretch of dupe"); the rest of the list is never drawn.

   This reads bases, which finding and drawing otherwise never do (the
   graph alone decides those): it is the tool's base check, the user's to
   switch off, and it moves no variant and renames none.
   ══════════════════════════════════════════════════════════════════════════ */

/** What a run of one unit length must reach: so many bases and so many
    whole copies, both. Neither: that unit length is not looked for. */
export interface FilterRow {
  bases: number | null;
  copies: number | null;
}

/** A limit as a table: a row for the unit lengths 1 to 6, and one for 7
    and longer; and the longest unit looked for. */
export interface CopyFilter {
  rows: FilterRow[];
  longest: number;
}

/** The table's rows, by unit length. */
export const UNIT_ROWS = ["1", "2", "3", "4", "5", "6", "7 and longer"];

const rowOf = (filter: CopyFilter, unit: number): FilterRow => filter.rows[Math.min(unit, UNIT_ROWS.length) - 1] ?? { bases: null, copies: null };

export type LimitName = "trexplorer" | "giab";

const NO_RULE: FilterRow = { bases: null, copies: null };

/** The two named limits. `words` is the limit as the tool says it. */
export const LIMITS: Record<LimitName, { name: string; source: string; words: string; filter: CopyFilter }> = {
  trexplorer: {
    name: "TRExplorer",
    source: "Weisburd et al. 2026, the TRExplorer tandem repeat catalog",
    words: "at least 9 bases and 3 copies, a unit of any length up to 1,000 bases",
    filter: { rows: UNIT_ROWS.map(() => ({ bases: 9, copies: 3 })), longest: 1000 },
  },
  giab: {
    name: "GIAB",
    source: "GIAB genome stratifications v3.6 (Dwarshuis et al. 2024)",
    words: "a one-base unit 7 bases, two 10, three 14, four 19; no longer units",
    filter: { rows: [{ bases: 7, copies: null }, { bases: 10, copies: null }, { bases: 14, copies: null }, { bases: 19, copies: null }, NO_RULE, NO_RULE, NO_RULE], longest: 4 },
  },
};

/** The tool's copies section as it is set. */
export interface CopySettings {
  on: boolean;
  limit: LimitName | "custom";
  filter: CopyFilter;
}

/** A band over this many reference bases is not scanned: a stretch is
    drawn only at a pixel a base or more, and a band is three views' worth,
    so no screen draws one this long base for base. */
export const COPIES_SCAN_MAX_BP = 60000;

/* ── The scan ─────────────────────────────────────────────────────────── */

/** A stretch of a string of bases: [from, to), its unit as its first bases
    read it, and whether it runs to the string's edge, where its true end
    is not known. */
export interface Stretch {
  from: number;
  to: number;
  unit: string;
  cut: "left" | "right" | "both" | null;
}

/** Whether no shorter piece repeats to make the unit, and it is all bases
    (an N is not a copy of an N). */
function shortest(unit: string): boolean {
  if (!/^[ACGT]+$/.test(unit)) return false;
  const p = unit.length;
  for (let q = 1; q <= p >> 1; q++) {
    if (p % q) continue;
    let same = true;
    for (let i = q; i < p && same; i++) same = unit[i] === unit[i - q];
    if (same) return false;
  }
  return true;
}

/**
 * Every stretch of `bases` that passes the filter, by where it starts. One
 * pass a unit length: the longest runs where each base equals the base one
 * unit on; a run is kept when its unit is the shortest that repeats it and
 * it is two whole copies at the least and passes its row of the table.
 *
 * A run long enough to keep has so many bases in a row that equal the base
 * one unit on (its least length less one unit), so it crosses one of the
 * places that many bases apart: only those are looked at first, and a run
 * is followed out both ways from one that matches. A long unit, whose runs
 * are rare, then costs a few looks, not one a base (a band of 50,000 bases
 * with units up to 1,000 took 325 ms base by base).
 */
export function scanStretches(bases: string, filter: CopyFilter): Stretch[] {
  const n = bases.length;
  const code = new Uint8Array(n);
  for (let i = 0; i < n; i++) code[i] = bases.charCodeAt(i);
  const out: Stretch[] = [];
  const longest = Math.min(filter.longest, n >> 1);
  for (let p = 1; p <= longest; p++) {
    const rule = rowOf(filter, p);
    if (rule.bases === null && rule.copies === null) continue;
    const least = Math.max(2 * p, rule.bases ?? 0, p * (rule.copies ?? 0));
    if (least > n) continue;
    /* The bases in a row a kept run has, each equal to the base one unit on. */
    const need = least - p;
    /* One past the last such base of the run followed last. */
    let past = 0;
    for (let i = need - 1; i + p < n; i += need) {
      if (i < past || code[i] !== code[i + p]) continue;
      let from = i;
      while (from > past && code[from - 1] === code[from - 1 + p]) from -= 1;
      let end = i + 1;
      while (end + p < n && code[end] === code[end + p]) end += 1;
      past = end;
      const to = end + p;
      if (to - from < least) continue;
      const unit = bases.slice(from, from + p);
      if (!shortest(unit)) continue;
      out.push({ from, to, unit, cut: from === 0 ? (to === n ? "both" : "left") : to === n ? "right" : null });
    }
  }
  return out.sort((a, b) => a.from - b.from || a.to - b.to || a.unit.length - b.unit.length);
}

/* ── A change inside a stretch ────────────────────────────────────────── */

const longest = new WeakMap<Stretch[], number>();
const longestOf = (stretches: Stretch[]): number => {
  let most = longest.get(stretches);
  if (most === undefined) longest.set(stretches, (most = stretches.reduce((n, s) => Math.max(n, s.to - s.from), 0)));
  return most;
};

/** The parts of a row that are changes. */
const CHANGES = new Set<PlacedPart["kind"]>(["mark", "white", "mismatch", "replaced"]);

/** A part as a change of the row's bases: its kind and the bases it puts
    in; null for a part that is no change. An inversion found from bases
    (baseNames.ts) is changed bases like any other: the haplotype's own
    there are its block's, read back on the haplotype's strand. */
function changeOf(part: Pick<PlacedPart, "kind" | "seq" | "byBases">): { kind: PlacedPart["kind"]; seq: string | undefined } | null {
  if (part.kind === "inverted" && part.byBases) return { kind: "mismatch", seq: reverseComplement(part.seq ?? "") };
  return CHANGES.has(part.kind) ? { kind: part.kind, seq: part.seq } : null;
}

/** Whether inserted bases at `at` of a run [from, to) that repeats every
    `p` bases carry the repeat on: each is the base the run would have
    there. At the run's start they are read as ending where the run begins. */
function carriesOn(bases: string, from: number, p: number, at: number, seq: string, atStart: boolean): boolean {
  const shift = atStart ? -seq.length : at - from;
  for (let j = 0; j < seq.length; j++) {
    const k = (((shift + j) % p) + p) % p;
    if (seq[j] !== bases[from + k]) return false;
  }
  return true;
}

/**
 * The stretch a changed part is inside, or null. `part.ref` is a place in
 * `bases`. Inside means: its reference bases lie within the stretch (a
 * deletion, changed bases); or it is an insertion between two bases of the
 * stretch; or an insertion at an end of the stretch whose bases carry the
 * repeat on. Where several stretches hold it, the one whose unit its bases
 * are whole copies of, else the shortest.
 */
export function insideOf(stretches: Stretch[], bases: string, part: Pick<PlacedPart, "kind" | "ref" | "len" | "seq">): Stretch | null {
  if (!CHANGES.has(part.kind)) return null;
  const mark = part.kind === "mark";
  const seq = part.seq ?? "";
  if (mark && !seq) return null;
  const a = part.ref;
  const b = mark ? a : a + part.len;
  /* The last stretch starting at or before the part, then back. */
  let lo = 0;
  let hi = stretches.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (stretches[mid].from <= a) lo = mid + 1;
    else hi = mid;
  }
  let best: Stretch | null = null;
  let bestWhole = false;
  /* Stretches are by their start, not their end: an earlier one may still
     reach the part, as far back as the longest is long. */
  const reach = longestOf(stretches);
  for (let i = lo - 1; i >= 0 && stretches[i].from + reach >= b; i--) {
    const s = stretches[i];
    if (b > s.to) continue;
    const p = s.unit.length;
    let whole: boolean;
    if (mark) {
      const between = a > s.from && a < s.to;
      const on = carriesOn(bases, s.from, p, a, seq, a === s.from);
      if (!between && !on) continue;
      whole = on && seq.length % p === 0;
    } else {
      whole = part.kind === "white" && part.len % p === 0;
    }
    /* Whole copies of its unit first, the shortest unit of those; else
       the shortest stretch. */
    const len = s.to - s.from;
    const bestLen = best ? best.to - best.from : 0;
    const bestUnit = best ? best.unit.length : 0;
    const better = !best || (whole !== bestWhole ? whole : whole ? p < bestUnit || (p === bestUnit && len < bestLen) : len < bestLen || (len === bestLen && p < bestUnit));
    if (better) {
      best = s;
      bestWhole = whole;
    }
  }
  return best;
}

/* ── A shown stretch, and what a row reads there ──────────────────────── */

/** A stretch some row has a change inside, as the view marks it: on the
    reference, in absolute bases. */
export interface CopySpan {
  /** "copies:from-to:unit length", by the reference's bases. */
  key: string;
  refAt: number;
  refLen: number;
  unit: string;
  /** The reference's whole copies of the unit. */
  copies: number;
  /** Cut by the band's edge on that side: its true end is not known. */
  cut: Stretch["cut"];
  /** The reference's bases over it. */
  seq: string;
}

/** What a row reads over a stretch, where it can be said exactly (the
    user, 2026-12-07: "If we can get the exact of the copies 100% of the
    time like, -5 T less than ref, or 7 T 1 G sub, then we can let the user
    know otherwise don't try to count them"). */
export type CopyReading =
  /** The reference's own bases. */
  | { kind: "same" }
  /** Still one run of the unit, longer or shorter by whole units: so many
      more (or, negative, fewer), and its whole copies. */
  | { kind: "copies"; more: number; total: number }
  /** A one-base unit with another letter in: each letter counted. */
  | { kind: "letters"; counts: Array<[string, number]> }
  /** Anything else: no number. */
  | { kind: "differs" };

/**
 * A row's reading of a stretch, or null where it cannot be told: the
 * stretch is cut by the band's edge, the row does not read it end to end,
 * or one of its changes runs across an end of it. The row's bases over the
 * stretch are the reference's with the row's changes put in.
 */
export function readingOf(span: CopySpan, row: Pick<Row, "anchored" | "parts">): CopyReading | null {
  if (span.cut) return null;
  const from = span.refAt;
  const to = from + span.refLen;
  const p = span.unit.length;
  if (!row.anchored || row.anchored[0] > from || row.anchored[1] < to) return null;
  const edits: Array<{ at: number; del: number; ins: string; mark: boolean; order: number }> = [];
  for (const [order, part] of row.parts.entries()) {
    if (part.kind === "match") continue;
    const a = part.ref;
    if (part.kind === "mark") {
      if (a < from || a > to) continue;
      const seq = part.seq ?? "";
      /* At an end, only bases that carry the repeat on are the stretch's. */
      if ((a === from || a === to) && !carriesOn(span.seq, 0, p, a - from, seq, a === from)) continue;
      /* A walk's end is no allele. */
      if (part.jump) return null;
      edits.push({ at: a - from, del: 0, ins: seq, mark: true, order });
      continue;
    }
    const b = a + part.len;
    if (b <= from || a >= to) continue;
    const change = changeOf(part);
    if (!change || part.span || a < from || b > to) return null;
    if (change.kind !== "white" && change.seq === undefined) return null;
    edits.push({ at: a - from, del: part.len, ins: change.kind === "white" ? "" : (change.seq ?? ""), mark: false, order });
  }
  /* From the right, so no place moves under a later edit; at one place the
     bases taken out first, then the insertions, the last first. */
  edits.sort((x, y) => y.at - x.at || Number(x.mark) - Number(y.mark) || y.order - x.order);
  let own = span.seq;
  for (const edit of edits) own = own.slice(0, edit.at) + edit.ins + own.slice(edit.at + edit.del);
  if (own === span.seq) return { kind: "same" };
  let repeats = true;
  for (let i = 0; i + p < own.length && repeats; i++) repeats = own[i] === own[i + p];
  const head = Math.min(p, own.length);
  if (repeats && own.slice(0, head) === span.seq.slice(0, head) && (own.length - span.seq.length) % p === 0) {
    return { kind: "copies", more: (own.length - span.seq.length) / p, total: Math.floor(own.length / p) };
  }
  if (p === 1) {
    const tally = new Map<string, number>();
    for (const letter of own) tally.set(letter, (tally.get(letter) ?? 0) + 1);
    return { kind: "letters", counts: [...tally].sort((x, y) => y[1] - x[1] || (x[0] < y[0] ? -1 : 1)) };
  }
  return { kind: "differs" };
}

/** A unit as the cards write it: its bases, or its length when long. */
export const unitWords = (unit: string): string => (unit.length <= 12 ? unit : `a ${unit.length.toLocaleString("en-US")}-base unit`);

/** A reading in words, against the reference's. */
export function readingText(reading: CopyReading, span: CopySpan, refName: string): string {
  if (reading.kind === "same") return `the same as ${refName}`;
  if (reading.kind === "copies") {
    const n = Math.abs(reading.more);
    return `${n.toLocaleString("en-US")} ${reading.more > 0 ? "more" : "fewer"} ${n === 1 ? "copy" : "copies"} of ${unitWords(span.unit)} (${reading.total.toLocaleString("en-US")}; ${refName} ${span.copies.toLocaleString("en-US")})`;
  }
  if (reading.kind === "letters") return `${reading.counts.map(([letter, n]) => `${n.toLocaleString("en-US")} ${letter}`).join(", ")} (${refName} ${span.refLen.toLocaleString("en-US")} ${span.unit})`;
  return "differs inside (not counted)";
}

/* ── The model's pass ─────────────────────────────────────────────────── */

const done = new WeakMap<LinearModel, { settings: CopySettings; over: LinearModel }>();

/**
 * A model with its copies stretches: `copies`, the stretches some row has
 * a change inside, and on every changed part inside one, `inCopies`, the
 * stretch's key. The model given is left as it is (it is the fetch's, kept
 * for every setting): rows with such a part are made anew. Off, or a band
 * too long to be drawn base for base, gives the model back. Worked out
 * once a model and setting.
 */
export function copiesOver(model: LinearModel, settings: CopySettings): LinearModel {
  if (!settings.on) return model;
  const known = done.get(model);
  if (known && known.settings === settings) return known.over;
  const over = build(model, settings.filter);
  done.set(model, { settings, over });
  return over;
}

function build(model: LinearModel, filter: CopyFilter): LinearModel {
  if (model.end - model.origin > COPIES_SCAN_MAX_BP) return model;
  const bases = model.refSteps.map((step) => stepSeq(model.graph, step)).join("");
  const stretches = scanStretches(bases, filter);
  if (!stretches.length) return model;
  const origin = model.origin;
  const keyOf = (s: Stretch) => `copies:${origin + s.from}-${origin + s.to}:${s.unit.length}`;
  const shown = new Map<Stretch, string>();
  const lanes: LinearLane[] = model.lanes.map((lane) => {
    if (lane.isReference) return lane;
    let laneChanged = false;
    const rows = lane.rows.map((row) => {
      let parts: PlacedPart[] | null = null;
      row.parts.forEach((part, k) => {
        /* A mark where the walk turns back, or a white over the whole
           band, is no allele here. */
        const change = changeOf(part);
        if (!change || part.jump || part.span) return;
        const holder = insideOf(stretches, bases, { kind: change.kind, ref: part.ref - origin, len: part.len, seq: change.seq });
        if (!holder) return;
        let key = shown.get(holder);
        if (!key) shown.set(holder, (key = keyOf(holder)));
        (parts ??= [...row.parts])[k] = { ...part, inCopies: key };
      });
      if (!parts) return row;
      laneChanged = true;
      return { ...row, parts };
    });
    return laneChanged ? { ...lane, rows } : lane;
  });
  if (!shown.size) return model;
  const copies: CopySpan[] = [...shown]
    .map(([s, key]) => ({ key, refAt: origin + s.from, refLen: s.to - s.from, unit: s.unit, copies: Math.floor((s.to - s.from) / s.unit.length), cut: s.cut, seq: bases.slice(s.from, s.to) }))
    .sort((a, b) => a.refAt - b.refAt || a.refLen - b.refLen);
  return { ...model, lanes, copies };
}

/** The limit a stretch was found by, as a card says it: its source named. */
export function limitWords(settings: CopySettings): string {
  if (settings.limit === "custom") return "found by your own limit (Base checks)";
  const limit = LIMITS[settings.limit];
  return `found by ${limit.name}'s limit: ${limit.words} (${limit.source})`;
}
