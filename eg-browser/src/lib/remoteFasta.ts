import { MAX_INDEX_BYTES, type ByteSource } from "./fastaBytes";

const PAGE = 64 * 1024;
const MAX_PAGES = 32;
const MAX_REQUESTS = 6;

function fileUrl(value: string): URL {
  const path = value.trim();
  const invalid = new Error("Use an HTTP, HTTPS or s3:// file URL without embedded credentials.");
  if (!/^(https?|s3):\/\//i.test(path) || /[\\\r\n\t]/.test(path)) throw invalid;
  let url: URL;
  try {
    url = new URL(path);
  } catch {
    throw invalid;
  }
  if (url.username || url.password) throw invalid;
  url.hash = "";
  if (url.protocol === "s3:") {
    const bucket = url.hostname;
    if (url.port || !/^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/.test(bucket) || bucket.includes("..") ||
        !url.pathname || url.pathname === "/") throw invalid;
    // The wildcard S3 TLS certificate cannot cover dots in a bucket name.
    const base = bucket.includes(".") ? "https://s3.amazonaws.com/" + bucket : "https://" + bucket + ".s3.amazonaws.com";
    return new URL(base + url.pathname + url.search);
  }
  return url;
}

export function resolveFastaUrls(value: string, fai?: string, gzi?: string) {
  const source = fileUrl(value);
  // A signed query belongs to exactly one object. Indexes that require
  // their own signatures must be supplied explicitly.
  const base = source.origin + source.pathname;
  const compressed = /\.(?:gz|bgz|bgzf)$/i.test(source.pathname);
  const blockIndex = gzi?.trim() ? fileUrl(gzi).href : compressed ? base + ".gzi" : undefined;
  return {
    url: source.href,
    fai: fai?.trim() ? fileUrl(fai).href : base + ".fai",
    ...(blockIndex && { gzi: blockIndex }),
  };
}

// Only our own messages can leave the worker. Fetch failures and redirects
// can contain private query parameters.
class ReadError extends Error {}
type Identity = { size: number; validator: string | null };

async function load(url: string, range?: { start: number; identity?: Identity }) {
  const signal = AbortSignal.timeout(30_000);
  const start = range?.start ?? 0;
  const end = Math.min(start + PAGE, range?.identity?.size ?? Number.MAX_SAFE_INTEGER);
  let reader: ReadableStreamDefaultReader<Uint8Array> | undefined;
  try {
    const response = await fetch(url, {
      signal, credentials: "omit", referrerPolicy: "no-referrer", cache: "no-store",
      headers: range ? { Range: "bytes=" + start + "-" + (end - 1) } : undefined,
    });
    reader = response.body?.getReader();
    if (response.url) {
      const target = new URL(response.url);
      if (!/^https?:$/.test(target.protocol) || target.username || target.password) {
        throw new ReadError("Invalid FASTA redirect.");
      }
    }
    const file = range ? "FASTA" : "FASTA index";
    if (!response.ok || !reader) throw new ReadError(file + " request failed (HTTP " + response.status + ").");

    const headers = response.headers;
    const validator = headers.get("ETag") ?? headers.get("Last-Modified");
    let size = 0;
    let limit = MAX_INDEX_BYTES;
    if (range) {
      // Abort a server that ignored Range before consuming its full response.
      if (response.status !== 206) throw new ReadError("The FASTA server must support byte ranges (HTTP 206).");
      const match = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(headers.get("Content-Range") ?? "");
      if (!match) throw new ReadError("The FASTA server must return Content-Range and expose it through CORS.");
      size = Number(match[3]);
      if (!Number.isSafeInteger(size) || size <= start || Number(match[1]) !== start ||
          Number(match[2]) !== Math.min(end, size) - 1) {
        throw new ReadError("The server returned an invalid FASTA byte range.");
      }
      if (range.identity && (size !== range.identity.size || validator !== range.identity.validator)) {
        throw new ReadError("The FASTA changed. Reconnect the reference and its indexes.");
      }
      if (!/^(identity)?$/i.test(headers.get("Content-Encoding") ?? "")) {
        throw new ReadError("Serve FASTA bytes without HTTP Content-Encoding, including BGZF files.");
      }
      limit = Math.min(end, size) - start;
    } else if (response.status !== 200) {
      throw new ReadError("Expected a complete FASTA index.");
    }

    const tooLarge = range ? "The FASTA byte range was too large." : "Choose a FASTA index up to 32 MiB.";
    const length = Number(headers.get("Content-Length"));
    if (length > limit) throw new ReadError(tooLarge);
    if (range && headers.has("Content-Length") && length !== limit) {
      throw new ReadError("Invalid FASTA byte range length.");
    }
    // Bound decoded bytes even for chunked or compressed responses.
    let bytes = new Uint8Array(range ? limit : PAGE);
    let used = 0;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const next = used + value.length;
      if (next > limit) throw new ReadError(tooLarge);
      if (next > bytes.length) {
        const grown = new Uint8Array(Math.min(limit, Math.max(next, bytes.length * 2)));
        grown.set(bytes);
        bytes = grown;
      }
      bytes.set(value, used);
      used = next;
    }
    if (!used || (range && used !== limit)) throw new ReadError("Empty or truncated " + file + " response.");
    return { bytes: bytes.length === used ? bytes : bytes.slice(0, used), size, validator };
  } catch (error) {
    if (error instanceof ReadError) throw error;
    if (signal.aborted) throw new Error("The FASTA request timed out. Try again.");
    throw new Error("Could not read the FASTA or its indexes. Check the URLs and the server’s CORS settings.");
  } finally {
    void reader?.cancel().catch(() => {});
  }
}

