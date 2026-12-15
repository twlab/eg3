import { useEffect, useState } from "react";

import { loadHprcCatalog } from "../../core/hprc/hprcCatalog";
import type { HprcTrack } from "../../core/hprc/hprcCatalog";

/* ══════════════════════════════════════════════════════════════════════════
   The HPRC's track list for the grid of section 4: not asked for, loading,
   loaded, or why it did not load.

   It is one table of every sample's tracks, fetched once a visit
   (hprcCatalog.ts keeps it), and asked for when a reference it knows is
   chosen - so the grid's cells are ready by the time a haplotype is picked.
   ══════════════════════════════════════════════════════════════════════════ */

export function useHprcCatalog(wanted: boolean) {
  const [catalog, setCatalog] = useState<HprcTrack[] | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  useEffect(() => {
    if (!wanted || catalog) return;
    let live = true;
    setProblem(null);
    loadHprcCatalog()
      .then((loaded) => live && setCatalog(loaded))
      .catch(
        (error) =>
          live && setProblem(error instanceof Error ? error.message : String(error)),
      );
    return () => {
      live = false;
    };
  }, [wanted, catalog]);
  return { catalog, problem };
}
