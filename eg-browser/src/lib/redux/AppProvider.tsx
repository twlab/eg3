import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { createAppStore, getOrCreateStore, type AppDispatch, StoreConfig } from "./createStore";
import { useEffect, useMemo } from "react";
import { keepUpdatedSession, watchSessionDeletion } from "./sessionDeletion";
import { removedActiveSession, updatedSessionId } from "./sharedSessions";
import { showNotice } from "./slices/utilitySlice";

export interface AppProviderProps {
  children: React.ReactNode;
  storeConfig?: StoreConfig;
}

export default function AppProvider({
  children,
  storeConfig,
}: AppProviderProps) {
  const storeId = storeConfig?.storeId;
  const enablePersistence = storeConfig?.enablePersistence ?? false;

  const { store, persistor, follow } = useMemo(() => {
    // Anonymous embeds must not share state or keep track URLs alive after unmount.
    if (!storeId && !enablePersistence) return createAppStore({ enablePersistence: false });
    return getOrCreateStore({ storeId: storeId || "eg3-embed", enablePersistence });
  }, [storeId, enablePersistence]);

  useEffect(() => watchSessionDeletion(store, () => {
    void persistor?.flush();
  }), [store, persistor]);

  // redux-persist throttles writes. Flush a just-edited view even when
  // the user refreshes immediately to retry a slow track.
  useEffect(() => {
    if (!persistor || !follow) return;
    const flush = () => { void persistor.flush(); };
    let active: string | null = null;
    const syncWriter = () => {
      const id = store.getState().browser.present.currentSession;
      if (active === id) return;
      // Commit the previous view while we still know who owns its key.
      const previous = active;
      active = id;
      if (previous) flush();
      follow(id);
    };
    const unsubscribe = store.subscribe(syncWriter);
    syncWriter();
    const onHide = (event: PageTransitionEvent) => {
      flush();
      if (event.persisted) {
        active = null;
        follow(null);
      }
    };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    const onStorage = (event: StorageEvent) => {
      const state = store.getState();
      const key = storeId || "eg3-embed";
      if (state.navigation.pendingDeletion) {
        const updated = updatedSessionId(event, key);
        if (updated) (store.dispatch as AppDispatch)(keepUpdatedSession(updated));
      }
      const id = state.browser.present.currentSession;
      if (id && removedActiveSession(event, key, id)) {
        store.dispatch(showNotice({
          level: "error",
          message: "This session was deleted in another tab. Download or duplicate this view before reloading to keep your changes.",
        }));
      }
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("pagehide", onHide);
    window.addEventListener("pageshow", syncWriter);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("pagehide", onHide);
      window.removeEventListener("pageshow", syncWriter);
      unsubscribe();
      follow(null);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [persistor, store, storeId, follow]);

  if (!persistor) {
    // No persistence enabled, use plain Provider
    return <Provider key={storeId} store={store}>{children}</Provider>;
  }

  return (
    <Provider key={storeId} store={store}>
      <PersistGate loading={null} persistor={persistor}>
        {children}
      </PersistGate>
    </Provider>
  );
}
