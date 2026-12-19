import type { Browser, ViewerOptions } from "./api.js";
export type { Browser, Track, View, ViewerOptions } from "./api.js";

export function createBrowser(
  element: HTMLElement,
  options: ViewerOptions & { signal?: AbortSignal },
): Promise<Browser>;
