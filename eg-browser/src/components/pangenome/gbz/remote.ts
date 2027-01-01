import { parsePublicFasta } from "wuepgg3-track/src/genome-hub/publicFasta";
import { MAX_UNINDEXED_BYTES } from "./anchors";
import { BLOCK_SIZE, type SliceReader } from "./fileVfs";

const networkError = "Could not reach the graph. Check the network, public access and CORS settings.";
const mismatch = "The graph changed while it was open. Reopen it to load the new version.";
export const indexMismatch = "The graph and path index do not match. Open the matching versions or rebuild the index.";

export function publicGraphUrl(input: string): string {
  try {
    // Reuse the same public file policy as the hosted assembly importer.
    const url = new URL(parsePublicFasta({ url: input.trim() }).url);
    if (url.protocol !== "https:") throw new Error();
    return url.href;
  } catch {
    throw new Error("Enter a public HTTPS graph URL without credentials, a query string or a fragment.");
  }
}

class MissingHeaders extends Error {}
interface Version { size: number; etag: string | null; ifMatch?: string }

function checkRange(status: number, headers: Headers, start: number, length: number, version?: Version) {
  if (status === 412 && version?.ifMatch) throw new Error(indexMismatch);
  if (status === 200) throw new Error("The server ignored the byte range. Enable HTTP 206 responses or open a local graph.");
  if (status !== 206) throw new Error(status ? "The graph server returned HTTP " + status + "." : networkError);
  const contentRange = headers.get("Content-Range");
  if (!contentRange) throw new MissingHeaders("Cannot see Content-Range. Expose Content-Range and ETag in the server’s CORS settings.");
  const parts = /^bytes (\d+)-(\d+)\/(\d+)$/i.exec(contentRange);
  const size = Number(parts?.[3]);
  // Some hosts enforce If-Match without exposing ETag to JavaScript. Only
  // indexed reads can supply a pin and they also check every block digest.
  const etag = headers.get("ETag") ?? version?.ifMatch ?? null;
  if (version && (size !== version.size || etag !== version.etag)) {
    throw new Error(version.ifMatch ? indexMismatch : mismatch);
  }
  if (!parts || !Number.isSafeInteger(size) || size <= start || Number(parts[1]) !== start ||
      Number(parts[2]) !== Math.min(start + length, size) - 1) {
    throw new Error("The server returned the wrong byte range for this graph.");
  }
  if (size > BLOCK_SIZE && (!etag || !/^"[^"]+"$/.test(etag))) {
    throw new MissingHeaders("The graph needs a strong ETag. Expose ETag in the server’s CORS settings or provide a matching path index with a pinned ETag.");
  }
  const encoding = headers.get("Content-Encoding");
  const amount = headers.get("Content-Length");
  if ((encoding && encoding !== "identity") || (amount !== null && Number(amount) !== Math.min(size - start, length))) {
    throw new Error("Invalid graph response length or encoding. Serve the database without HTTP compression.");
  }
  return { size, etag, ifMatch: version?.ifMatch };
}

function request(url: string, range?: string, ifMatch?: string) {
  return fetch(url, {
    headers: range ? { Range: range, ...(ifMatch ? { "If-Match": ifMatch } : {}) } : undefined,
    credentials: "omit", cache: "no-store", redirect: "error", referrerPolicy: "no-referrer",
  }).catch(() => { throw new Error(networkError); });
}

// Bound the stream even when a host omits or misreports Content-Length.
async function readLimited(response: Response, limit: number) {
  const stream = response.body?.getReader();
  if (!stream) throw new Error("The graph server sent an empty response.");
  try {
    const bytes = new Uint8Array(limit);
    let used = 0;
    for (;;) {
      const { done, value } = await stream.read().catch(() => { throw new Error(networkError); });
      if (done) return bytes.subarray(0, used);
      if (used + value.length > limit) throw new Error("The graph response exceeds the requested range.");
      bytes.set(value, used);
      used += value.length;
    }
  } finally {
    await stream.cancel().catch(() => {});
  }
}

// Some public hosts (e.g. raw GitHub) support ranges but don't expose
// Content-Range or ETag to JavaScript. Never splice unversioned responses.
// For a small SQLite file read one bounded snapshot instead. The page count
// is usable only when the change counter matches the version-valid-for field.
async function snapshot(url: string, response: Response, reason: Error) {
  const first = await readLimited(response, BLOCK_SIZE);
  if (first.length < 100 || new TextDecoder().decode(first.subarray(0, 16)) !== "SQLite format 3\0") throw reason;
  const header = new DataView(first.buffer, first.byteOffset, first.length);
  const raw = header.getUint16(16);
  const page = raw === 1 ? 65536 : raw;
  const size = page * header.getUint32(28);
  if (page < 512 || (page & (page - 1)) !== 0 || header.getUint32(24) !== header.getUint32(92) ||
      size > MAX_UNINDEXED_BYTES || first.length !== Math.min(BLOCK_SIZE, size)) throw reason;
  let bytes = first;
  if (size > first.length) {
    const full = await request(url);
    const length = full.headers.get("Content-Length");
    if (full.status !== 200 || (length !== null && Number(length) !== size)) {
      await full.body?.cancel();
      throw reason;
    }
    bytes = await readLimited(full, size);
    if (bytes.length !== size || !first.every((byte, i) => bytes[i] === byte)) throw new Error(mismatch);
  }
  return { version: { size, etag: null }, bytes };
}

