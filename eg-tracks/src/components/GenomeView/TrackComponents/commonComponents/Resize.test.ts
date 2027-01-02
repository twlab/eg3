import { expect, it, vi } from "vitest";
import { observeTrackWidth, trackPaneWidths } from "./Resize";

it("fits labels to the measured pane and restores the preference as the pane grows", () => {
  const preferred = 320;
  expect(trackPaneWidths(320, preferred)).toEqual({ legendWidth: 80, windowWidth: 204 });
  expect(trackPaneWidths(390, preferred)).toEqual({ legendWidth: 150, windowWidth: 204 });
  expect(trackPaneWidths(768, preferred)).toEqual({ legendWidth: 320, windowWidth: 412 });
  expect(trackPaneWidths(390, 120)).toEqual({ legendWidth: 120, windowWidth: 234 });
  expect(trackPaneWidths(320, 50)).toEqual({ legendWidth: 50, windowWidth: 234 });
});

it("keeps at least half the row for data with oversized labels or tiny panes", () => {
  for (const width of [1, 160, 275, 600, 1025]) {
    const { legendWidth, windowWidth } = trackPaneWidths(width, 9999);
    expect(legendWidth).toBeGreaterThan(0);
    expect(windowWidth).toBeGreaterThanOrEqual(legendWidth);
    expect(windowWidth + legendWidth).toBe(Math.max(2, width - 36));
  }
});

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

it("retains the last visible width when another panel is maximized", () => {
  vi.useFakeTimers();
  const pane = { clientWidth: 720 };
  const setWidth = vi.fn();
  const disconnect = observeTrackWidth(pane as HTMLDivElement, setWidth);
  try {
    pane.clientWidth = 610;
    notify();
    pane.clientWidth = 0;
    notify();
    vi.advanceTimersByTime(300);
    expect(setWidth.mock.calls).toEqual([[720]]);
    pane.clientWidth = 610;
    notify();
    vi.advanceTimersByTime(150);
    expect(setWidth.mock.calls).toEqual([[720], [610]]);
  } finally {
    disconnect();
    vi.useRealTimers();
  }
});
