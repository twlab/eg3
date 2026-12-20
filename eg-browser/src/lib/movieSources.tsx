import { createContext, useContext, useState, useSyncExternalStore, type ReactNode } from "react";
import { MovieFramesContext, type MovieSource } from "wuepgg3-track/src/lib/MovieFrames";

import { createSourceRegistry } from "./sourceRegistry";

export const createMovieRegistry = () => createSourceRegistry<MovieSource>();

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
