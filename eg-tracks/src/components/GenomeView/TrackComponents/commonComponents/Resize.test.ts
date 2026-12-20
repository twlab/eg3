import { expect, it, vi } from "vitest";
import { observeTrackWidth } from "./Resize";

let notify: () => void;
vi.mock("@juggle/resize-observer", () => ({
  ResizeObserver: class {
    constructor(callback: () => void) { notify = callback; }
    observe() {}
    disconnect() {}
  },
}));

it("ignores height changes without delaying a pending width update", () => {
  vi.useFakeTimers();
  const pane = { clientWidth: 1125, clientHeight: 700 };
  const setWidth = vi.fn();
  const disconnect = observeTrackWidth(pane as HTMLDivElement, setWidth);
  try {
    expect(setWidth).toHaveBeenCalledWith(1125);
    pane.clientHeight -= 67; // Hide the navigator.
    notify();
    expect(vi.getTimerCount()).toBe(0);

    pane.clientWidth -= 1;
    notify();
    vi.advanceTimersByTime(100);
    pane.clientHeight -= 35; // Hide the toolbar while the resize settles.
    notify();
    vi.advanceTimersByTime(50);
    expect(setWidth.mock.calls).toEqual([[1125], [1124]]);
  } finally {
    disconnect();
    vi.useRealTimers();
  }
});
