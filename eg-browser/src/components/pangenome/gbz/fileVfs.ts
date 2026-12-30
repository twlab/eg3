import type {
  Sqlite3Static,
  sqlite3_io_methods,
  sqlite3_vfs,
} from "@sqlite.org/sqlite-wasm";

/* `sqlite3.vfs` is real but absent from the published types, so the one
   call this needs is described here. A VFS method takes raw pointers and
   returns a result code; `never[]` is the parameter list every one of them
   is assignable to, which keeps the shape honest without reaching for any. */
type VfsMethods = Record<string, (...args: never[]) => number>;

interface VfsNamespace {
  vfs: {
    installVfs(opt: {
      io: { struct: sqlite3_io_methods; methods: VfsMethods };
      vfs: {
        struct: sqlite3_vfs;
        methods: VfsMethods;
        name: string;
        asDefault?: boolean;
      };
    }): void;
  };
}


/** Read-only SQLite file VFS. All reads run inside a dedicated worker. */
export interface SliceReader {
  size: number;
  etag?: string | null;
  // VFS callbacks may only return SQLite result codes. Keep the first
  // cause for the worker and prevent further reads after an I/O error.
  failure?: Error;
  read(offset: number, length: number): Uint8Array;
}

// SQLite usually needs a run of adjacent pages for a locus.
export const BLOCK_SIZE = 64 * 1024;
const MAX_BLOCKS = 256; // 16 MiB in addition to SQLite's own page cache.
interface CachedFileData {
  reader: SliceReader;
  blocks: Map<number, Uint8Array>;
}

function readThrough(cached: CachedFileData, into: Uint8Array, offset: number): number {
  const { reader, blocks } = cached;
  let done = 0;
  while (done < into.length && offset + done < reader.size) {
    const at = offset + done;
    const start = Math.floor(at / BLOCK_SIZE) * BLOCK_SIZE;
    let block = blocks.get(start);
    if (block) {
      blocks.delete(start);
    } else {
      block = reader.read(start, Math.min(BLOCK_SIZE, reader.size - start));
      if (blocks.size >= MAX_BLOCKS) {
        const oldest = blocks.keys().next();
        if (!oldest.done) blocks.delete(oldest.value);
      }
    }
    blocks.set(start, block);
    const within = at - start;
    const take = Math.min(into.length - done, block.length - within);
    if (take <= 0) break;
    into.set(block.subarray(within, within + take), done);
    done += take;
  }
  return done;
}

export interface FileVfs {
  name: string;
  add(reader: SliceReader): string;
  remove(path: string): void;
}

/**
 * Registers the VFS with SQLite. Call once per sqlite3 module.
 *
 * Read-only throughout: every method that would change the file answers
 * `SQLITE_READONLY`, and journal and WAL files are reported absent, so SQLite
 * never looks for the sidecar files a writable database would have. A
 * database has to be opened with `SQLITE_OPEN_READONLY` to match.
 */
