import { createSelector } from "@reduxjs/toolkit";
import { sessionKey } from "../rememberedFiles/tracks";
import type { AppDispatch, AppStore, RootState } from "./createStore";
import { unchangedForDeletion } from "./sharedSessions";
import { deleteSessions, selectCurrentSessionId, selectSessions } from "./slices/browserSlice";
import { setPendingDeletion } from "./slices/navigationSlice";
import { showNotice } from "./slices/utilitySlice";

export const undoSeconds = 15;
export const selectPendingDeletion = (state: RootState) => state.navigation.pendingDeletion;

// Leave the actual library untouched during the grace period. Removing
// even a single row disposes its live FASTA reader and remembered files.
const targetsForDeletion = createSelector(
  [selectPendingDeletion, selectSessions, selectCurrentSessionId],
  (pending, sessions, active) => {
    if (!pending) return [];
    const keys = new Set(pending.keys);
    return sessions.filter(row => row.id !== active && keys.has(sessionKey(row)));
  },
);

const none: ReturnType<typeof selectSessions> = [];
export const selectDeletingSessions = (state: RootState) =>
  selectPendingDeletion(state) ? targetsForDeletion(state) : none;
export const selectDeletionCount = (state: RootState) => selectDeletingSessions(state).length;
export const selectVisibleSessions = createSelector(
  [selectSessions, selectDeletingSessions],
  (sessions, hidden) => {
    if (!hidden.length) return sessions;
    const skip = new Set(hidden);
    return sessions.filter(row => !skip.has(row));
  },
);

function verifiedTargets(
  dispatch: AppDispatch,
  getState: () => RootState,
  targets: ReturnType<typeof selectSessions>,
) {
  const rows = unchangedForDeletion(getState, targets);
  const kept = targets.length - rows.length;
  if (kept) {
    dispatch(showNotice({
      level: "info",
      message: `We kept ${kept} ${kept === 1 ? "session" : "sessions"} that changed in another tab or could not be verified. ` +
        "Open a new tab to review the latest saved views.",
    }));
  }
  return rows;
}

export const stageSessionDeletion = (ids: string[]) =>
  (dispatch: AppDispatch, getState: () => RootState) => {
    const state = getState();
    const selected = new Set(ids);
    const targets = selectVisibleSessions(state).filter(row =>
      row.id !== selectCurrentSessionId(state) && selected.has(row.id));
    const rows = verifiedTargets(dispatch, getState, targets);
    if (!rows.length) return;
    // A second batch extends the same Undo instead of losing the first.
    dispatch(setPendingDeletion({
      keys: [...selectDeletingSessions(state), ...rows].map(sessionKey),
      expiresAt: Date.now() + undoSeconds * 1000,
    }));
  };

export const undoSessionDeletion = () => setPendingDeletion(null);

export const keepUpdatedSession = (id: string) =>
  (dispatch: AppDispatch, getState: () => RootState) => {
    const state = getState();
    const pending = selectPendingDeletion(state);
    if (!pending) return;
    const targets = selectDeletingSessions(state);
    if (!targets.some(row => row.id === id)) return;
    const keys = targets.filter(row => row.id !== id).map(sessionKey);
    dispatch(setPendingDeletion(keys.length ? { ...pending, keys } : null));
    dispatch(showNotice({
      level: "info",
      message: "Another tab updated a session marked for deletion. We kept it. Reload to see the latest view.",
    }));
  };

export const commitSessionDeletion = () =>
  (dispatch: AppDispatch, getState: () => RootState) => {
    const rows = verifiedTargets(dispatch, getState, selectDeletingSessions(getState()));
    if (rows.length) {
      dispatch(deleteSessions(rows.map(row => row.id)));
    }
    dispatch(setPendingDeletion(null));
  };

// One timer per store, independent of panel visibility and React renders.
// Run the final flush immediately, including when leaving the page.
export function watchSessionDeletion(store: AppStore, flush: () => void) {
  const dispatch = store.dispatch as AppDispatch;
  let current: ReturnType<typeof selectPendingDeletion> = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const finish = () => {
    if (current) dispatch(commitSessionDeletion());
  };
  const sync = () => {
    const next = selectPendingDeletion(store.getState());
    if (current === next) return;
    clearTimeout(timer);
    current = next;
    if (next) timer = setTimeout(finish, Math.max(0, next.expiresAt - Date.now()));
    else flush();
  };
  const unsubscribe = store.subscribe(sync);
  sync();
  window.addEventListener("pagehide", finish);
  return () => {
    unsubscribe();
    clearTimeout(timer);
    window.removeEventListener("pagehide", finish);
  };
}
