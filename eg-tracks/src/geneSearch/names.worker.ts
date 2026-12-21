import { NameIndex, type NameHit } from "./names";

export type Request =
  | { type: "search"; url: string; id: number; file?: File; query: string }
  | { type: "preload"; url: string; id: number; file?: File }
  | { type: "cancel"; url: string; id: number }
  | { type: "invalidate"; url: string };
export type Reply = { id: number; hits: NameHit[] } | { id: number; error: string };

const MiB = 1024 * 1024;
const CACHE_BYTES = 112 * MiB;
const cache = new Map<string, NameIndex>();
const loading = new Map<string, { controller: AbortController; ids: Set<number>; result: Promise<NameIndex> }>();
const reload = new Set<string>();

function limited(limit: number) {
  return new TransformStream<Uint8Array, Uint8Array>({
    transform(chunk, controller) {
      limit -= chunk.length;
      if (limit < 0) throw new Error("The refBed search index is too large.");
      controller.enqueue(chunk);
    },
  });
}

async function fetchIndex(url: string, signal: AbortSignal) {
  const response = await fetch(url, {
    signal, credentials: "omit", referrerPolicy: "no-referrer", cache: reload.has(url) ? "reload" : "default",
  });
  if (!response.ok || !response.body) throw new Error("Cannot fetch refBed search index.");
  // Bound both transfer and inflated data, including servers that apply HTTP
  // gzip decoding and return TSV directly to fetch.
  return new Response(response.body.pipeThrough(limited(32 * MiB))).blob();
}

async function load(url: string, signal: AbortSignal, file?: File) {
  const blob = file ?? await fetchIndex(url, signal);
  if (blob.size > 32 * MiB) throw new Error("The refBed search index is too large.");
  const [a, b] = new Uint8Array(await blob.slice(0, 2).arrayBuffer());
  const stream = a === 31 && b === 139
    ? blob.stream().pipeThrough(new DecompressionStream("gzip")) : blob.stream();
  const text = await new Response(stream.pipeThrough(limited(32 * MiB), { signal })).text();
  signal.throwIfAborted();
  const index = new NameIndex(text);
  reload.delete(url);
  cache.set(url, index);
  let size = 0;
  for (const item of cache.values()) size += item.bytes;
  for (const [key, item] of cache) {
    if (size <= CACHE_BYTES && cache.size <= 64) break;
    size -= item.bytes;
    cache.delete(key);
  }
  return index;
}

async function handle(request: Request, send: (reply: Reply) => void) {
  const { url } = request;
  let task = loading.get(url);
  if (request.type === "invalidate") {
    cache.delete(url);
    if (!url.startsWith("local:")) reload.add(url);
    task?.controller.abort();
    loading.delete(url);
    return;
  }
  const { id } = request;
  if (request.type === "cancel") {
    if (task?.ids.delete(id) && !task.ids.size) {
      task.controller.abort();
      loading.delete(url);
    }
    return;
  }

  try {
    let index = cache.get(url);
    if (index && request.type === "search") {
      cache.delete(url);
      cache.set(url, index);
    } else if (!index) {
      if (!task) {
        const controller = new AbortController();
        // An unavailable host must not hold an all-track search indefinitely.
        const deadline = setTimeout(() => controller.abort(), 20000);
        task = { controller, ids: new Set(), result: load(url, controller.signal, request.file).finally(() => clearTimeout(deadline)) };
        loading.set(url, task);
      }
      task.ids.add(id);
      index = await task.result;
      if (!task.ids.has(id)) return;
    }
    send({ id, hits: request.type === "search" ? index.search(request.query) : [] });
  } catch (error) {
    send({ id, error: error instanceof Error ? error.message : "Could not search this refBed index." });
  } finally {
    if (task && loading.get(url) === task) loading.delete(url);
  }
}

self.onmessage = (event: MessageEvent<Request>) => {
  void handle(event.data, reply => self.postMessage(reply));
};
