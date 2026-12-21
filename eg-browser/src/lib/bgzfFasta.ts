import { MAX_INDEX_BYTES, type ByteSource } from "./fastaBytes";

const MAX_BLOCK = 65536;
const EOF_BYTES = 28;
const CACHE_BLOCKS = 16;
const invalidIndex = () => new Error("Check the BGZF FASTA and its .gzi index. Regenerate both indexes after recompressing.");
const invalidBlock = () => new Error("The BGZF FASTA contains a truncated or corrupt block.");
const view = (bytes: Uint8Array) => new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);

// BGZF is a series of independent gzip members. The 'BC' extra subfield
// stores the total byte length of this member minus one (SAM v1, §4.1).
function blockLength(bytes: Uint8Array) {
  if (bytes[0] !== 31 || bytes[1] !== 139 || bytes[2] !== 8) throw invalidBlock();
  if (!(bytes[3] & 4)) throw new Error("Ordinary gzip does not support random access. Compress the FASTA with bgzip.");
  if (bytes.length < 28) throw invalidBlock();
  const data = view(bytes);
  const end = 12 + data.getUint16(10, true);
  if (end + 10 > bytes.length) throw invalidBlock();
  let size = 0;
  for (let offset = 12; offset < end;) {
    if (offset + 4 > end) throw invalidBlock();
    const length = data.getUint16(offset + 2, true);
    if (offset + 4 + length > end) throw invalidBlock();
    if (bytes[offset] === 66 && bytes[offset + 1] === 67) {
      if (size || length !== 2) throw invalidBlock();
      size = data.getUint16(offset + 4, true) + 1;
    }
    offset += 4 + length;
  }
  if (!size) throw new Error("Missing the BGZF block size. Compress the FASTA with bgzip.");
  if (size < end + 10 || size > bytes.length) throw invalidBlock();
  return size;
}

async function inflate(bytes: Uint8Array, expected?: number) {
  // The native stream checks CRC and ISIZE. Enforce the BGZF size limit as
  // output arrives even if the gzip footer underreports the actual length.
  const length = view(bytes).getUint32(bytes.length - 4, true);
  if (length > MAX_BLOCK) throw invalidBlock();
  if (expected !== undefined && length !== expected) throw invalidIndex();
  if (typeof DecompressionStream === "undefined") {
    throw new Error("This browser cannot decompress BGZF. Update your browser or use an uncompressed FASTA.");
  }
  const output = new Uint8Array(length);
  const reader = new Blob([new Uint8Array(bytes)]).stream().pipeThrough(new DecompressionStream("gzip")).getReader();
  let offset = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      output.set(value, offset);
      offset += value.length;
    }
  } catch {
    await reader.cancel().catch(() => {});
    throw invalidBlock();
  }
  if (offset !== length) throw invalidBlock();
  return output;
}

/** Translate uncompressed .fai offsets to BGZF byte ranges using a bgzip .gzi. */
export async function openBgzf(source: ByteSource, gzi: Uint8Array): Promise<ByteSource> {
  // Keep the binary index rather than allocating two JS numbers per block.
  // Entry zero (0, 0) is implicit, followed by little-endian uint64 pairs.
  if (gzi.length < 8 || gzi.length > MAX_INDEX_BYTES) throw invalidIndex();
  const data = view(gzi);
  const last = Number(data.getBigUint64(0, true));
  if (last !== (gzi.length - 8) / 16) throw invalidIndex();
  const compressed = (i: number) => i === 0 ? 0 : Number(data.getBigUint64(16 * i - 8, true));
  const plain = (i: number) => i === 0 ? 0 : Number(data.getBigUint64(16 * i, true));
  for (let i = 1; i <= last; i++) {
    const span = compressed(i) - compressed(i - 1);
    const length = plain(i) - plain(i - 1);
    if (span < 28 || span > MAX_BLOCK || length < 1 || length > MAX_BLOCK) throw invalidIndex();
  }
  const tail = source.size - compressed(last);
  if (tail < 28 || tail > MAX_BLOCK + EOF_BYTES) {
    throw new Error("Use a FASTA compressed with bgzip and its matching .gzi index. Ordinary gzip cannot be read by region.");
  }

  async function load(i: number) {
    const start = compressed(i);
    const end = i === last ? source.size : compressed(i + 1);
    const bytes = await source.read(start, end);
    if (bytes.length !== end - start) throw invalidBlock();
    const length = blockLength(bytes);
    if (length !== bytes.length) {
      // bgzip normally appends an empty terminator outside the index.
      const marker = bytes.subarray(length);
      if (i !== last || marker.length !== EOF_BYTES || blockLength(marker) !== EOF_BYTES) throw invalidIndex();
      await inflate(marker, 0);
    }
    return inflate(bytes.subarray(0, length), i === last ? undefined : plain(i + 1) - plain(i));
  }

  // Adjacent bases and concurrent batch queries frequently hit the same block.
  const cache = new Map<number, Promise<Uint8Array>>();
  function block(i: number) {
    const pending = cache.get(i) ?? load(i).catch(error => {
      if (cache.get(i) === pending) cache.delete(i);
      throw error;
    });
    cache.delete(i);
    cache.set(i, pending);
    if (cache.size > CACHE_BLOCKS) cache.delete(cache.keys().next().value!);
    return pending;
  }

  const [first, final] = await Promise.all([block(0), block(last)]);
  if (!first.length) throw invalidBlock();
  const size = plain(last) + final.length;
  return {
    size,
    async read(start, end) {
      if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start ||
          end > size || end - start > 4 * 1024 * 1024) {
        throw new Error("Invalid BGZF FASTA read range.");
      }
      if (start === end) return new Uint8Array(0);
      let low = 0, high = last + 1;
      while (low + 1 < high) {
        const mid = Math.floor((low + high) / 2);
        if (plain(mid) <= start) low = mid;
        else high = mid;
      }
      const output = new Uint8Array(end - start);
      for (let i = low; i <= last && plain(i) < end; i++) {
        const bytes = await block(i);
        const offset = plain(i);
        output.set(bytes.subarray(Math.max(0, start - offset), end - offset), Math.max(0, offset - start));
      }
      return output;
    },
  };
}
