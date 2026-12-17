import { useLayoutEffect, useRef, useState } from "react";
import { ResizeObserver } from "@juggle/resize-observer";
import { debounce } from "lodash";

export default function useResizeObserver() {
  const ref = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(window.innerWidth);

  useLayoutEffect(() => {
    const container = ref.current;
    if (!container) return;

    // Track the container, including small changes from panels and scrollbars.
    // Only publish whole pixels once resizing settles to avoid repeated redraws.
    const measure = () => setWidth(container.clientWidth);
    const onResize = debounce(measure, 150);
    const observer = new ResizeObserver(onResize);
    measure();
    observer.observe(container);
    return () => {
      observer.disconnect();
      onResize.cancel();
    };
  }, []);

  return [ref, { width }] as const;
}
