import { combineReducers, configureStore } from "@reduxjs/toolkit";
import {
  persistStore,
  persistReducer,
  createMigrate,
  createTransform,
} from "redux-persist";
import { sharedSessionStorage } from "./sharedSessions";
import undoable, { ActionCreators, ActionTypes } from "redux-undo";
import isEqual from "lodash/isEqual";
import omit from "lodash/omit";

import { sessionKey } from "../rememberedFiles/tracks";
import { importRegionSets } from "./regionSets";
import browserReducer from "./slices/browserSlice";
import genomeHubReducer from "./slices/genomeHubSlice";
import navigationReducer from "./slices/navigationSlice";
import utilityReducer from "./slices/utilitySlice";
import hubReducer from "./slices/hubSlice";
import settingsReducer from "./slices/settingsSlice";
import searchReducer from "./slices/searchSlice";
import undoRedoReducer from "./slices/undoRedoSlice";
import {
  BrowserSession,
  deleteSessions,
  rememberPangenome,
  recoverSession,
  restoreLocalFiles,
  restoreSessions,
  setCurrentSession,
  updateCurrentSession,
} from "./slices/browserSlice";
import {
  clearStorageFull,
  reportStorageFull,
  showNotice,
  storageRecheckFailed,
} from "./slices/utilitySlice";
import { getSerializedSize } from "@/lib/utils/storageManager";
import tabPanelReducer from "./slices/tabPanelSlice";

// Local sessions live in the shared device library. Keep the active ID
// per tab so opening a second tab cannot reset the first tab's selection.
const browserTransform = (
  storeId: string,
  storage: ReturnType<typeof sharedSessionStorage>,
) => createTransform(
  // transform state on its way to being serialized and persisted
  (inboundState: any) => {
    const { present } = inboundState;
    try {
      sessionStorage.setItem("eg3:active:" + storeId, present.currentSession || "");
    } catch {
      // The shared library may still be available.
    }

    // RootLayout clears Undo on mount. Keep history in the running tab so
    // stale snapshots cannot retain deleted sessions or fill shared storage.
    storage.stage(present.sessions.entities);
    return undefined;
  },
  (outboundState: any) => {
    const present = outboundState?.present;
    if (!present) return outboundState;
    let id: string | null = null;
    try {
      id = sessionStorage.getItem("eg3:active:" + storeId);
      // Carry over an active tab from the previous version on first reload.
      if (id === null && sessionStorage.getItem("eg-browser-tab-active"))
        id = present.currentSession;
    } catch {
      // Fresh tabs and unavailable storage both start at the picker.
    }
    const currentSession = id && present.sessions?.entities?.[id] ? id : null;
    return { ...outboundState, present: { ...present, currentSession } };
  },
  { whitelist: ["browser"] },
);

const migrations = {
  1: (state: any) => {
    if (!state || !state.browser || state.browser?.present) {
      return state;
    }

    return {
      ...state,
      browser: {
        past: [],
        present: state.browser,
        future: [],
      },
    };
  },
  // Discard the preview's layout preference without resetting other settings.
  2: (state: any) => {
    if (state?.settings?.classicLayout === undefined) return state;
    return { ...state, settings: omit(state.settings, "classicLayout") };
  },
  // Normalize the same way as imported views, including snapshots reachable
  // by undo/redo. The stored JSON is freshly decoded before Redux receives it.
  3: (state: any) => {
    const history = state?.browser;
    if (!history?.present) return state;
    for (const snapshot of [history.present, ...history.past ?? [], ...history.future ?? []]) {
      for (const id of snapshot?.sessions?.ids ?? []) {
        const session = snapshot.sessions.entities[id];
        if (session?.regionSets?.length) {
          Object.assign(session, importRegionSets(session.regionSets, session.selectedRegionSet));
        }
      }
    }
    return state;
  },
};

