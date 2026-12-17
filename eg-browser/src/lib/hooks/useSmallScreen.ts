import { type RefObject, useLayoutEffect, useState } from "react";

// An embedded browser can be much narrower than its host window.
const MENU_BREAKPOINT = 960;

export default function useSmallScreen(container: RefObject<HTMLElement | null>) {
  const [small, setSmall] = useState(window.innerWidth < MENU_BREAKPOINT);

  useLayoutEffect(() => {
    const element = container.current;
    if (!element) return;
    const measure = () => setSmall(element.clientWidth < MENU_BREAKPOINT);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, [container]);

  return small;
}
