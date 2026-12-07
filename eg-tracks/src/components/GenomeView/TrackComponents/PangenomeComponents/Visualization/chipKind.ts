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

/** A chip's ground, by kind. Solid colours. The user, 2026-12-07, late:
    "pastel blue for snv and darker blue for ... delins/mnvs" (greens for
    some hours before, on the user's word too; then insertion went back
    to its green and the chips to blue). SNV (written substitution): a
    pastel blue, made "a bit darker" the same night (#93C5FD at first).
    MNV and delins (both written delins: one name, one
    colour): a dark blue. The two hexes are my picks. The pastel's hue,
    213, is in the stretch no haplotype's bar takes (pastelColor leaves
    188-213 to the reference), so a bar is seldom near it, where the
    pastel green had 13 in 100 of the possible bars near it. */
export const CHIP_FILL: Record<ChipKind, string> = {
  SNV: "#60A5FA",
  MNV: "#1E40AF",
  delins: "#1E40AF",
};
/** The letter on a chip: dark on the pastel, white on the dark blue. */
export const CHIP_LETTER: Record<ChipKind, string> = {
  SNV: "#172554",
  MNV: "#ffffff",
  delins: "#ffffff",
};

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
