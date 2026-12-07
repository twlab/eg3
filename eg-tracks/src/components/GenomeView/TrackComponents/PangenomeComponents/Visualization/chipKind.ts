import type { PlacedPart, RowBubble } from "./rowAlign";

/* ══════════════════════════════════════════════════════════════════════════
   The chip under a changed base, and what its colour says (the user,
   2026-12-06: "draw the background color of mnv and snv different").

   A changed base is a base of the haplotype drawn on a reference base it
   differs from (a "mismatch" part, placed by rule C). Its chip is the solid
   ground under its letter. Three kinds, told apart for sure by the class of
   the part's bubble and the part's length, never by reading bases:

     SNV     one base for one base (class substitution, one base). Written
             "substitution" since 2026-12-07 (baseNames.ts kindWord).
     MNV     two or more bases for as many, whatever the length (class
             substitution, more than one base; the user, 2026-12-06:
             "same length is always an mnv"). Written "delins" since
             2026-12-07, as HGVS names it.
     delins  the paired bases of a deletion-insertion whose two sides
             differ in length (class mismatch+gap): the bases rule C pairs
             from the left, before the gap.

   The names here are the code's. With the tool's same-base check on, a
   chip never stands on an unchanged base (baseNames.ts).

   The same kinds as the zoomed-out list's (bins.ts bubbleVariant: SNV,
   MNV, deletion-insertion), which chipKindCheck.ts holds this to.
   ══════════════════════════════════════════════════════════════════════════ */

export type ChipKind = "SNV" | "MNV" | "delins";

/** A chip's ground, by kind. Solid colours, a white letter on each.
    SNV: black, as every chip was until 2026-12-06. MNV: a strong blue, a
    hue no haplotype's bar has (pangenomeModel.ts pastelColor leaves the
    blues out) and no mark above the bars uses (green, red, yellow,
    violet). delins: the same blue since 2026-12-07, when MNV came to be
    written delins: one name, one colour (my pick; black until then). */
export const CHIP_FILL: Record<ChipKind, string> = {
  SNV: "#000000",
  MNV: "#1D4ED8",
  delins: "#1D4ED8",
};
export const CHIP_LETTER = "#ffffff";

/**
 * The kind of a part's chip; null for a part that has none. Without the
 * row's bubbles (a part built by hand in a test) the length alone decides.
 */
export function chipKindOf(
  part: Pick<PlacedPart, "kind" | "len" | "bubble">,
  bubbles?: ReadonlyArray<Pick<RowBubble, "cls">>,
): ChipKind | null {
  if (part.kind !== "mismatch") return null;
  const cls = part.bubble === null ? undefined : bubbles?.[part.bubble]?.cls;
  if (cls === "mismatch+gap") return "delins";
  return part.len === 1 ? "SNV" : "MNV";
}
