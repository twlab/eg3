import type { ViewerOptions } from "./api.js";

/** Validate a local EG3 genome project ZIP in a worker. Never follows saved links. */
export function openGenomeProject(file: File, options?: { signal?: AbortSignal }): Promise<ViewerOptions>;
