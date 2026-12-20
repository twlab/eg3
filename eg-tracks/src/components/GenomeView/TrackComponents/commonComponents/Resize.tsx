import { useLayoutEffect, useRef, useState } from "react";
import { ResizeObserver } from "@juggle/resize-observer";
import { debounce } from "lodash";

export function observeTrackWidth(container: HTMLDivElement, setWidth: (width: number) => void) {
  let measured = container.clientWidth;
  setWidth(measured);
  const publish = debounce(setWidth, 150);
  const observer = new ResizeObserver(() => {
    // Navigator, toolbar and row height changes must not start or postpone
    // horizontal layout work. Even a one-pixel width change still counts.
    const width = container.clientWidth;
    if (width === measured) return;
    measured = width;
    publish(width);
  });
  observer.observe(container);
  return () => {
    observer.disconnect();
    publish.cancel();
  };
}

export default function useResizeObserver() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(window.innerWidth);

  useLayoutEffect(() => {
    const container = ref.current;
    if (container) return observeTrackWidth(container, setWidth);
  }, []);

  return [ref, { width }] as const;
}
