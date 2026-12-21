import { useLayoutEffect, useRef, useState } from "react";
import { ResizeObserver } from "@juggle/resize-observer";
import debounce from "lodash/debounce";

export function observeTrackWidth(container: HTMLDivElement, setWidth: (width: number) => void) {
  let measured = container.clientWidth;
  if (measured > 0) setWidth(measured);
  const publish = debounce(setWidth, 150);
  const observer = new ResizeObserver(() => {
    // Navigator, toolbar and row height changes must not start or postpone
    // horizontal layout work. Even a one-pixel width change still counts.
    const width = container.clientWidth;
    if (width === measured) return;
    measured = width;
    // Maximizing another panel can hide this element. A zero width would
    // unmount the linear tracks and discard their caches and scroll position.
    if (width === 0) publish.cancel();
    else publish(width);
  });
  observer.observe(container);
  return () => {
    observer.disconnect();
    publish.cancel();
  };
}

export default function useResizeObserver() {
  const ref = useRef<HTMLDivElement | null>(null);
  // Wait for the layout effect before creating the track cache. The host
  // may be narrower than the window (e.g. a scrollbar or an embedded view).
  const [width, setWidth] = useState(0);

  useLayoutEffect(() => {
    const container = ref.current;
    if (container) return observeTrackWidth(container, setWidth);
  }, []);

  return [ref, { width }] as const;
}
