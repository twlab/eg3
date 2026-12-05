import ChromosomeInterval from "../../../../../models/ChromosomeInterval";
import DisplayedRegionModel from "../../../../../models/DisplayedRegionModel";
import Feature, { REVERSE_STRAND_CHAR } from "../../../../../models/Feature";
import NavigationContext from "../../../../../models/NavigationContext";
import type { LinearLane, PlacedPart } from "./linearModel";
import { lanePieces } from "./rowsShown";
import { gapRoom, piecesOf, takesRoom } from "./gapAxis";
import type { AxisGap } from "./gapAxis";

/* ══════════════════════════════════════════════════════════════════════════
   Where a haplotype's own tracks are drawn in the linear view (its
   methylation, say: a track whose genome is `sample#haplotype`).
   PLAN-tracks-gaps.md stage 4 in eg3/claude-memory; the user, 2026-12-02:
   "For no gap it should just show the "in place" or whatever the copy in
   view is region for the tracks."

   A haplotype can pass through the band more than once, a row a pass
   (linearModel.ts), and the view draws only some of the rows by default
   (rowsShown.ts). The track is laid along the rows that are drawn, so the
   values under a bar are that bar's own:

   1. the haplotype's line by default is pieces, each a stretch of one pass
      (rowsShown.ts, since 2026-12-04); each piece is taken in turn;
   2. a piece claims its stretch of the reference for its pass (until
      2026-12-04 a drawn row claimed its whole span, `row.anchored`). A white
      inside it stays empty: another copy's values are not put where this
      copy has a deletion;
   3. inside its claim, each part with room on the bar (not a white, not a
      mark) gives a run: the haplotype's own bases, where the bar draws
      them. A stretch read on the other strand is a run read backwards: its
      highest coordinate is at its left. Such a stretch is in the row twice,
      as one block part (kind "inverted") and as the parts laid inside it
      by the same rule (rowAlign.ts); the inside parts are used, since they
      say where each base is, a deletion inside the stretch included;
   4. a mark's bases (an insertion) have no room on the reference's scale
      and are left out.

   With the gaps shown (gapAxis.ts; the user: "For show gap, the tracks
   should follow the gaps of the hap its following like adding tracks to a
   a genomealign track"; removed and brought back on 2026-12-04):

   5. a part with a gap inside it is laid in the stretches the gap cuts it
      into, each where the bar draws it, so the track is empty across the
      gap as the bar is;
   6. an insertion's bases are part of the track: they are laid in their
      gap, from its left, as the bar draws them, by the piece that owns the
      gap (the piece holding the place after it; at the line's end, the
      piece ending there). A row with a shorter insertion there, or none,
      has nothing in the rest of the gap; an insertion not drawn in a gap
      (longer than the view, so it opens none: gapAxis.ts) has none of its
      values on the track.

   Before 2026-12-02 the track was laid along the haplotype's first row,
   drawn or not: under a drawn third row the values were the first's.
   ══════════════════════════════════════════════════════════════════════════ */

/** A stretch of a haplotype's own bases along the band. */
export interface TrackRun {
  /** Where it starts across the band, in bases from the band's start, and
      how many bases it is. */
  at: number;
  len: number;
  /** The walk's contig, as the row names it. */
  contig: string;
  /** Its own coordinates, lowest first. */
  start: number;
  end: number;
  /** Read backwards: `end - 1` is the base at `at`. */
  reverse: boolean;
  /** The row it is from: its place among all the haplotype's rows. */
  row: number;
}

type Range = [number, number];

/** A part whose bases the track is laid along: with room on the bar, and
    not the block over a stretch read on the other strand, whose inside
    parts stand for it. */
const hasRoom = (part: PlacedPart): boolean => part.len > 0 && !!part.own && part.kind !== "white" && part.kind !== "mark" && part.kind !== "inverted";

/** What of `from`-`to` lies in none of `taken`, which are in order and
    apart. */
function free(from: number, to: number, taken: ReadonlyArray<Range>): Range[] {
  const out: Range[] = [];
  let at = from;
  for (const [t0, t1] of taken) {
    if (t1 <= at) continue;
    if (t0 >= to) break;
    if (t0 > at) out.push([at, t0]);
    at = Math.max(at, t1);
  }
  if (to > at) out.push([at, to]);
  return out;
}

/** `range` added to `taken`, kept in order and apart. */
function claim(taken: Range[], range: Range): Range[] {
  const out: Range[] = [];
  let [from, to] = range;
  for (const one of taken) {
    if (one[1] < from || one[0] > to) out.push(one);
    else {
      from = Math.min(from, one[0]);
      to = Math.max(to, one[1]);
    }
  }
  out.push([from, to]);
  return out.sort((p, q) => p[0] - q[0]);
}

/**
 * The runs a haplotype's track is drawn as, in order across the band.
 * `at` gives a reference position's place across the band in bases, or null
 * where the band does not hold it; `total` is the band's width in bases.
 * With `gaps` shown, both count the gaps: `at` is where the base at a
 * position is, after the gap at it.
 */
