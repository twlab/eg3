import IndexWorker from "./names.worker?worker&inline";
import type { Request, Reply } from "./names.worker";
import type { NameHit } from "./names";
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

export function invalidateNames(url: string) {
  post({ type: "invalidate", url });
}

export async function searchNames(url: string, query: string, signal: AbortSignal): Promise<NameHit[]> {
  signal.throwIfAborted();
  if (!query.trim()) return [];
  const source = new URL(url);
  if (!["https:", "http:"].includes(source.protocol)) throw new Error("Invalid refBed search URL.");
  return new Promise((resolve, reject) => {
    const id = ++nextId;
    const cancel = () => {
      pending.delete(id);
      reject(signal.reason);
      post({ type: "cancel", id, url });
    };
    post({ type: "search", id, url, query });
    signal.addEventListener("abort", cancel, { once: true });
    pending.set(id, reply => {
      pending.delete(id);
      signal.removeEventListener("abort", cancel);
      if ("error" in reply) reject(new Error(reply.error));
      else resolve(reply.hits);
    });
  });
}
