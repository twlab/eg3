// localStorage has no atomic read/compare/write. Reserve the original key
// while viewing a session, before either tab can reach its last pagehide.
// Other tabs can read normally and become the writer when this tab leaves.
export function sessionWriter(storeId: string) {
  let current: string | null = null;
  let pending = false;
  let release: (() => void) | undefined;

  function follow(id: string | null) {
    if (id === current) return;
    release?.();
    current = id;
    pending = false;
    if (!id || !globalThis.navigator?.locks) return;

    const controller = new AbortController();
    const { signal } = controller;
    const lifetime = new Promise<void>(resolve => {
      release = () => {
        controller.abort();
        resolve();
      };
    });
    // Never wait for a lock in the save path. In a restricted browser
    // without Web Locks the saved-view comparison still protects stale edits.
    pending = true;
    void navigator.locks.request(JSON.stringify(["eg3", storeId, id]), { signal }, () => {
      if (!signal.aborted) pending = false;
      return lifetime;
    }).catch(() => {
      if (!signal.aborted) pending = false;
    });
  }

  return { follow, waiting: (id: string) => current === id && pending };
}
