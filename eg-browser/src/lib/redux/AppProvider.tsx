import { Provider } from "react-redux";
import { PersistGate } from "redux-persist/integration/react";
import { createAppStore, getOrCreateStore, StoreConfig } from "./createStore";
import { useEffect, useMemo } from "react";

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

  const { store, persistor } = useMemo(() => {
    // Anonymous embeds must not share state or keep track URLs alive after unmount.
    if (!storeId && !enablePersistence) return createAppStore({ enablePersistence: false });
    return getOrCreateStore({ storeId: storeId || "eg3-embed", enablePersistence });
  }, [storeId, enablePersistence]);

  // redux-persist throttles writes. Flush a just-edited view even when
  // the user refreshes immediately to retry a slow track.
  useEffect(() => {
    if (!persistor) return;
    const flush = () => { void persistor.flush(); };
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flush();
    };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [persistor]);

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
