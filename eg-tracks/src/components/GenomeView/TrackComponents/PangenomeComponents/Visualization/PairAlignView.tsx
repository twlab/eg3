import type { ReactNode } from "react";
import type { PairWindow } from "./pairAlign";

/* ══════════════════════════════════════════════════════════════════════════
   The bases round the pointer on a card: the reference's row over the
   haplotype's, a set number of columns in one row each (pairAlign.ts).

   Laid out as eg3's genomealign popup is (AlignmentCoordinate.tsx; the
   user, 2026-12-26): the reference's name and the place under the pointer,
   its row between its first and last coordinate, a "|" under every base
   both hold the same, the haplotype's row between its own two coordinates,
   and its name and place. The bases under the pointer's pixel are
   highlighted down the three rows, in genomealign's coral.
   ══════════════════════════════════════════════════════════════════════════ */

export interface PairCard {
  data: PairWindow;
  /** The two name lines: the reference's over its row, the haplotype's
      under its own. */
  refLine: ReactNode;
  /** The line under the rows; nothing where the card has none. */
  hapLine?: ReactNode;
  /** The reference's own card (RefBar.tsx): its row alone, in the middle
      of the three rows' room. */
  single?: boolean;
  /** The node the haplotype's walk reads just before the node under the
      pointer and the one it reads just after, as drawn: left of it and
      right of it. One line under the rows, each at its own end of them
      (the user, 2026-12-27: "rework how before and after is shown, it
      needs to incorporate better with the new popup without cluttering
      it"; 2026-12-28: "it should only show the node walk of the hap that
      was clicked on"). Null where the row holds no step on that side. */
  sides?: { before: ReactNode; after: ReactNode };
}

/** The narrowest a card with the block is drawn: two coordinates of eleven
    figures and the columns between them, in the card's padding. */
export const PAIR_CARD_WIDTH = 430;
/** The same for a card of more columns (pairAlign.ts pairCols): a column
    of the rows' font is nine pixels at its widest. */
export const pairCardWidth = (cols: number) => PAIR_CARD_WIDTH + Math.max(0, cols - 21) * 9;

/** A row's letters with the highlighted columns picked out. */
const row = (letters: string, [from, to]: [number, number]) => (
  <span className="pgv-pair-seq">
    {letters.slice(0, from)}
    <span className="pgv-pair-at">{letters.slice(from, to)}</span>
    {letters.slice(to)}
  </span>
);

/* Every part has its room whether the card fills it or not - the two name
   lines, three rows, the foot - so every card with the bases is the same
   height (the user, 2026-12-28: "insertion popup has a different height
   sometimes make them consistent, make the height the same for the
   popups"). */
export function PairAlign({ data, refLine, hapLine, single, sides }: PairCard) {
  const side = (one: ReactNode) => <span className="pgv-pair-side-item">{one ?? <span className="pgv-pair-side-none">none loaded</span>}</span>;
  const end = (ends: [number, number] | null, k: 0 | 1) => (ends ? ends[k].toLocaleString() : "");
  return (
    <div className="pgv-pair">
      <div className="pgv-pair-name">{refLine}</div>
      <div className="pgv-pair-rows">
        <span className="pgv-pair-num pgv-pair-num-left">{end(data.refEnds, 0)}</span>
        {row(data.ref, data.mark)}
        <span className="pgv-pair-num">{end(data.refEnds, 1)}</span>
        {!single && (
          <>
            <span />
            {row(data.ticks, data.mark)}
            <span />
            <span className="pgv-pair-num pgv-pair-num-left">{end(data.ownEnds, 0)}</span>
            {row(data.hap, data.mark)}
            <span className="pgv-pair-num">{end(data.ownEnds, 1)}</span>
          </>
        )}
      </div>
      <div className="pgv-pair-name">{hapLine}</div>
      <div className="pgv-pair-sides">
        {sides && (
          <>
            <div className="pgv-pair-side">
              <span className="pgv-pair-side-head">◂ before</span> {side(sides.before)}
            </div>
            <div className="pgv-pair-side pgv-pair-side-after">
              {side(sides.after)} <span className="pgv-pair-side-head">after ▸</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
