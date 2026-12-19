import { createElement, lazy, Suspense, useEffect, useState } from "react";

// Server output and the first client render must match. Load DOM-only track
// readers after hydration, including when a React route is server-rendered.
export function client(load) {
  const Component = lazy(load);
  const fallback = createElement("div", { role: "status" }, "Loading genome…");
  return function BrowserComponent(props) {
    const [mounted, setMounted] = useState(false);
    useEffect(() => setMounted(true), []);
    return mounted ? createElement(Suspense, { fallback }, createElement(Component, props)) : fallback;
  };
}
