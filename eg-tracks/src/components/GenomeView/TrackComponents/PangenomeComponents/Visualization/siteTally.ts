import { useSyncExternalStore } from "react";
import type { Carriers } from "../../../../../getRemoteData/gbz/subgraph";
import { forgetLinearModel } from "./linearModel";

/* ══════════════════════════════════════════════════════════════════════════
   The site tally arriving after the rows (PLAN-rows-first.md).

   The linear and tube views' fetch answers without `carriers` - how every
   haplotype of the band reads each site, about half of a wide band's query -
   and the worker runs that when asked. The rows are drawn from the first
   reply; when the tally arrives it is put on the same result, the result's
   linear model is forgotten so that it is built again with its site marks,
   exactly as a one-step reply's is, and every drawing that asked to be told
   is drawn again.
   ══════════════════════════════════════════════════════════════════════════ */

/** The results whose tally is on its way. */
const pending = new WeakSet<object>();
const listeners = new Set<() => void>();
/* Goes up whenever a tally arrives or fails: what the drawings watch. */
let version = 0;
/* In development, how many are on their way, on the window: the browser
   checks wait for none before they read the marks. */
let waiting = 0;
const tell = () => {
  version += 1;
  if (import.meta.env?.DEV && typeof window !== "undefined") {
    (window as unknown as { __pgvTallyPending?: number }).__pgvTallyPending = waiting;
  }
  for (const listener of [...listeners]) listener();
};

/** Marks a result's tally as on its way and takes it in when `fetched`
    gives it. A tally the worker no longer holds, or a failed request, leaves
    the rows as they are, without site marks. */
export function awaitTally(result: object, fetched: Promise<Carriers | null>): void {
  pending.add(result);
  waiting += 1;
  tell();
  fetched
    .then((carriers) => {
      if (carriers) {
        (result as { carriers?: Carriers }).carriers = carriers;
        forgetLinearModel(result);
      }
    })
    .catch((error) => {
      console.error("The site tally could not be fetched:", error);
    })
    .finally(() => {
      pending.delete(result);
      waiting -= 1;
      tell();
    });
}

/** Whether a result's site tally is still on its way. */
export const tallyPending = (result: unknown): boolean => !!result && typeof result === "object" && pending.has(result);

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};
/** Re-renders the caller whenever a tally arrives; returns a number that
    changes then, for a memo to depend on. */
export function useTallies(): number {
  return useSyncExternalStore(
    subscribe,
    () => version,
    () => version,
  );
}
