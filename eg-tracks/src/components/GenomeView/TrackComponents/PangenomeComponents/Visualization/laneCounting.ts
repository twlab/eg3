import { useSyncExternalStore } from "react";

/* ══════════════════════════════════════════════════════════════════════════
   Whether a haplotype's sites are being counted (the user, 2026-12-08: "by
   counting piece i meant the counting sites. instead of its own header,
   just after loading view change text to counting sites instead and remove
   the counting sites draw").

   The band's site tally (siteTally.ts) comes after the band is drawn. Until
   2026-12-08 a pill at the right of the view said "counting sites…" over
   each haplotype's row (VisualizationContainer.tsx). Now the drawing says
   here whether its haplotype's sites are being counted, and the header line
   beside the legend column shows a chip, where the loading chip was
   (TrackFactory.tsx, LaneRegions.tsx). One value a haplotype, by its name.
   ══════════════════════════════════════════════════════════════════════════ */

const counting = new Set<string>();
const listeners = new Set<() => void>();

/** Whether `name`'s sites are being counted. */
export const laneCounting = (name: string): boolean => counting.has(name);

export function setLaneCounting(name: string, on: boolean): void {
  if (counting.has(name) === on) return;
  if (on) counting.add(name);
  else counting.delete(name);
  for (const listener of [...listeners]) listener();
}

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};

/** Whether `name`'s sites are being counted; the caller is drawn again when that changes. */
export function useLaneCounting(name: string | null | undefined): boolean {
  return useSyncExternalStore(
    subscribe,
    () => (name ? laneCounting(name) : false),
    () => false,
  );
}
