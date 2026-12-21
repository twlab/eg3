import { expect, it } from "vitest";
import { makeBwg } from "./vendor/bbi-js/main/bigwig";

it("reads two uncompressed bigBed blocks from a single byte range", () => {
  const bytes = new ArrayBuffer(512);
  // Little-endian bigBed header, BED4, chromosome tree at 64, data at 112.
  new Uint32Array(bytes, 0, 9).set([0x8789f2eb, 4, 64, 0, 112, 0, 256, 0, 0x40004]);
  new Uint32Array(bytes, 64, 12).set([
    0x78ca8c91, 1, 4, 8, 1, 0, 0, 0, 0x10001, 0x37726863, 0, 1000, // chr7
  ]);
  for (const [offset, start, label] of [[120, 10, "MER"], [136, 40, "Alu"]] as const) {
    new Uint32Array(bytes, offset, 3).set([0, start, start + 10]);
    new Uint8Array(bytes, offset + 12, 3).set(new TextEncoder().encode(label));
  }

  const ranges: number[][] = [];
  const source = {
    slice(start: number, size: number) {
      ranges.push([start, size]);
      return {
        salted() { return this; },
        fetch(callback: (data: ArrayBuffer) => void) { callback(bytes.slice(start, start + size)); },
      };
    },
  };
  let features: unknown[] = [];
  makeBwg(source, (file: { getUnzoomedView(): {
    fetchFeatures(filter: () => boolean, blocks: { offset: number; size: number }[],
      receive: (rows: unknown[]) => void): void;
  } }) => {
    file.getUnzoomedView().fetchFeatures(
      () => true, [{ offset: 120, size: 16 }, { offset: 136, size: 16 }],
      rows => { features = rows; },
    );
  }, "test.bb");
  expect(ranges).toContainEqual([120, 32]);
  expect(features).toMatchObject([{ label: "MER" }, { label: "Alu" }]);
});
