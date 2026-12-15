import { useCallback, useRef, useState } from "react";

import { localPathBounds } from "wuepgg3-track";
import type { DatabaseSummary, HaplotypeSummary } from "wuepgg3-track";

import { rangeOf } from "./homeLogic";
import type { ContigRange } from "./homeLogic";

/* ══════════════════════════════════════════════════════════════════════════
   A reference contig's range in the graph, asked once each and kept.

   Each is a walk to the end of its path, record by record - over the
   network for a hosted file. Measuring every one at the open took minutes
   on HPRC release 2, and Open waited behind them in the worker. So a range
   is measured when the page first needs it, and kept for the bar, the
   place's checks and Open to reuse.
   ══════════════════════════════════════════════════════════════════════════ */

const keyOf = (database: string, path: { sample: string; contig: string }) =>
  `${database}|${path.sample}#${path.contig}`;

export function useContigRanges(summary: DatabaseSummary | null) {
  /* Null where a path was measured and has no range here. */
  const [ranges, setRanges] = useState<Record<string, ContigRange | null>>({});
  const asked = useRef(new Map<string, Promise<ContigRange | null>>());

  /** The range of one of the file's indexed paths: measured the first time,
      the same answer after. */
  const measure = useCallback(
    (path: HaplotypeSummary): Promise<ContigRange | null> => {
      if (!summary) return Promise.resolve(null);
      const key = keyOf(summary.id, path);
      let answer = asked.current.get(key);
      if (!answer) {
        answer = localPathBounds(summary.id, path)
          .catch(() => null)
          .then((bounds) => {
            const range = bounds ? rangeOf(bounds) : null;
            setRanges((was) => ({ ...was, [key]: range }));
            return range;
          });
        asked.current.set(key, answer);
      }
      return answer;
    },
    [summary],
  );

  /** A range already measured; undefined while it is not. */
  const rangeFor = useCallback(
    (path: { sample: string; contig: string }) =>
      summary ? ranges[keyOf(summary.id, path)] : undefined,
    [summary, ranges],
  );

  return { measure, rangeFor };
}