// Browsers disagree on how they report a full localStorage: Chrome throws a
// `QuotaExceededError`, Firefox `NS_ERROR_DOM_QUOTA_REACHED`, older WebKit
// `QUOTA_EXCEEDED_ERR`, and the legacy numeric codes still show up. Matching
// only on Chrome's name meant every other browser rethrew and the recovery
// below never ran at all.
const isQuotaExceededError = (error: any): boolean => {
  if (!error) return false;
  return (
    error.name === "QuotaExceededError" ||
    error.name === "NS_ERROR_DOM_QUOTA_REACHED" ||
    error.name === "QUOTA_EXCEEDED_ERR" ||
    error.code === 22 ||
    error.code === 1014
  );
};

// The storage engine is built before the store exists (it's part of the persist
// config), so the store is handed back through this ref afterwards. Recovery
// needs it to count sessions and to actually delete them from Redux — deleting
// them only from the serialized blob would leave them in memory and the very
// next write would put them straight back.
type StoreRef = {
  current: { getState: () => any; dispatch: (action: any) => any } | null;
};

// Total serialized size of every saved session. Recorded when a write fails so
// the pruner has a fixed "this is what full looks like" baseline to trim back
// to — see `pruneSessionsToTarget`.
const getSessionBytes = (storeRef: StoreRef): number => {
  const sessions = storeRef.current?.getState()?.browser?.present?.sessions;
  const ids: string[] = sessions?.ids ?? [];
  return ids.reduce(
    (total, id) =>
      total + getSerializedSize(sessions.entities?.[id] as BrowserSession),
    0,
  );
};

// A write went through, so localStorage has room. That only matters when the
// user has just deleted sessions and asked the banner to re-test itself — the
// write that used to fail now succeeding is the real answer to "is it still
// full?", far better than guessing from estimated sizes.
const noteStorageWritable = (storeRef: StoreRef) => {
  const utility = storeRef.current?.getState()?.utility;
  if (utility?.storageFull && utility.awaitingStorageRecheck) {
    storeRef.current!.dispatch(clearStorageFull());
  }
};

// Custom storage wrapper with error handling for quota exceeded
const createStorageWithErrorHandling = (storage: ReturnType<typeof sharedSessionStorage>, storeRef: StoreRef) => {
  return {
    ...storage,
    setItem: async (key: string, value: string) => {
      try {
        await storage.setItem(key, value);
        noteStorageWritable(storeRef);
        return;
      } catch (error: any) {
        if (!isQuotaExceededError(error)) throw error;

        // A rejected localStorage write leaves the last successful value
        // in place. Never remove the shared key to retry: another tab could
        // observe an empty library or have its save replaced by a rollback.
        // Raise the banner and stop. Nothing is deleted here on purpose:
        // `setItem` runs on every throttled persist tick (about once a second
        // while the user is active), so pruning from here would delete sessions
        // out from under whatever the user is doing, and a dialog would stack a
        // fresh copy of itself every tick. The banner asks instead, and
        // `pruneSessionsToTarget` runs only on the events where making room is
        // safe: a new session, a session switch, or the user dismissing it.
        //
        // Only the first failure of a run is reported. The size recorded here
        // is the baseline the pruner trims back to, and later ticks would keep
        // moving it; it is armed again when the user dismisses the banner.
        // Measuring is not cheap either, which is another reason not to redo it
        // on every failing tick.
        const utility = storeRef.current?.getState()?.utility;
        if (storeRef.current) {
          if (!utility?.storageFull) {
            storeRef.current.dispatch(
              reportStorageFull(getSessionBytes(storeRef)),
            );
          } else if (utility.awaitingStorageRecheck) {
            // The user deleted sessions and we re-tested: still full.
            storeRef.current.dispatch(storageRecheckFailed());
          }
        }

        throw error;
      }
    },
  };
};

// `updateCurrentSession` bumps `updatedAt` on every call, so two sessions can
// be identical in content while differing by timestamp. Ignore the timestamps
// when deciding whether an update actually changed anything.
const IGNORED_SESSION_FIELDS = ["updatedAt", "createdAt"];

