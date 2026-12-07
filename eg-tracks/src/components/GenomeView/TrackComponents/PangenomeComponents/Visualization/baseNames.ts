import { reverseComplement } from "./alignment";
import type { Aligned } from "./alignment";
import type { VariantKind } from "./bins";
import type { LinearLane, LinearModel, Row } from "./linearModel";
import type { PlacedPart, RowBubble } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   The HGVS names of a same-length site, read base by base
   (PLAN-base-names.md in eg3/claude-memory; the rules are Part 4 of
   explain/variant-rules.md, N1 to N4; the user, 2026-12-07: "i want to
   implement the base by base").

   Finding a site and placing its bases read the graph alone: two sides of
   the same length are laid base over base (rule C), and until now that was
   one variant whatever its bases. HGVS 21.1.5 reads the bases:

     N1  one base for one base is a substitution.
     N2  two or more for as many are a delins.
     N3  two or more that are the reverse complement of the reference's
         are an inversion ("more than one nucleotide replacing the original
         sequence is the reverse complement of the original sequence").
     N4  an unchanged base inside names the changes apart ("two variants
         separated by one or more nucleotides should be described
         individually and not as a 'delins'").

   N3 and N4 are checks of the "Base checks" tool, each with its switch
   (the user: "For inversion that section would just have a <<<. Another
   options for check same base delin, if enable will check like in example
   4, otherwise the whole thing is delin"). Each is an exact comparison:
   equal or not, and the reverse complement. No score.

   Like the copies stretch (copyStretch.ts) this is worked out over the
   fetch's model, which is never changed: `namesOver` gives a copy whose
   rows hold the pieces. The zoomed-out counts, the cards and the chips
   read the rows, so they follow.

   Not here, on purpose (the user's decisions): touching changes are not
   joined (N5: the graph's edges keep them apart), and nothing is moved
   along a repeat (N7).
   ══════════════════════════════════════════════════════════════════════════ */

/** The two switches, as the tool has them (baseChecks.ts). */
export interface NameSettings {
  /** N3: a reverse complement is an inversion. */
  inversion: boolean;
  /** N4: an unchanged base inside splits the change. */
  sameBase: boolean;
}

/** A site longer than this is classed by its two lengths, with no base
    read, as everywhere (explain/variant-rules.md, "What HGVS has no name
    for"). */
export const NAMES_MAX_BP = 10000;

/** A name as written: HGVS's words for the kinds the zoomed-out list
    counts (the user, 2026-12-07: "For naming snv to subsitution, change
    mnv to delins"). HGVS has one name, delins, for two or more bases for
    as many and for unlike lengths. */
export function kindWord(kind: VariantKind): string {
  return kind === "SNV" ? "substitution" : kind === "MNV" || kind === "deletion-insertion" ? "delins" : kind;
}
/** So many of a kind, in words: "1 substitution", "3 delins". */
export function kindCount(n: number, kind: VariantKind): string {
  const word = kindWord(kind);
  return `${n.toLocaleString()} ${word}${n === 1 || word === "delins" ? "" : "s"}`;
}

export type PieceKind = "substitution" | "delins" | "inversion" | "same";
/** A piece of a same-length site: so many bases from `at`, counted along
    the two sides. */
export interface Piece {
  at: number;
  len: number;
  kind: PieceKind;
}

/**
 * The pieces of a same-length site, from its two sides' bases: with the
 * same-base check on, runs of changed bases with the unchanged bases
 * between them; with it off, one run. A run of one base is a substitution;
 * of two or more an inversion where the check is on, `inversionAllowed`
 * (not inside a graph's inverted run) and the bases are the reference's
 * reverse complement; else a delins.
 */
export function piecesOf(hap: string, ref: string, settings: NameSettings, inversionAllowed = true): Piece[] {
  const own = hap.toUpperCase();
  const theirs = ref.toUpperCase();
  const n = Math.min(own.length, theirs.length);
  const equalAt = (i: number) => settings.sameBase && own[i] === theirs[i];
  const pieces: Piece[] = [];
  for (let i = 0; i < n; ) {
    const equal = equalAt(i);
    let j = i + 1;
    while (j < n && equalAt(j) === equal) j += 1;
    const len = j - i;
    let kind: PieceKind = "same";
    if (!equal) {
      const flipped = len > 1 && settings.inversion && inversionAllowed && own.slice(i, j) === reverseComplement(theirs.slice(i, j));
      kind = len === 1 ? "substitution" : flipped ? "inversion" : "delins";
    }
    pieces.push({ at: i, len, kind });
    i = j;
  }
  return pieces;
}

/* ── Over a row ───────────────────────────────────────────────────────── */

const alignedOf = (cls: "match" | "substitution", len: number): Aligned => ({
  prefix: cls === "match" ? len : 0,
  suffix: 0,
  hapMiddle: cls === "match" ? 0 : len,
  refMiddle: cls === "match" ? 0 : len,
  cls,
  paired: cls === "match" ? 0 : len,
  score: null,
  ops: [{ op: "M", len }],
});

/** A stretch of a part's own coordinates: so many bases from `at`, counted
    along the part as it is drawn. */
function ownOf(own: PlacedPart["own"], at: number, len: number): PlacedPart["own"] {
  if (!own) return undefined;
  return own.reverse ? { from: own.to - at - len, to: own.to - at, reverse: true } : { from: own.from + at, to: own.from + at + len, reverse: false };
}

/** The row with the pieces of its same-length sites, or the row itself
    where none changes. */
function rowOver(row: Row, settings: NameSettings): Row {
  let bubbles: RowBubble[] | null = null;
  const swapped = new Map<PlacedPart, PlacedPart[]>();
  /* Each site's parts, listed once, when the first site needs them. */
  let bySite: Map<number, PlacedPart[]> | null = null;
  const partsOf = (b: number): PlacedPart[] => {
    if (!bySite) {
      bySite = new Map();
      for (const part of row.parts) {
        if (part.bubble === null) continue;
        const list = bySite.get(part.bubble);
        if (list) list.push(part);
        else bySite.set(part.bubble, [part]);
      }
    }
    return bySite.get(b) ?? [];
  };
  /* The nodes of a stretch of the walk's own coordinates: among the site's
     own steps where they hold it, else among all the row's. */
  const nodesOver = (bubble: RowBubble, own: { from: number; to: number }): string[] => {
    const over = (steps: Row["steps"]) => steps.filter((step) => step.start < own.to && step.end > own.from);
    const near = over(row.steps.slice(bubble.steps[0], bubble.steps[1]));
    const held = near.reduce((sum, step) => sum + Math.min(step.end, own.to) - Math.max(step.start, own.from), 0);
    return (held === own.to - own.from ? near : over(row.steps)).map((step) => step.node);
  };
  const count = row.bubbles.length;
  for (let b = 0; b < count; b++) {
    const bubble = row.bubbles[b];
    const a = bubble.aligned;
    if (bubble.cls !== "substitution" || !a || bubble.cut) continue;
    const h = a.hapMiddle;
    if (h !== a.refMiddle || h < 2 || h > NAMES_MAX_BP) continue;
    if (bubble.hapSeq.length !== bubble.refLen || bubble.refSeq.length !== bubble.refLen) continue;
    const middle = piecesOf(bubble.hapSeq.slice(a.prefix, a.prefix + h), bubble.refSeq.slice(a.prefix, a.prefix + h), settings, !bubble.inverted);
    /* One delins over all of it: as it is. */
    if (middle.length === 1 && middle[0].kind === "delins") continue;
    /* Its parts: the equal bases before, the changed bases, those after. */
    const mine = partsOf(b);
    const changed = mine.filter((part) => part.kind === "mismatch");
    const rest = mine.filter((part) => part.kind !== "mismatch");
    const at0 = bubble.refAt + a.prefix;
    if (changed.length !== 1 || changed[0].ref !== at0 || changed[0].len !== h || (changed[0].seq ?? "").length !== h) continue;
    if (rest.some((part) => part.kind !== "match")) continue;
    const whole = changed[0];
    const before = rest.find((part) => part.ref === bubble.refAt && part.len === a.prefix);
    const after = rest.find((part) => part.ref === at0 + h && part.len === a.suffix);
    if (rest.length !== Number(!!before) + Number(!!after) || !!before !== a.prefix > 0 || !!after !== a.suffix > 0) continue;

    /* The whole side as pieces: every base of the site is in one, so the
       pieces' bases add up to the site's (rowsShown.ts coversOf). */
    const pieces: Piece[] = [
      ...(a.prefix ? [{ at: 0, len: a.prefix, kind: "same" as const }] : []),
      ...middle.map((piece) => ({ ...piece, at: piece.at + a.prefix })),
      ...(a.suffix ? [{ at: a.prefix + h, len: a.suffix, kind: "same" as const }] : []),
    ];
    const list: RowBubble[] = (bubbles ??= [...row.bubbles]);
    const within = bubble.within ?? { refAt: bubble.refAt, refLen: bubble.refLen, steps: bubble.steps };
    const added: number[] = [];
    const made: PlacedPart[] = [];
    /* The multiallelic or nested site the change is in (nestedMarks.ts).
       The site's reading is carried by the row's first changed part there
       (`nested`), which the cards look for: the first changed piece takes
       it. Every changed piece is in the site (`inSite`), so each has its
       marker. */
    const inSite = whole.inSite ?? (whole.nested ? { key: whole.nested.site, kind: whole.nested.siteKind } : undefined);
    let carrier = whole.nested;
    const marks = (): Pick<PlacedPart, "nested" | "inSite" | "inCopies"> => {
      const nested = carrier;
      carrier = undefined;
      return { ...(nested ? { nested } : {}), ...(inSite ? { inSite } : {}), ...(whole.inCopies !== undefined ? { inCopies: whole.inCopies } : {}) };
    };
    pieces.forEach((piece, k) => {
      const index = k === 0 ? b : list.length;
      if (k > 0) added.push(index);
      const refAt = bubble.refAt + piece.at;
      const refSeq = bubble.refSeq.slice(piece.at, piece.at + piece.len);
      const hapSeq = bubble.hapSeq.slice(piece.at, piece.at + piece.len);
      const shared = { refAt, refLen: piece.len, refSeq, steps: bubble.steps, within, ...(bubble.ownAfter !== undefined ? { ownAfter: bubble.ownAfter } : {}) };
      list[index] =
        piece.kind === "inversion"
          ? /* As the graph's inverted run is written: its bases flipped,
               which here are the reference's own. */
            { ...shared, cls: "inversion", hapSeq: refSeq, aligned: null, inverted: false, inside: [], byBases: true }
          : { ...shared, cls: piece.kind === "same" ? "match" : "substitution", hapSeq, aligned: alignedOf(piece.kind === "same" ? "match" : "substitution", piece.len), inverted: bubble.inverted };
      /* Its part. The equal bases before and after keep theirs. */
      if (piece.at < a.prefix) {
        if (before && index !== b) swapped.set(before, [{ ...before, bubble: index }]);
        return;
      }
      if (piece.at >= a.prefix + h) {
        if (after) swapped.set(after, [{ ...after, bubble: index }]);
        return;
      }
      const from = piece.at - a.prefix;
      const own = ownOf(whole.own, from, piece.len);
      /* Inside a graph's inverted run the nodes are listed as the run is
         drawn, back to front (rowAlign.ts). */
      const nodes = own ? (whole.inverted ? nodesOver(bubble, own).reverse() : nodesOver(bubble, own)) : whole.nodes;
      const flag = whole.inverted ? { inverted: true as const } : {};
      if (piece.kind === "same") made.push({ kind: "match", ref: refAt, len: piece.len, ...(own ? { own } : {}), nodes, bubble: index, ...flag });
      else if (piece.kind === "inversion") {
        const flipped = own ? { own: { from: own.from, to: own.to, reverse: true } } : {};
        made.push({ kind: "inverted", ref: refAt, len: piece.len, seq: refSeq, ...flipped, nodes, bubble: index, byBases: true, ...marks() });
        made.push({ kind: "match", ref: refAt, len: piece.len, ...flipped, nodes, bubble: null, inverted: true, byBases: true });
      } else {
        made.push({
          kind: "mismatch",
          ref: refAt,
          len: piece.len,
          seq: (whole.seq ?? "").slice(from, from + piece.len),
          ...(own ? { own } : {}),
          nodes,
          bubble: index,
          ...flag,
          ...marks(),
        });
      }
    });
    swapped.set(whole, made);
    /* Inside a graph's inverted run: the run lists what is inside it. */
    if (bubble.inverted && added.length) {
      const run = list.findIndex((other) => other.inside?.includes(b));
      if (run >= 0) list[run] = { ...list[run], inside: [...(list[run].inside ?? []), ...added] };
    }
  }
  if (!bubbles) return row;
  return { ...row, bubbles, parts: row.parts.flatMap((part) => swapped.get(part) ?? [part]) };
}

/* ── Over the model ───────────────────────────────────────────────────── */

const done = new WeakMap<LinearModel, Map<string, LinearModel>>();

/**
 * The model as the linear view draws it with the tool's two bubble checks:
 * a copy whose rows hold the pieces of their same-length sites. The
 * fetch's model is left as it is; with both checks off, or nothing to
 * change, it is the model itself.
 */
export function namesOver(model: LinearModel, settings: NameSettings): LinearModel {
  if (!settings.inversion && !settings.sameBase) return model;
  const key = `${Number(settings.inversion)}${Number(settings.sameBase)}`;
  let known = done.get(model);
  if (!known) done.set(model, (known = new Map()));
  let over = known.get(key);
  if (!over) known.set(key, (over = build(model, { inversion: settings.inversion, sameBase: settings.sameBase })));
  return over;
}

function build(model: LinearModel, settings: NameSettings): LinearModel {
  let changed = false;
  const lanes: LinearLane[] = model.lanes.map((lane) => {
    if (lane.isReference) return lane;
    let laneChanged = false;
    const rows = lane.rows.map((row) => {
      const over = rowOver(row, settings);
      if (over !== row) laneChanged = true;
      return over;
    });
    if (!laneChanged) return lane;
    changed = true;
    return { ...lane, rows };
  });
  return changed ? { ...model, lanes } : model;
}
