// A rendered track belongs to one browser. Keep its data out of Redux,
// snapshots and sessions. Only the open panel subscribes to changes.
export function createSourceRegistry<T extends { id: string }>() {
  const sources = new Map<string, T>();
  const listeners = new Set<() => void>();
  const notify = () => listeners.forEach(listener => listener());
  return {
    register(source: T) {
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