// Transient, per-track UI flags that should not count as an undoable change.
// Selecting a track (e.g. right-clicking to open its menu before deleting) and
// the internal `changeConfigInitial` marker both flip these, and recording them
// creates history entries that look identical to the user — which is why a
// delete used to need two undos.
const VOLATILE_TRACK_FIELDS = ["isSelected", "changeConfigInitial"];

const getActiveSession = (browserPresent: any) => {
  const id = browserPresent?.currentSession;
  if (!id) return null;
  return browserPresent?.sessions?.entities?.[id] ?? null;
};

// Strip fields that shouldn't drive history so two "content-equal" sessions
// compare equal regardless of timestamps or transient track selection state.
const normalizeSession = (session: any) => {
  if (!session) return session;
  const normalized: any = omit(session, IGNORED_SESSION_FIELDS);
  if (Array.isArray(normalized.tracks)) {
    normalized.tracks = normalized.tracks.map((track: any) =>
      omit(track, VOLATILE_TRACK_FIELDS),
    );
  }
  return normalized;
};

// True when an `updateCurrentSession` left the active session's meaningful
// content unchanged (aside from timestamps and transient track flags).
const isNoOpSessionUpdate = (currentState: any, previousHistory: any) => {
  const prev = getActiveSession(previousHistory?.present);
  const next = getActiveSession(currentState);
  if (!prev || !next) return false;
  return isEqual(normalizeSession(prev), normalizeSession(next));
};

const undoableConfig = {
  limit: 20,
  // Keep the "last recorded" state in sync with `present` when an action is
  // filtered out. Without this, a filtered no-op update leaves the recorded
  // baseline stale, so the next real edit pushes the wrong previous state into
  // the past (an off-by-one that shows up as a duplicate history entry).
  syncFilter: true,
  // Decide which actions create a new history entry.
  //
  // Returning `false` updates `present` but leaves `past`/`future` untouched,
  // so it does NOT clear the redo stack.
  //
  // - Switching sessions or reconnecting local files is not an edit.
  // - `updateCurrentSession` that changes nothing: skip it. Right after an
  //   undo/redo/jump the track container echoes the just-restored tracks and
  //   view region back through `updateCurrentSession`. Recording those echoes
  //   would clear the future and delete every state after the restored one.
  //   A genuine edit (move, add/remove track, …) changes the content, so it
  //   still records normally and truncates the future — the desired behavior.
  filter: (action: any, currentState: any, previousHistory: any) => {
    if (deleteSessions.match(action) || restoreSessions.match(action)) return false;
    if (action.type === setCurrentSession.type || action.type === restoreLocalFiles.type ||
        action.type === rememberPangenome.type) return false;
    if (
      action.type === updateCurrentSession.type &&
      isNoOpSessionUpdate(currentState, previousHistory)
    ) {
      return false;
    }
    return true;
  },

  // debug: true, // Set to true to enable detailed logging of undoable actions and state changes
};

// Browser history navigates the reference and edits tracks. The graph
// panel follows that navigation with its current settings, even if the
// user closed it since the history entry was recorded.
const navigation = new Set([ActionTypes.UNDO, ActionTypes.REDO, ActionTypes.JUMP,
  ActionTypes.JUMP_TO_PAST, ActionTypes.JUMP_TO_FUTURE]);

