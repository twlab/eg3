import { MARK_INK, MULTIALLELIC_INK, NESTED_INK } from "./Visualization/BarCanvas";
import { CHIP_FILL } from "./Visualization/chipKind";
import { setVariantShow, useVariantShow } from "./Visualization/variantShow";
import type { ShowKey, VariantShow } from "./Visualization/variantShow";

/* ══════════════════════════════════════════════════════════════════════════
   The linear view's "Show" switches in the toolbar (variantShow.ts; the
   user, 2026-12-07: "Add options there, to show variants or not. show
   Insertion, show nested, show multi, show delins, show snv, etc. Let
   user turn them off and on"). One for all, then one a kind, each with
   the colour the view draws that kind in.
   ══════════════════════════════════════════════════════════════════════════ */

/** The arrows' colour on a bar (BarCanvas.tsx STRAND_INK), solid here. */
const INVERSION_INK = "#555555";

const KINDS: Array<{ key: ShowKey; label: string; ink: string; title: string }> = [
  { key: "snv", label: "SNV", ink: CHIP_FILL.SNV, title: "A substitution of one base (SNV): its chip under the changed base, and its tick zoomed out" },
  { key: "delins", label: "Delins", ink: CHIP_FILL.delins, title: "A delins, an MNV among them: the chips under its changed bases, and its tick zoomed out" },
  { key: "insertion", label: "Insertion", ink: MARK_INK, title: "An insertion: its marker and size over the bar, and its line zoomed out" },
  { key: "multiallelic", label: "Multiallelic", ink: MULTIALLELIC_INK, title: "A multiallelic site: its lines down the rows, its roof over the reference and its markers" },
  { key: "nested", label: "Nested", ink: NESTED_INK, title: "A nested site: its lines down the rows, its roof over the reference and its markers" },
  /* The user, 2026-12-08: "another option to show/hide delins reversed". */
  {
    key: "inversion",
    label: "Inversion",
    ink: INVERSION_INK,
    title:
      "A delins whose bases are the reference's reverse complement, which HGVS names an inversion (found from bases; Base checks): its arrows and outline, and its tick zoomed out. A stretch the graph itself reads on the other strand is always drawn",
  },
];

export default function VariantShowSwitches({ fontSize }: { fontSize: number }) {
  const show = useVariantShow();
  const size = `${Math.max(12, fontSize - 1)}px`;
  const flip = (key: keyof VariantShow) => setVariantShow({ ...show, [key]: !show[key] });
  const style = (on: boolean, faint: boolean) => ({
    fontSize: size,
    border: on ? "1px solid #1d4ed8" : "1px solid #d1d5db",
    backgroundColor: on ? "#eff6ff" : "transparent",
    color: on ? "#1d4ed8" : "var(--font-color)",
    opacity: faint ? 0.45 : 1,
  });
  return (
    <span className="pgv-show flex items-center gap-1 px-1" role="group" aria-label="Show variants" style={{ flexWrap: "wrap" }}>
      <span style={{ fontSize: size, color: "var(--font-color)" }}>Show</span>
      <button
        type="button"
        role="switch"
        aria-checked={show.all}
        data-show="all"
        className="pgv-show-switch rounded-xs px-2 py-0.5 cursor-pointer transition-colors"
        title={show.all ? "The variants are marked. Click to hide every kind at once; each kind keeps its own setting." : "No variant is marked. Click to show the kinds that are switched on."}
        onClick={() => flip("all")}
        style={style(show.all, false)}
      >
        Variants
      </button>
      {KINDS.map(({ key, label, ink, title }) => (
        <button
          key={key}
          type="button"
          role="switch"
          aria-checked={show[key]}
          data-show={key}
          className="pgv-show-switch flex items-center gap-1 rounded-xs px-2 py-0.5 cursor-pointer transition-colors"
          title={`${title}. ${show[key] ? "Shown" : "Hidden"}${show.all ? "" : "; all variants are switched off"}.`}
          onClick={() => flip(key)}
          style={style(show[key], !show.all)}
        >
          <span style={{ width: 9, height: 9, borderRadius: 1, backgroundColor: ink, display: "inline-block" }} />
          {label}
        </button>
      ))}
    </span>
  );
}