export function installFileVfs(
  sqlite3: Sqlite3Static,
  name = "gbz-slice",
): FileVfs {
  const capi = sqlite3.capi;
  const wasm = sqlite3.wasm;

  const readers = new Map<string, SliceReader>();
  const byPointer = new Map<number, CachedFileData>();

  let counter = 0;

  const ioStruct = new capi.sqlite3_io_methods();
  const vfsStruct = new capi.sqlite3_vfs();
  vfsStruct.$iVersion = 2;
  /* Present at runtime on every struct class, absent from the types. */
  vfsStruct.$szOsFile = (
    capi.sqlite3_file as unknown as { structInfo: { sizeof: number } }
  ).structInfo.sizeof;
  vfsStruct.$mxPathname = 512;

  const io = {
    xClose(pFile: number) {
      const cached = byPointer.get(pFile);
      byPointer.delete(pFile);
      cached?.blocks.clear();
      return 0;
    },
    xRead(pFile: number, pDest: number, n: number, offset64: bigint | number) {
      const cached = byPointer.get(pFile);
      if (!cached || cached.reader.failure) return capi.SQLITE_IOERR_READ;
      const offset = Number(offset64);
      const buffer = new Uint8Array(n);
      let got: number;
      try {
        got = readThrough(cached, buffer, offset);
      } catch (error) {
        cached.reader.failure = error instanceof Error ? error : new Error("Could not read the graph.");
        return capi.SQLITE_IOERR_READ;
      }
      wasm.heap8u().set(buffer, pDest);
      /* SQLite wants the tail zeroed and a short read reported, which is how
         it tells a torn page from a page that was never written. */
      return got === n ? 0 : capi.SQLITE_IOERR_SHORT_READ;
    },
    xWrite() {
      return capi.SQLITE_READONLY;
    },
    xTruncate() {
      return capi.SQLITE_READONLY;
    },
    xSync() {
      return 0;
    },
    xFileSize(pFile: number, pSize64: number) {
      const cached = byPointer.get(pFile);
      if (!cached) return capi.SQLITE_IOERR;
      wasm.poke64(pSize64, BigInt(cached.reader.size));
      return 0;
    },
    /* Nothing else can be holding this file: it is one reader, read-only, in
       this worker. So locking is bookkeeping SQLite need not do. */
    xLock() {
      return 0;
    },
    xUnlock() {
      return 0;
    },
    xCheckReservedLock(_pFile: number, pResOut: number) {
      wasm.poke32(pResOut, 0);
      return 0;
    },
    xFileControl() {
      return capi.SQLITE_NOTFOUND;
    },
    xSectorSize() {
      return BLOCK_SIZE;
    },
    xDeviceCharacteristics() {
      /* The file cannot change underneath us, which lets SQLite skip the
         checks it would otherwise make on every read. */
      return capi.SQLITE_IOCAP_IMMUTABLE ?? 0x2000;
    },
  };

  const vfs = {
    xOpen(
      _pVfs: number,
      zName: number,
      pFile: number,
      flags: number,
      pOutFlags: number,
    ) {
      const path = zName ? (wasm.cstrToJs(zName) ?? "") : "";
      const reader = readers.get(path);
      if (!reader) return capi.SQLITE_CANTOPEN;
      if (flags & capi.SQLITE_OPEN_CREATE) return capi.SQLITE_READONLY;

      byPointer.set(pFile, { reader, blocks: new Map() });

      const handle = new capi.sqlite3_file(pFile);
      handle.$pMethods = ioStruct.pointer;
      handle.dispose();

      wasm.poke32(pOutFlags, capi.SQLITE_OPEN_READONLY);
      return 0;
    },
    xDelete() {
      return capi.SQLITE_READONLY;
    },
    xAccess(_pVfs: number, zName: number, _flags: number, pResOut: number) {
      /* Only the databases handed to `add` exist here. A journal or a WAL
         never does, which is what keeps SQLite from looking for one. */
      const path = zName ? (wasm.cstrToJs(zName) ?? "") : "";
      wasm.poke32(pResOut, readers.has(path) ? 1 : 0);
      return 0;
    },
    xFullPathname(_pVfs: number, zName: number, nOut: number, pOut: number) {
      /* The names are ours and already absolute, so this is a copy. */
      const path = zName ? (wasm.cstrToJs(zName) ?? "") : "";
      const bytes = new TextEncoder().encode(path);
      if (bytes.length + 1 > nOut) return capi.SQLITE_CANTOPEN;
      wasm.heap8u().set(bytes, pOut);
      wasm.poke8(pOut + bytes.length, 0);
      return 0;
    },
    xGetLastError(_pVfs: number, _nOut: number, pOut: number) {
      wasm.poke8(pOut, 0);
      return 0;
    },
    xCurrentTime(_pVfs: number, pOut: number) {
      /* Julian day, the way the unix VFS reports it. */
      wasm.poke64f(pOut, 2440587.5 + Date.now() / 86400000);
      return 0;
    },
    xCurrentTimeInt64(_pVfs: number, pOut: number) {
      wasm.poke64(pOut, BigInt(Date.now() + 210866760000000));
      return 0;
    },
    xRandomness(_pVfs: number, nByte: number, pOut: number) {
      const bytes = new Uint8Array(nByte);
      crypto.getRandomValues(bytes);
      wasm.heap8u().set(bytes, pOut);
      return nByte;
    },
    xSleep() {
      return 0;
    },
  };

  (sqlite3 as unknown as VfsNamespace).vfs.installVfs({
    io: { struct: ioStruct, methods: io as unknown as VfsMethods },
    vfs: {
      struct: vfsStruct,
      methods: vfs as unknown as VfsMethods,
      name,
      asDefault: false,
    },
  });

  return {
    name,
    add(reader: SliceReader) {
      const path = `/gbz/${++counter}.db`;
      readers.set(path, reader);
      return path;
    },
    remove(path: string) {
      readers.delete(path);
    },
  };
}

/* `FileReaderSync` is a worker global, so it is absent from the DOM lib this
   app is typed against. Declared here rather than adding the WebWorker lib,
   which would put every worker global in scope everywhere. */
declare const FileReaderSync: {
  new (): { readAsArrayBuffer(blob: Blob): ArrayBuffer };
};

/**
 * A `SliceReader` over a `File` the user picked.
 *
 * Only usable in a worker: `FileReaderSync` is defined nowhere else, and a
 * VFS read has to return bytes rather than a promise.
 */
export function fileReader(file: File): SliceReader {
  const reader = new FileReaderSync();
  return {
    size: file.size,
    read(offset, length) {
      const end = Math.min(offset + length, file.size);
      if (end <= offset) return new Uint8Array(0);
      return new Uint8Array(reader.readAsArrayBuffer(file.slice(offset, end)));
    },
  };
}
