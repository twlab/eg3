import { usePangenomeView } from "./Visualization/pangenomeViewState";
import { blockTone } from "./Visualization/blockColor";

import "./TubeNames.css";

/* ══════════════════════════════════════════════════════════════════════════
   The tube map's names: after "CHM13", over the drawing's top-left corner,
   a label for each haplotype drawn, with a stroke of its tube's colour
   (2026-12-07; PLAN-tube.md had the names as an open item since the tubes
   became rows). Until then a tube could only be told by hovering it.

   One label a haplotype, in the order of the tubes: its rows are tubes of
   one colour, so one name says them all. SOLID, as every label over data
   is (TrackHeader.css). They take no pointer: the line is over the room
   the layout leaves at the top (tubeLayout.ts TUBE_TOP_PAD), not over a
   box, and the reference's label lets the pointer through too.

   Only in the tube view. The linear view names each haplotype on its own
   bar, and the variants view draws walks by how many read them, not by
   whose they are.
   ══════════════════════════════════════════════════════════════════════════ */

/** The most names written out; past it, how many more there are. */
const MOST = 8;

export default function TubeNames() {
  const view = usePangenomeView();
  /* Not from the linear view's model, still published for one render after
     the switch: its lanes are built when read (PublishedModel.deferred). */
  if (!view || view.mode !== "tube" || !view.model || view.model.deferred) return null;
  const names: Array<{ label: string; color: string }> = [];
  for (const lane of view.model.lanes) {
    if (lane.isReference || names.some((name) => name.label === lane.label)) continue;
    names.push({ label: lane.label, color: lane.color });
  }
  if (!names.length) return null;
  return (
    <>
      {names.slice(0, MOST).map((name) => (
        <span key={name.label} className="TrackHeader-glass TubeNames-name" title={name.label}>
          <span className="TubeNames-stroke" style={{ background: blockTone(name.color) }} />
          {name.label}
        </span>
      ))}
      {names.length > MOST && (
        <span className="TrackHeader-glass TubeNames-name" title={names.slice(MOST).map((name) => name.label).join("\n")}>
          +{names.length - MOST} more
        </span>
      )}
    </>
  );
}
