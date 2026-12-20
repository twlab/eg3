import { createContext } from "react";

// Valid for a single render of a track. The caller chooses the visible crop
// in backing pixels, then adds its own orientation, title and frame caption.
export interface MovieSource {
  id: string;
  canvas: HTMLCanvasElement;
  count: number;
  fps: number;
  label(index: number): string;
  draw(
    index: number, context: CanvasRenderingContext2D,
    sx: number, sy: number, sw: number, sh: number,
    dx: number, dy: number, dw: number, dh: number,
  ): void;
}

// Keep registrations local to a browser instance, including in embeds.
export const MovieFramesContext = createContext<((source: MovieSource) => () => void) | null>(null);
