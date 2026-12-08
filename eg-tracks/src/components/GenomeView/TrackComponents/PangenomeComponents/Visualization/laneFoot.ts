import { useSyncExternalStore } from "react";

/* ══════════════════════════════════════════════════════════════════════════
   The room a haplotype's legend adds under its bars (the user, 2026-12-08:
   "in pb increase the bar height till it reach the bottom").

   In the legend column a lane's words (LaneLegend.tsx) may need more than
   its rows: a long contig, "reverse", "and 2 more pieces", "+4 copies", the
   note. The lane's track is then taller than its drawing, and it was white
   under the bars. LaneLegend says here by how much; the lane's drawing
   takes it (VisualizationContainer.tsx's shell, LinearView.tsx's last row),
   so its bars reach the track's foot.

   Never put into the drawing's own height (linearHeight), which the legend
   measures its room from: the room would then undo itself.

   One value a haplotype, by its name.
   ══════════════════════════════════════════════════════════════════════════ */

const feet = new Map<string, number>();
const listeners = new Set<() => void>();

/** The room under `name`'s lane, in px; 0 when none. */
export const laneFoot = (name: string): number => feet.get(name) ?? 0;

/** The room under `name`'s lane is now `room` px (none under half a pixel). */
export function setLaneFoot(name: string, room: number): void {
  const next = room > 0.5 ? Math.round(room * 10) / 10 : 0;
  if (laneFoot(name) === next) return;
  if (next > 0) feet.set(name, next);
  else feet.delete(name);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** The room under `name`'s lane; the caller is drawn again when it changes. */
export function useLaneFoot(name: string | null | undefined): number {
  return useSyncExternalStore(
    subscribe,
    () => (name ? laneFoot(name) : 0),
    () => 0,
  );
}