export async function fetchFastaIndex(url: string): Promise<Uint8Array> {
  return (await load(fileUrl(url).href)).bytes;
}

export async function openRemoteBytes(value: string): Promise<ByteSource> {
  const url = fileUrl(value).href;
  // This probe also supplies the first page. No HEAD request is required.
  const { bytes, ...identity } = await load(url, { start: 0 });
  const { size } = identity;
  const pages = new Map<number, Promise<Uint8Array>>([[0, Promise.resolve(bytes)]]);
  const waiting: (() => void)[] = [];
  let active = 0;

  async function request(start: number) {
    if (active < MAX_REQUESTS) active++;
    else await new Promise<void>(resolve => waiting.push(resolve));
    try {
      return (await load(url, { start, identity })).bytes;
    } finally {
      const next = waiting.shift();
      if (next) next();
      else active--;
    }
  }

  // Share in-flight reads across the navigator, ruler and nearby batch hits.
  // Each new attachment gets a fresh cache, even for the same file URL.
  function page(start: number) {
    const cached = pages.get(start);
    if (cached) pages.delete(start);
    const pending: Promise<Uint8Array> = cached ?? request(start).catch(error => {
      if (pages.get(start) === pending) pages.delete(start);
      throw error;
    });
    pages.set(start, pending);
    if (pages.size > MAX_PAGES) pages.delete(pages.keys().next().value!);
    return pending;
  }

  return {
    size,
    async read(start, end) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 ||
          end < start || end > size || end - start > 4 * 1024 * 1024) {
        throw new Error("Invalid FASTA read interval.");
      }
      const result = new Uint8Array(end - start);
      if (!result.length) return result;
      // Batch nearby pages so long intervals don't pay one network round trip
      // per page, and stop scheduling on a bad response.
      for (let base = start - start % PAGE; base < end; base += MAX_REQUESTS * PAGE) {
        const count = Math.min(MAX_REQUESTS, Math.ceil((end - base) / PAGE));
        const chunks = await Promise.all(Array.from({ length: count }, (_, i) => page(base + i * PAGE)));
        chunks.forEach((chunk, i) => {
          const offset = base + i * PAGE;
          result.set(chunk.subarray(Math.max(start - offset, 0), end - offset), Math.max(offset - start, 0));
        });
      }
      return result;
    },
  };
}
