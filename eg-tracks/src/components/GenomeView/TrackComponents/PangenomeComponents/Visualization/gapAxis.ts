import type { LinearLane, PlacedPart, Row } from "./linearModel";
import { lanePieces } from "./rowsShown";

/* ══════════════════════════════════════════════════════════════════════════
   "Show gaps" in the linear view (PLAN-tracks-gaps.md stage 3, in
   eg3/claude-memory): the arithmetic, with no drawing in it.

   A gap is room let into the reference before the base at `ref`, where a
   drawn row has an insertion: bases the reference does not have. It is as
   long as the longest insertion any drawn row has there, and every row
   shares it, as the rows of a genome-align track share theirs. The
   reference has no bases in a gap.

   With no gaps this file changes nothing: every function here gives back
   what it was given.

   Removed on 2026-12-04 (the user: "I want to remove show gap, it causes
   too many bugs, especially when insertion are large") and brought back the
   same day ("bring back show gaps"), with two changes:
   - a gap is opened only for a mark that is drawn: one of a pass's marks
     inside the piece of the haplotype's line it is drawn in (rowsShown.ts);
     a pass left out of the line, or a mark outside its pass's pieces, opens
     nothing. The piece holding a place owns the gap before it;
   - a gap was never more than a twelfth of the band. Dropped the next day
     (the user, 2026-12-05: "can you not limit insertion size? just create
     it like how you would a genomealign gap").

   Since 2026-12-05 an insertion with more bases than the view holds opens
   no gap (the user: "if theres a insertion or delins that has a bp bigger
   then the view bp, we don't include it in the ref gap"). It stays what it
   is with the gaps off: a mark at its place, its size beside it, its bases
   in its card. A deletion-insertion's own bases are such a mark (rule C,
   alignment.ts), so the same holds for it. A gap is otherwise as long as
   its insertion, and the view is squeezed to hold it, as a genome-align
   track's is.
   ══════════════════════════════════════════════════════════════════════════ */

/** Room let into the reference before the base at `ref`, in bases. */
export interface AxisGap {
  ref: number;
  len: number;
}

/** A mark that gets room when the gaps are shown: an insertion. Not the
    bases at a walk's end before it turns back (`jump`), which are placed
    nowhere on the reference. */
export const takesRoom = (part: PlacedPart): boolean => part.kind === "mark" && part.len > 0 && !part.jump;

/** A row's insertions by place: reference position -> its bases there
    (marks at one place are laid one after the other, so they add up). An
    insertion of more than `most` bases is left out: it gets no room. */
export function rowInsertions(row: Pick<Row, "parts">, most = Infinity): Map<number, number> {
  const out = new Map<number, number>();
  for (const part of row.parts) if (takesRoom(part) && part.len <= most) out.set(part.ref, (out.get(part.ref) ?? 0) + part.len);
  return out;
}

/**
 * The gaps a band's drawn rows ask for: one per place, as long as the
 * longest insertion drawn there, in reference order. `most` is the view's
 * width in bases: an insertion with more bases than that opens no gap and
 * adds to none (each insertion is judged on its own; two at one place in a
 * row still add up). Only marks the view draws by default count:
 * a pass's marks inside its pieces of the haplotype's line (rowsShown.ts
 * lanePieces); a mark at a piece's end counts where no piece starts there
 * (the piece holding a place owns the gap before it). Rows shown with
 * "+N copies" add none: the band is laid out before that choice. Only
 * places strictly inside `from`-`to`, so the band starts and ends at a
 * base of the reference.
 */
export function gapsOf(lanes: ReadonlyArray<LinearLane>, from = -Infinity, to = Infinity, most = Infinity): AxisGap[] {
  const longest = new Map<number, number>();
  for (const lane of lanes) {
    if (lane.isReference) continue;
    const pieces = lanePieces(lane);
    for (const piece of pieces) {
      const row = lane.rows[piece.row];
      if (!row) continue;
      const nextHere = pieces.some((other) => other.from === piece.to);
      for (const [ref, len] of rowInsertions(row, most)) {
        if (!(ref >= piece.from && (ref < piece.to || (ref === piece.to && !nextHere)))) continue;
        if (!(ref > from && ref < to)) continue;
        if (len > (longest.get(ref) ?? 0)) longest.set(ref, len);
      }
    }
  }
  return [...longest].map(([ref, len]) => ({ ref, len })).sort((a, b) => a.ref - b.ref);
}

/** The room the gaps make, counted along the reference. */
export interface GapRoom {
  gaps: ReadonlyArray<AxisGap>;
  /** All the gaps' bases. */
  total: number;
  /** The room before reference position `bp`: every gap before it, and the
      gap at it too when `after` (the base at `bp` is drawn after its gap). */
  before: (bp: number, after: boolean) => number;
  /** The gap at this place, if there is one. */
  at: (ref: number) => AxisGap | null;
}

