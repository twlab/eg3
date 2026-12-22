import { Zip, ZipPassThrough } from "fflate";

import { MAX_PROJECT_BYTES, MAX_PROJECT_TRACKS } from "./limits";

const maxFiles = 3 + MAX_PROJECT_TRACKS * 3 + 3; // JSON, gene tracks and an optional BGZF reference
const maxName = 255;
const zipOverhead = 22 + maxFiles * (30 + 46 + 16 + 2 * maxName);
const tooLarge = "A genome project can contain up to 256 MiB of files. Choose fewer tracks or omit the reference.";
const damaged = "This project ZIP is incomplete or damaged. Choose the original download.";
const unsupported = "Choose the original EG3 project ZIP. Encrypted, compressed or repacked ZIPs are unsupported.";

function checkCount(count: number) {
  if (!count) throw new Error("The project ZIP is empty.");
  if (count > maxFiles) throw new Error("A genome project can contain at most " + maxFiles + " files.");
}

function checkName(name: string, seen: Set<string>) {
  if (name.length > maxName || !/^[a-zA-Z0-9][a-zA-Z0-9_.-]*$/.test(name) || name.endsWith(".") ||
      /^(con|prn|aux|nul|com[1-9]|lpt[1-9])($|\.)/i.test(name)) {
    throw new Error("The project contains an unsafe filename or a folder.");
  }
  const key = name.toLowerCase();
  if (seen.has(key)) throw new Error("The project contains duplicate filenames.");
  seen.add(key);
}

// The annotations are already compressed. Use fflate's stored stream to
// compute CRC32 in bounded chunks, both when writing and checking a file.
async function feed(file: Blob, entry: ZipPassThrough) {
  const chunk = 2 * 1024 * 1024;
  for (let offset = 0; offset < file.size; offset += chunk) {
    const bytes = await file.slice(offset, offset + chunk).arrayBuffer();
    entry.push(new Uint8Array(bytes));
  }
  entry.push(new Uint8Array(0), true);
}

export function checkEntries(entries: Map<string, File>) {
  checkCount(entries.size);
  const names = new Set<string>();
  let size = 0;
  for (const [name, file] of entries) {
    checkName(name, names);
    size += file.size;
    if (size > MAX_PROJECT_BYTES) throw new Error(tooLarge);
  }
}

export async function writeArchive(entries: Map<string, File>): Promise<Blob> {
  checkEntries(entries);
  const parts: Blob[] = [];
  const zip = new Zip((error, bytes) => {
    if (error) throw error;
    if (bytes.length) parts.push(new Blob([bytes]));
  });
  for (const [name, file] of entries) {
    const entry = new ZipPassThrough(name);
    entry.mtime = new Date(2000, 0, 1);
    zip.add(entry);
    await feed(file, entry);
  }
  zip.end();
  return new Blob(parts, { type: "application/zip" });
}

async function read(file: File, offset: number, length: number) {
  const buffer = await file.slice(offset, offset + length).arrayBuffer();
  if (buffer.byteLength !== length) throw new Error(damaged);
  return new DataView(buffer);
}

// fflate's general-purpose unzip does not verify CRCs or expose duplicate
// names. Accept only single-disk, stored files with matching local and
// central records, no extra fields, comments, gaps or overlapping data.
export async function readArchive(file: File): Promise<Map<string, File>> {
  if (file.size > MAX_PROJECT_BYTES + zipOverhead) throw new Error(tooLarge);
  if (file.size < 22) throw new Error(damaged);
  const end = await read(file, file.size - 22, 22);
  if (end.getUint32(0, true) !== 0x06054b50) throw new Error(damaged);
  const count = end.getUint16(10, true);
  if (end.getUint32(4, true) || end.getUint16(8, true) !== count || end.getUint16(20, true)) {
    throw new Error(unsupported);
  }
  checkCount(count);
  const length = end.getUint32(12, true);
  const start = end.getUint32(16, true);
  if (start + length + 22 !== file.size || length > count * (46 + maxName)) throw new Error(damaged);

  const dir = await read(file, start, length);
  const names = new Set<string>();
  const files = new Map<string, File>();
  const checksums = new Map<string, number>();
  let cursor = 0, offset = 0, total = 0;
  for (let i = 0; i < count; i++) {
    if (cursor + 46 > length || dir.getUint32(cursor, true) !== 0x02014b50) throw new Error(damaged);
    const flags = dir.getUint16(cursor + 8, true);
    const method = dir.getUint16(cursor + 10, true);
    // Streaming ZIPs put CRC and sizes after the data (bit 3). zipSync
    // places them directly in the local header. Neither needs inflation.
    if ((flags !== 0 && flags !== 8) || method !== 0 || dir.getUint16(cursor + 4, true) !== 20 ||
        dir.getUint16(cursor + 6, true) !== 20 || dir.getUint32(cursor + 30, true) ||
        dir.getUint32(cursor + 34, true) || dir.getUint32(cursor + 38, true)) throw new Error(unsupported);

    const size = dir.getUint32(cursor + 24, true);
    const nameLength = dir.getUint16(cursor + 28, true);
    const next = cursor + 46 + nameLength;
    const payload = offset + 30 + nameLength;
    total += size;
    if (total > MAX_PROJECT_BYTES) throw new Error(tooLarge);
    if (size !== dir.getUint32(cursor + 20, true) || dir.getUint32(cursor + 42, true) !== offset ||
        nameLength > maxName || next > length || payload + size + (flags ? 16 : 0) > start) {
      throw new Error(damaged);
    }
    const name = String.fromCharCode(...new Uint8Array(dir.buffer, cursor + 46, nameLength));
    checkName(name, names);

    const local = await read(file, offset, 30 + nameLength);
    if (local.getUint32(0, true) !== 0x04034b50) throw new Error(damaged);
    // Version, flags, method, time, CRC, sizes and name must agree.
    for (let j = 4; j < local.byteLength; j++) {
      const expected = flags && j >= 14 && j < 26 ? 0 : dir.getUint8(cursor + j + (j < 30 ? 2 : 16));
      if (local.getUint8(j) !== expected) throw new Error(damaged);
    }
    offset = payload + size;
    if (flags) {
      const descriptor = await read(file, offset, 16);
      if (descriptor.getUint32(0, true) !== 0x08074b50) throw new Error(damaged);
      for (const j of [4, 8, 12]) {
        if (descriptor.getUint32(j, true) !== dir.getUint32(cursor + 12 + j, true)) throw new Error(damaged);
      }
      offset += 16;
    }
    files.set(name, new File([file.slice(payload, payload + size)], name));
    checksums.set(name, dir.getUint32(cursor + 16, true));
    cursor = next;
  }
  if (cursor !== length || offset !== start) throw new Error(damaged);
  // Validate the complete directory and combined size before reading payloads.
  for (const [name, member] of files) {
    const entry = new ZipPassThrough(name);
    entry.ondata = () => {};
    await feed(member, entry);
    if ((entry.crc >>> 0) !== checksums.get(name)) throw new Error(damaged);
  }
  return files;
}
