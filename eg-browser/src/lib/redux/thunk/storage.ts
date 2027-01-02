import { hasStorageHeadroom } from "@/lib/utils/storageManager";
import { setStorageHeadroom } from "../slices/utilitySlice";
import type { AppDispatch, RootState } from "../createStore";

/**
 * How much room must be left before the early warning goes up: 10% free, i.e.
 * roughly 90% full.
 */
export const STORAGE_WARNING_HEADROOM = 0.1;

/**
 * Measure how much room localStorage has left and raise (or drop) the early
 * warning accordingly.
 *
 * Cheap enough to run whenever the session set changes, and no cheaper: it
 * writes a probe proportional to current usage, so it is deliberately kept off
 * the persist tick.
 */
export const checkStorageHeadroom =
  () =>
  (dispatch: AppDispatch, getState: () => RootState): void => {
    // Already failing writes — the full banner covers it, and a probe would
    // only fail too.
    if (getState().utility.storageFull) return;
    dispatch(setStorageHeadroom(hasStorageHeadroom(STORAGE_WARNING_HEADROOM)));
  };