const NO_ROOM: GapRoom = { gaps: [], total: 0, before: () => 0, at: () => null };

/** `gaps` in reference order, one a place. */
export function gapRoom(gaps: ReadonlyArray<AxisGap> | undefined): GapRoom {
  if (!gaps?.length) return NO_ROOM;
  const refs = gaps.map((gap) => gap.ref);
  const sums: number[] = [];
  let sum = 0;
  for (const gap of gaps) sums.push((sum += gap.len));
  /* How many gaps have ref < bp. */
  const below = (bp: number) => {
    let lo = 0;
    let hi = refs.length;
    while (lo < hi) {
      const mid = (lo + hi) >> 1;
      if (refs[mid] < bp) lo = mid + 1;
      else hi = mid;
    }
    return lo;
  };
  return {
    gaps,
    total: sum,
    before: (bp, after) => {
      let k = below(bp);
      if (after && k < refs.length && refs[k] === bp) k += 1;
      return k > 0 ? sums[k - 1] : 0;
    },
    at: (ref) => {
      const k = below(ref);
      return k < refs.length && refs[k] === ref ? gaps[k] : null;
    },
  };
}

/** The reference from `from` to `to` in the stretches the gaps cut it
    into: a gap strictly inside ends one stretch and starts the next. */
export function piecesOf(from: number, to: number, gaps: ReadonlyArray<AxisGap>): Array<[number, number]> {
  const out: Array<[number, number]> = [];
  let at = from;
  for (const gap of gaps) {
    if (gap.ref <= at) continue;
    if (gap.ref >= to) break;
    out.push([at, gap.ref]);
    at = gap.ref;
  }
  if (to > at) out.push([at, to]);
  return out;
}

/** The kinds cut at a gap: a stretch that reads the reference base for
    base. A white (the row has no bases there, on either side of the gap or
    in it) and a deletion-insertion (its bases stand for the whole stretch)
    stay whole and run across the gap. */
const CUT = new Set<PlacedPart["kind"]>(["match", "inverted"]);

/**
 * A row with its parts cut where a gap falls strictly inside one, so that
 * no part drawn base for base has room let into its middle. A piece keeps
 * its true reference position and its own bases; a site's mark stays on
 * the first piece only. The same row when nothing is cut.
 */
export function splitRow<R extends Pick<Row, "parts">>(row: R, gaps: ReadonlyArray<AxisGap>): R {
  if (!gaps.length) return row;
  let cut = false;
  const parts: PlacedPart[] = [];
  for (const part of row.parts) {
    const pieces = CUT.has(part.kind) && part.len > 1 ? piecesOf(part.ref, part.ref + part.len, gaps) : null;
    if (!pieces || pieces.length < 2) {
      parts.push(part);
      continue;
    }
    cut = true;
    /* Base for base: a piece's own bases are its share of the part's. An
       inverted block's own bases need not be as many as its reference's
       (its inside parts say where each is); it keeps them whole. */
    const exact = !!part.own && part.own.to - part.own.from === part.len;
    pieces.forEach(([a, b], k) => {
      const off = a - part.ref;
      const len = b - a;
      const piece: PlacedPart = { ...part, ref: a, len };
      if (part.seq !== undefined) piece.seq = part.seq.slice(off, off + len);
      if (exact && part.own) {
        piece.own = part.own.reverse
          ? { from: part.own.to - off - len, to: part.own.to - off, reverse: true }
          : { from: part.own.from + off, to: part.own.from + off + len, reverse: false };
      }
      /* One site mark and one bullet a part, on its first piece. */
      if (k > 0) {
        delete piece.nested;
        delete piece.inSite;
        delete piece.inCopies;
      }
      parts.push(piece);
    });
  }
  return cut ? { ...row, parts } : row;
}

/* ── The scale on screen, for the toolbar ────────────────────────────────
   With the gaps shown the view is squeezed to hold them, so a base is
   narrower than the region's width over the window's says. The drawing
   knows the scale it was drawn at (linearAxis.ts) and says it here; the
   toolbar's readout and its key to the greys read it (PangenomeViewSwitch).
   Null while no row is drawn with the gaps shown. */
let shownScale: number | null = null;
const scaleListeners = new Set<() => void>();
/** Said by a haplotype's drawing: its pixels a base with the gaps shown,
    or null when it is drawn without them. */
export function publishGapScale(scale: number | null): void {
  if (scale === shownScale) return;
  shownScale = scale;
  for (const listener of [...scaleListeners]) listener();
}
export const subscribeGapScale = (listener: () => void) => {
  scaleListeners.add(listener);
  return () => {
    scaleListeners.delete(listener);
  };
};
export const gapScale = () => shownScale;
