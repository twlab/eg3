import { expect, it, vi } from "vitest";
import type { MovieSource } from "wuepgg3-track/src/lib/MovieFrames";
import { movieLocus, moviePainter, movieSize, plotCrop, visiblePlot } from "./movieFrame";
import { createMovieRegistry } from "./movieSources";

function source() {
  const row = { dataset: { egTrackRow: "7", egLegendWidth: "100" }, getAttribute: () => null };
  const viewport = {
    offsetWidth: 700, getBoundingClientRect: () => ({ left: 10, right: 710, width: 700 }),
  };
  const canvas = {
    isConnected: true, width: 3600, height: 90,
    closest: (selector: string) => selector === "[data-eg-scroll-root]" ? viewport : row,
    getBoundingClientRect: () => ({ left: -490, width: 1800, height: 45 }),
  } as unknown as HTMLCanvasElement;
  return { canvas, id: "7", draw: vi.fn(), count: 3, fps: 2, label: (i: number) => "sample " + i } satisfies MovieSource;
}

it("crops preloaded data and the sticky legend in device pixels", () => {
  expect(visiblePlot(source())).toEqual({ x: 1200, width: 1200, height: 90, flipped: true });
  expect(plotCrop({ left: 20, width: 500, height: 20 }, 1000, 10, 400)).toBeNull();
  expect(plotCrop({ left: 0, width: 0, height: 0 }, 0, 10, 400)).toBeNull();
});

it("pads odd dimensions and scales wide plots proportionally", () => {
  const plot = { x: 0, width: 501, height: 65, flipped: false };
  expect(movieSize(plot, false)).toMatchObject({ width: 502, height: 66, header: 0 });
  expect(movieSize({ ...plot, width: 3840, height: 200 }, true)).toMatchObject({
    width: 1920, plotHeight: 100, header: 48,
  });
});

it("wraps frames and flips only the plot, keeping the caption upright", () => {
  const track = source();
  const ctx = {
    fillRect: vi.fn(), save: vi.fn(), translate: vi.fn(), scale: vi.fn(), restore: vi.fn(),
    measureText: () => ({ width: 60 }), fillText: vi.fn(),
  };
  const canvas = { getContext: () => ctx } as unknown as HTMLCanvasElement;
  const paint = moviePainter(canvas, track, visiblePlot(track)!, true, "track", "mm10 · chr6");
  paint(4);
  expect(ctx.translate).toHaveBeenCalledWith(0, 126);
  expect(ctx.scale).toHaveBeenCalledWith(1, -1);
  expect(track.draw).toHaveBeenCalledWith(1, ctx, 1200, 0, 1200, 90, 0, 0, 1200, 90);
  expect(ctx.restore.mock.invocationCallOrder[0]).toBeLessThan(ctx.fillText.mock.invocationCallOrder[0]);
  expect(ctx.fillText.mock.calls.map(args => args[0])).toEqual(["2 / 3", "mm10 · chr6", "sample 1"]);
  track.canvas.width = 2400;
  expect(() => paint(5)).toThrow(/view changed/);
});

it("keeps a replacement canvas registered when a stale one unmounts", () => {
  const registry = createMovieRegistry();
  const release = registry.register(source());
  const replacement = source();
  const finish = registry.register(replacement);
  release();
  expect(registry.get("7")).toBe(replacement);
  expect(createMovieRegistry().get("7")).toBeUndefined();
  finish();
  expect(registry.get("7")).toBeUndefined();
});

it("identifies query tracks without mislabeling the coordinate system", () => {
  expect(movieLocus("hg38", "mm10", "chr17:1-100")).toBe("mm10 aligned to hg38 · chr17:1-100");
  expect(movieLocus("hg38", "hg38", "My genes")).toBe("hg38 · My genes");
});
