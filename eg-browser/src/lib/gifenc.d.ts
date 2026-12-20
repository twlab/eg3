declare module "gifenc" {
  type Palette = [number, number, number][];
  export function quantize(rgba: Uint8ClampedArray, maxColors: number): Palette;
  export function applyPalette(rgba: Uint8ClampedArray, palette: Palette): Uint8Array;
  export function GIFEncoder(): {
    writeFrame(pixels: Uint8Array, width: number, height: number,
      options: { palette: Palette; delay: number; repeat: number }): void;
    finish(): void;
    bytesView(): Uint8Array;
  };
}
