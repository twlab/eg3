import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { MovieFramesContext, type MovieSource } from "wuepgg3-track/src/lib/MovieFrames";

// A rendered track belongs to one browser. Keep its canvas out of Redux,
// snapshots and sessions. Only the open export panel subscribes to changes.
export function createMovieRegistry() {
  const sources = new Map<string, MovieSource>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  return {
    register(source: MovieSource) {
      sources.set(source.id, source);
      notify();
      return () => {
        if (sources.get(source.id) === source) {
          sources.delete(source.id);
          notify();
        }
      };
    },
    get: (id: string) => sources.get(id),
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

const Registry = createContext<ReturnType<typeof createMovieRegistry> | null>(null);

export function MovieProvider({ children }: { children: ReactNode }) {
  const [registry] = useState(createMovieRegistry);
  return (
    <Registry.Provider value={registry}>
      <MovieFramesContext.Provider value={registry.register}>{children}</MovieFramesContext.Provider>
    </Registry.Provider>
  );
}

export function useMovieSource(id: string) {
  const registry = useContext(Registry)!;
  return useSyncExternalStore(registry.subscribe, () => registry.get(id), () => undefined);
}