function browserHistory() {
  const reduce = undoable(browserReducer, undoableConfig);
  const withPanel: typeof reduce = (state, action) => {
    const next = reduce(state, action);
    // Library imports are independent of the active view's track history.
    // Without these rows, the next Undo would persist their deletion.
    if (restoreSessions.match(action)) {
      const add = (items: typeof next.past) => items.map(item => browserReducer(item, action));
      return { ...next, past: add(next.past), future: add(next.future) };
    }
    // A committed library deletion must survive track Undo/Redo. Keep
    // the active view's history, removing the same rows from every snapshot.
    if (deleteSessions.match(action)) {
      const removed = deleteSessions(action.payload.filter(id => !next.present.sessions.entities[id]));
      const clean = (items: typeof next.past) => items
        .filter(item => !item.currentSession || !removed.payload.includes(item.currentSession))
        .map(item => browserReducer(item, removed));
      const past = clean(next.past);
      const future = clean(next.future);
      return { ...next, past, future, index: past.length, limit: past.length + future.length + 1 };
    }
    // Undo snapshots from before recovery know only the original ID.
    if (recoverSession.match(action)) return reduce(next, ActionCreators.clearHistory());
    if (state && next !== state && navigation.has(action.type)) {
      const id = next.present.currentSession;
      if (id && id === state.present.currentSession) {
        const before = state.present.sessions.entities[id];
        const after = next.present.sessions.entities[id];
        if (before && after && before.pangenome !== after.pangenome && sessionKey(before) === sessionKey(after)) {
          return reduce(next, rememberPangenome({ key: sessionKey(after), view: before.pangenome }));
        }
      }
    }
    return next;
  };
  return withPanel;
}

export interface StoreConfig {
  /**
   * Use the same ID and persistence setting to intentionally share a store.
   * With persistence enabled, this also names the localStorage key.
   */
  storeId?: string;

  /**
   * Opt in to saving sessions and settings on the host origin.
   * Defaults to false for embedded GenomeHub instances.
   */
  enablePersistence?: boolean;
}

/**
 * Creates a new Redux store instance with optional persistence.
 * This allows multiple independent App instances to have their own isolated state.
 *
 * @param config Configuration options for the store
 * @returns An object containing the store and persistor (if persistence is enabled)
 */
export function createAppStore(config: StoreConfig = {}) {
  const { storeId = "root", enablePersistence = true } = config;

  const rootReducer = combineReducers({
    navigation: navigationReducer,
    browser: browserHistory(),
    utility: utilityReducer,
    tabPanel: tabPanelReducer,
    hub: hubReducer,
    genomeHub: genomeHubReducer,
    settings: settingsReducer,
    search: searchReducer,
    undoRedo: undoRedoReducer,
  });

  type RootReducerType = ReturnType<typeof rootReducer>;

  if (!enablePersistence) {
    // Return a store without persistence
    const store = configureStore({
      reducer: rootReducer,
      middleware: (getDefaultMiddleware) =>
        getDefaultMiddleware({
          serializableCheck: false,
        }),
    });

    return { store, persistor: null };
  }

  // Filled in right after the store is created — the storage engine needs the
  // store to recover from a full quota, but is built before it exists.
  const storeRef: StoreRef = { current: null };

  // Create a store with persistence
  const recoveryKey = "eg3:recovered:" + storeId;
  const notifyCopy = (copy: BrowserSession) => storeRef.current?.dispatch(showNotice({
    level: "info",
    message: "Another tab had this session open. Your edits are in “" + copy.title + "” on this device." +
      (copy.customGenome ? " Check the DNA source and reconnect any local FASTA." : ""),
    recoveryKey,
  }));
  const storage = sharedSessionStorage(storeId, (original, copy) => {
    // pagehide can unload the tab before Redux or React runs again.
    try {
      const key = "eg3:active:" + storeId;
      if (sessionStorage.getItem(key) === original.id) sessionStorage.setItem(key, copy.id);
      sessionStorage.setItem(recoveryKey, sessionKey(copy));
    } catch {
      // The copy is still available in the device library.
    }
    // FLUSH can run inside the reducer. Publish the already committed
    // records together as soon as the current dispatch finishes.
    void Promise.resolve().then(() => {
      storage.hydrated({ [original.id]: original, [copy.id]: copy });
      // A successful retry is a storage recheck. Otherwise switching to
      // the new copy could trigger automatic pruning of the original.
      if (storeRef.current?.getState().utility.storageFull) storeRef.current.dispatch(clearStorageFull());
      storeRef.current?.dispatch(recoverSession({ original, copy }));
      notifyCopy(copy);
    });
  });
  const persistConfig = {
    key: storeId,
    storage: createStorageWithErrorHandling(storage, storeRef),
    blacklist: ["navigation", "hub", "genomeHub", "utility", "undoRedo"],
    version: 3,
    migrate: createMigrate(migrations, {
      debug: process.env.NODE_ENV === "development",
    }),
    throttle: 1000,
    transforms: [browserTransform(storeId, storage)],
  };

  const persistedReducer = persistReducer<RootReducerType>(
    persistConfig,
    rootReducer,
  );

  const store = configureStore({
    reducer: persistedReducer,
    middleware: (getDefaultMiddleware) =>
      getDefaultMiddleware({
        serializableCheck: false,
      }),
  });

  storeRef.current = store;

  const persistor = persistStore(store, undefined, () => {
    const { sessions, currentSession } = store.getState().browser.present;
    storage.hydrated(sessions.entities);
    try {
      const active = currentSession && sessions.entities[currentSession];
      if (active && sessionStorage.getItem(recoveryKey) === sessionKey(active)) notifyCopy(active);
    } catch {
      // Per-tab storage is optional.
    }
  });

  restoreByStore.set(store, async rows => {
    if (!persistor.getState().bootstrapped) throw new Error("Wait for local sessions to load and try again.");
    // Complete pending edits first. redux-persist catches write failures, so
    // check the quota flag even when flush resolves.
    await persistor.flush();
    const full = "Not enough space to restore these sessions. Choose fewer sessions or free up browser storage and try again.";
    if (store.getState().utility.storageFull) throw new Error(full);
    try {
      storage.restore(rows);
    } catch (error) {
      // Reject this import alone. Triggering the normal full-storage banner
      // would arm automatic pruning of the user's existing sessions.
      if (isQuotaExceededError(error)) throw new Error(full);
      throw error;
    }
    store.dispatch(restoreSessions(rows));
  });

  return { store, persistor, follow: storage.follow };
}

