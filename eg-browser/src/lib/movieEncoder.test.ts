import { expect, it, vi } from "vitest";
import { encodeMovie } from "./movieEncoder";

function movie() {
  const controller = new AbortController();
  const pixels = new Uint8ClampedArray(2 * 2 * 4);
  const canvas = {
    width: 2, height: 2,
    getContext: () => ({ getImageData: () => ({ data: pixels }) }),
  } as unknown as HTMLCanvasElement;
  const draw = vi.fn((i: number) => {
    for (let j = 0; j < pixels.length; j += 4) {
      pixels.set([i === 0 ? 255 : 0, i === 1 ? 255 : 0, i === 2 ? 255 : 0, 255], j);
    }
  });
  return {
    controller,
    options: { canvas, count: 3, fps: 3, draw, progress: vi.fn(), signal: controller.signal },
  };
}

it("encodes all GIF frames in order without accumulating timing drift", async () => {
  const { options } = movie();
  const blob = await encodeMovie({ ...options, format: "gif" });
  expect(blob.type).toBe("image/gif");
  expect(options.draw.mock.calls).toEqual([[0], [1], [2]]);
  expect(options.progress.mock.calls).toEqual([[1], [2], [3]]);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  expect(new TextDecoder().decode(bytes.slice(0, 6))).toBe("GIF89a");
  const delays = [];
  // Each graphic control extension stores its delay in centiseconds.
  for (let i = 0; i < bytes.length - 7; i++) {
    if (bytes[i] === 0x21 && bytes[i + 1] === 0xf9 && bytes[i + 2] === 4) {
      delays.push(bytes[i + 4] + 256 * bytes[i + 5]);
    }
  }
  expect(delays).toEqual([33, 34, 33]);
  expect(bytes[bytes.length - 1]).toBe(0x3b);
});

it("stops drawing when canceled and never returns a partial movie", async () => {
  const { controller, options } = movie();
  options.progress.mockImplementation(() => controller.abort());
  await expect(encodeMovie({ ...options, format: "gif" })).rejects.toMatchObject({ name: "AbortError" });
  expect(options.draw).toHaveBeenCalledTimes(1);
});

it("offers GIF on a host with no MP4 encoder", async () => {
  const { options } = movie();
  await expect(encodeMovie({ ...options, format: "mp4" })).rejects.toThrow(/GIF/);
  expect(options.draw).not.toHaveBeenCalled();
});