// Stop a server ignoring Range at the headers, before materializing its entire response.
async function fetchRange(url: string, start: number, amount: number, pin?: Version) {
  const response = await request(url, "bytes=" + start + "-" + (start + amount - 1), pin?.ifMatch);
  let version: Version;
  try {
    version = checkRange(response.status, response.headers, start, amount, pin);
  } catch (error) {
    if (!pin && start === 0 && error instanceof MissingHeaders) return snapshot(url, response, error);
    await response.body?.cancel().catch(() => {});
    throw error;
  }
  const length = Math.min(amount, version.size - start);
  const bytes = await readLimited(response, length);
  if (bytes.length !== length) throw new Error("The graph server sent an incomplete range.");
  return { version, bytes };
}

// Only the built-in, versioned HPRC plan supplies these zero-based blocks.
// A tuple combines adjacent blocks into one request. Publish the batch only
// after every response has passed the same checks as the first block.
type RangePlan = readonly (number | readonly [first: number, count: number])[];
async function prefetch(url: string, version: Version, plan: RangePlan) {
  const blocks = new Map<number, Uint8Array>();
  await Promise.all(plan.map(async entry => {
    const [first, count] = typeof entry === "number" ? [entry, 1] : entry;
    const start = first * BLOCK_SIZE;
    const { bytes } = await fetchRange(url, start, count * BLOCK_SIZE, version);
    for (let i = 0; i < bytes.length; i += BLOCK_SIZE) {
      blocks.set(start + i, bytes.subarray(i, i + BLOCK_SIZE));
    }
  }));
  return blocks;
}

// Hand each block off once to the normal verification and VFS cache path.
function take(blocks: Map<number, Uint8Array> | undefined, offset: number, length: number) {
  const bytes = blocks?.get(offset);
  if (bytes?.length !== length) return;
  blocks?.delete(offset);
  return bytes;
}

// Adapted from IntegratePb's urlReader. SQLite's xRead must return its
// bytes synchronously. Only the dedicated graph worker executes this code.
function readBlock(url: string, version: Version, start: number, length: number) {
  const xhr = new XMLHttpRequest();
  xhr.open("GET", url, false);
  xhr.responseType = "arraybuffer";
  xhr.setRequestHeader("Range", "bytes=" + start + "-" + (start + length - 1));
  if (version.ifMatch) xhr.setRequestHeader("If-Match", version.ifMatch);
  try {
    xhr.send();
  } catch {
    throw new Error(networkError);
  }
  if (xhr.responseURL !== url) throw new Error("Use the direct HTTPS graph address without redirects.");
  const headers = new Headers();
  for (const name of ["ETag", "Content-Range", "Content-Length", "Content-Encoding"]) {
    const value = xhr.getResponseHeader(name);
    if (value !== null) headers.set(name, value);
  }
  checkRange(xhr.status, headers, start, length, version);
  const bytes = new Uint8Array(xhr.response);
  if (bytes.length !== length) throw new Error("The graph server sent an incomplete range.");
  return bytes;
}

export async function remoteReader(address: string, index?: { size: number; etag: string | null }, plan?: RangePlan): Promise<SliceReader> {
  const url = publicGraphUrl(address);
  const pin = index?.etag ? { ...index, ifMatch: index.etag } : undefined;
  const [{ version, bytes }, blocks] = await Promise.all([
    fetchRange(url, 0, BLOCK_SIZE, pin),
    pin && plan ? prefetch(url, pin, plan) : undefined,
  ]);
  return {
    size: version.size, etag: version.etag,
    read(offset, length) {
      if (offset + length <= bytes.length) return bytes.subarray(offset, offset + length);
      return take(blocks, offset, length) ?? readBlock(url, version, offset, length);
    },
  };
}

// A checksum lookup can span two blocks, and nearby graph reads can
// touch the next part. Start with a pair, then batch longer Paths scans.
export type RemoteIndex = SliceReader & { preload?: (plan: RangePlan) => Promise<void> };

export async function remoteIndex(address: string): Promise<RemoteIndex> {
  const source = await remoteReader(address);
  if (source.size <= MAX_UNINDEXED_BYTES || !source.etag) return source;
  const version = { size: source.size, etag: source.etag };
  let ahead: Map<number, Uint8Array> | undefined;
  let start = 0, next = 0, run = 0;
  let batch: Uint8Array | undefined;
  return {
    size: source.size, etag: source.etag,
    async preload(plan) {
      ahead = await prefetch(publicGraphUrl(address), version, plan);
    },
    read(offset, length) {
      const hit = take(ahead, offset, length);
      if (hit) return hit;
      run = offset === next ? run + 1 : 1;
      next = offset + length;
      if (!batch || offset < start || next > start + batch.length) {
        if (run < 2) return source.read(offset, length);
        start = offset;
        const blocks = run === 2 ? 2 : 8;
        batch = source.read(start, Math.min(blocks * BLOCK_SIZE, source.size - start));
      }
      // Let the file cache evict each block independently of the batch.
      return batch.slice(offset - start, next - start);
    },
  };
}