export type AppStore = ReturnType<typeof createAppStore>["store"];
export type AppPersistor = ReturnType<typeof createAppStore>["persistor"];
export type RootState = ReturnType<AppStore["getState"]>;
// Both stores use the default thunk middleware. Infer its overloads once for
// their shared state since a union of the two dispatch types loses them.
export type AppDispatch = ReturnType<typeof configureStore<RootState>>["dispatch"];

const restoreByStore = new WeakMap<AppStore, (rows: BrowserSession[]) => Promise<void>>();

export async function restoreLocalSessions(store: AppStore, rows: BrowserSession[]): Promise<void> {
  const restore = restoreByStore.get(store);
  if (!restore) throw new Error("Restoring sessions requires local storage to be enabled.");
  await restore(rows);
}

/**
 * Global cache to reuse store instances across component remounts.
 * This ensures that when a component remounts (e.g., after refresh),
 * it reuses the same store instance which will rehydrate from localStorage.
 */
const storeCache = new Map<string, ReturnType<typeof createAppStore>>();

/**
 * Gets or creates a store instance with caching.
 * This ensures stores are reused across component remounts, allowing
 * proper persistence and rehydration.
 *
 * @param config Configuration options for the store
 * @returns An object containing the store and persistor
 */
export function getOrCreateStore(config: StoreConfig = {}) {
  const { storeId = "root", enablePersistence = true } = config;

  // Create a cache key that includes both storeId and persistence setting
  const cacheKey = `${storeId}-${enablePersistence}`;

  if (!storeCache.has(cacheKey)) {
    const storeInstance = createAppStore(config);
    storeCache.set(cacheKey, storeInstance);
  }

  return storeCache.get(cacheKey)!;
}

/**
 * Clears a store from the cache. Use this when you want to completely
 * reset a store instance (e.g., when removing a dynamic instance).
 *
 * @param config The store configuration to clear
 */
export function clearStoreCacheEntry(config: StoreConfig = {}) {
  const { storeId = "root", enablePersistence = true } = config;
  const cacheKey = `${storeId}-${enablePersistence}`;
  storeCache.delete(cacheKey);
}

/**
 * Clears all stores from the cache.
 */
export function clearAllStoreCaches() {
  storeCache.clear();
}