export function trackRuns(
  lane: LinearLane,
  at: (refBp: number) => number | null,
  total: number,
  gaps: ReadonlyArray<AxisGap> = [],
): TrackRun[] {
  const room = gapRoom(gaps);
  const pieces: TrackRun[] = [];
  let taken: Range[] = [];
  const linePieces = lanePieces(lane);
  for (const piece of linePieces) {
    const n = piece.row;
    const row = lane.rows[n];
    if (!row) continue;
    const spanFrom = at(piece.from);
    const spanTo = at(piece.to);
    if (spanFrom === null || spanTo === null) continue;
    /* The piece owns the gap before its first place, and the gap at its
       end only where no piece starts there. */
    const lead = room.at(piece.from)?.len ?? 0;
    const tail = linePieces.some((other) => other.from === piece.to) ? (room.at(piece.to)?.len ?? 0) : 0;
    const span: Range = [Math.max(0, spanFrom - lead), Math.min(total, spanTo - tail)];
    if (span[1] <= span[0]) continue;
    const mine = free(span[0], span[1], taken);
    taken = claim(taken, span);
    if (!mine.length) continue;
    /* `count` of a part's own bases from its `skip`-th, laid from place
       `from`, inside the row's claim. */
    const lay = (from: number, count: number, own: NonNullable<PlacedPart["own"]>, skip: number) => {
      for (const [m0, m1] of mine) {
        const p = Math.max(from, m0);
        const q = Math.min(from + count, m1);
        if (q <= p) continue;
        const into = skip + (p - from);
        const keep = q - p;
        /* Its own bases, lowest first. Read backwards, the part's left
           end is its highest coordinate. */
        const start = own.reverse ? own.to - into - keep : own.from + into;
        pieces.push({ at: p, len: keep, contig: row.contig, start, end: start + keep, reverse: own.reverse, row: n });
      }
    };
    /* The row's parts are in reference order. A part's bases behind what
       the row has laid already are left out, not laid twice. */
    let cursor = -Infinity;
    /* How much of each gap the row's insertions have filled so far. */
    const filled = new Map<number, number>();
    for (const part of row.parts) {
      if (room.total > 0 && takesRoom(part) && part.own) {
        const gap = room.at(part.ref);
        const after = gap ? at(part.ref) : null;
        if (!gap || after === null) continue;
        const done = filled.get(part.ref) ?? 0;
        const count = Math.min(part.len, part.own.to - part.own.from, gap.len - done);
        if (count <= 0 || count < part.len) continue;
        filled.set(part.ref, done + count);
        lay(after - gap.len + done, count, part.own, 0);
        continue;
      }
      if (!hasRoom(part)) continue;
      const own = part.own!;
      const length = Math.min(part.len, own.to - own.from);
      for (const [a, b] of piecesOf(part.ref, part.ref + length, room.gaps)) {
        const from = at(a);
        if (from === null) continue;
        const to = from + (b - a);
        const begin = Math.max(from, cursor);
        if (to <= begin) continue;
        cursor = to;
        lay(begin, to - begin, own, a - part.ref + (begin - from));
      }
    }
  }
  pieces.sort((p, q) => p.at - q.at);
  /* Joined where one goes on from the last, across the band and in the
     haplotype's own coordinates both. */
  const runs: TrackRun[] = [];
  for (const piece of pieces) {
    const last = runs[runs.length - 1];
    const follows =
      last &&
      last.row === piece.row &&
      last.contig === piece.contig &&
      last.reverse === piece.reverse &&
      last.at + last.len === piece.at &&
      (piece.reverse ? last.start === piece.end : last.end === piece.start);
    if (!follows) runs.push({ ...piece });
    else {
      last.len += piece.len;
      if (piece.reverse) last.start = piece.start;
      else last.end = piece.end;
    }
  }
  return runs;
}

/**
 * The region a haplotype's tracks are drawn across: the band's width, its
 * runs where they are and gaps everywhere else. `contigOf` names a run's
 * contig as the haplotype's own files do.
 */
export function trackRegion(
  key: string,
  runs: ReadonlyArray<TrackRun>,
  total: number,
  contigOf: (contig: string) => string = (contig) => contig,
): DisplayedRegionModel {
  const features: Feature[] = [];
  let cursor = 0;
  let gapCount = 0;
  for (const run of runs) {
    if (run.len <= 0 || run.at < cursor) continue;
    if (run.at > cursor) features.push(NavigationContext.makeGap(run.at - cursor, `gap ${++gapCount}`));
    const contig = contigOf(run.contig);
    features.push(
      new Feature(
        `${contig}:${run.start}-${run.end}`,
        new ChromosomeInterval(contig, run.start, run.end),
        run.reverse ? REVERSE_STRAND_CHAR : "",
      ),
    );
    cursor = run.at + run.len;
  }
  if (total > cursor || !features.length) features.push(NavigationContext.makeGap(Math.max(1, total - cursor), `gap ${++gapCount}`));
  return new DisplayedRegionModel(new NavigationContext(key, features), 0, total);
}
