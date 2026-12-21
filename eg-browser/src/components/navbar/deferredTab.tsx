import { useEffect, useLayoutEffect, useRef, useState, type ComponentType } from "react";

// Cache successful imports across panel openings. A failed import must remain
// retryable without reloading the page or losing the user's current view.
export function deferredTab<P extends object>(load: () => Promise<{ default: ComponentType<P> }>) {
  let loaded: ComponentType<P> | null = null;

  return function DeferredTab(props: P) {
    const [Tab, setTab] = useState<ComponentType<P> | null>(() => loaded);
    const [failed, setFailed] = useState(false);
    const content = useRef<HTMLDivElement>(null);

    useEffect(() => {
      if (Tab || failed) return;
      let active = true;
      load().then(module => {
        loaded = module.default;
        if (active) setTab(() => module.default);
      }, () => {
        if (active) setFailed(true);
      });
      return () => { active = false; };
    }, [Tab, failed]);

    useLayoutEffect(() => {
      // A keyboard open parks focus here while loading. If the user has
      // already moved to another control, don't take focus back.
      const node = content.current;
      if (node && node.ownerDocument.activeElement === node) {
        node.querySelector<HTMLButtonElement>("button:enabled")?.focus({ preventScroll: true });
      }
    }, [Tab, failed]);

    return (
      <div ref={content} className="h-full" tabIndex={-1} data-panel-loading={(!Tab && !failed) || undefined}>
        {Tab ? <Tab {...props} /> : failed ? (
          <div className="eg-panel-section items-start">
            <p role="alert">Couldn’t load this panel. Check your connection and try again.</p>
            <button type="button" className="eg-action" onClick={() => {
              content.current?.focus({ preventScroll: true });
              setFailed(false);
            }}>
              Retry
            </button>
          </div>
        ) : (
          <p className="eg-panel-section eg-panel-note" role="status">Loading panel…</p>
        )}
      </div>
    );
  };
}
