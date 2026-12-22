import type { Browser, ViewerInput } from "./api.js";
export type { Browser, Track, View, ViewerInput, ViewerOptions } from "./api.js";

export function createBrowser(
  element: HTMLElement,
  options: ViewerInput & { signal?: AbortSignal },
): Promise<Browser>;
