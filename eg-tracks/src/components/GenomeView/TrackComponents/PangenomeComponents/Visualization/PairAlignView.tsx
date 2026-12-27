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
  hapLine: ReactNode;
}

/** The narrowest a card with the block is drawn: two coordinates of eleven
    figures and the columns between them, in the card's padding. */
export const PAIR_CARD_WIDTH = 430;

/** A row's letters with the highlighted columns picked out. */
const row = (letters: string, [from, to]: [number, number]) => (
  <span className="pgv-pair-seq">
    {letters.slice(0, from)}
    <span className="pgv-pair-at">{letters.slice(from, to)}</span>
    {letters.slice(to)}
  </span>
);

export function PairAlign({ data, refLine, hapLine }: PairCard) {
  const end = (ends: [number, number] | null, k: 0 | 1) => (ends ? ends[k].toLocaleString() : "");
  return (
    <div className="pgv-pair">
      <div className="pgv-pair-name">{refLine}</div>
      <div className="pgv-pair-rows">
        <span className="pgv-pair-num pgv-pair-num-left">{end(data.refEnds, 0)}</span>
        {row(data.ref, data.mark)}
        <span className="pgv-pair-num">{end(data.refEnds, 1)}</span>
        <span />
        {row(data.ticks, data.mark)}
        <span />
        <span className="pgv-pair-num pgv-pair-num-left">{end(data.ownEnds, 0)}</span>
        {row(data.hap, data.mark)}
        <span className="pgv-pair-num">{end(data.ownEnds, 1)}</span>
      </div>
      <div className="pgv-pair-name">{hapLine}</div>
    </div>
  );
}
