import { describe, expect, it, vi } from "vitest";
import { HicSource } from "./hicSource";

vi.mock("hic-straw/dist/hic-straw.min.js", () => ({ default: class {} }));

describe("Hi-C bin sizes", () => {
  it.each([
    { resolutions: [10_000, 20_000, 50_000] },
    { resolutions: [50_000, 20_000, 10_000] },
    { resolutions: [20_000, 50_000, 10_000] },
  ])("selects a resolution independently of header order $resolutions", ({ resolutions }) => {
    const source = new HicSource("example.hic");
    source.metadata = { resolutions: Object.freeze(resolutions) };
    const view = (width: number) => ({ getWidth: () => width });
    expect(source.getBinSize({}, view(100_000))).toBe(10_000);
    expect(source.getBinSize({}, view(1_100_000))).toBe(20_000);
    expect(source.getBinSize({}, view(3_000_000))).toBe(50_000);
    expect(source.getBinSize({ fetchViewWindowOnly: true }, view(3_300_000))).toBe(20_000);
    expect(source.getBinSize({ binSize: 20_000 }, view(100_000))).toBe(20_000);
  });
});
