import IndexWorker from "./names.worker?worker&inline";
import type { Request, Reply } from "./names.worker";
import type { NameHit } from "./names";
import { localFileKey } from "./sources";
export type { NameHit } from "./names";

let worker: Worker | undefined;
let nextId = 0;
const pending = new Map<number, (reply: Reply) => void>();

function post(message: Request) {
  if (!worker) {
    const active = new IndexWorker();
    worker = active;
    active.onmessage = ({ data }: MessageEvent<Reply>) => pending.get(data.id)?.(data);
    active.onerror = active.onmessageerror = () => {
      if (worker !== active) return;
      active.terminate();
      worker = undefined;
      for (const [id, finish] of pending) finish({ id, error: "Could not start refBed search." });
    };
  }
  worker.postMessage(message);
}

// A pinned search panel can outlive a track reload, including an open
// transcript preview. Notify only panels using this name index.
const listeners = new Set<(url: string) => void>();

export function onIndexReload(url: string, refresh: () => void) {
  const listener = (changed: string) => {
    if (url === changed) refresh();
  };
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function invalidateNames(url: string) {
  post({ type: "invalidate", url });
  notifyIndexReload(url);
}

export function notifyIndexReload(url: string) {
  for (const notify of listeners) notify(url);
}

export function searchNames(input: string | File, query: string, signal: AbortSignal): Promise<NameHit[]> {
  return requestNames(input, signal, query);
}

// Warm the same index a later search will use, without running a query.
export async function preloadNames(input: string | File, signal: AbortSignal): Promise<void> {
  await requestNames(input, signal);
}

async function requestNames(input: string | File, signal: AbortSignal, query?: string): Promise<NameHit[]> {
  signal.throwIfAborted();
  if (query !== undefined && !query.trim()) return [];
  let file: File | undefined;
  let url: string;
  if (typeof input === "string") {
    if (!["https:", "http:"].includes(new URL(input).protocol)) throw new Error("Invalid refBed search URL.");
    url = input;
  } else {
    if (typeof File === "undefined" || !(input instanceof File)) throw new Error("Invalid local refBed search index.");
    file = input;
    url = localFileKey(input);
  }
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const cancel = () => {
      pending.delete(id);
      reject(signal.reason);
      post({ type: "cancel", id, url });
    };
    post(query === undefined ? { type: "preload", id, url, file } : { type: "search", id, url, file, query });
    signal.addEventListener("abort", cancel, { once: true });
    pending.set(id, reply => {
      pending.delete(id);
      signal.removeEventListener("abort", cancel);
      if ("error" in reply) reject(new Error(reply.error));
      else resolve(reply.hits);
    });
  });
}
