// Local HPRC checks use the browser's actual WebAssembly VFS and projection.
import assert from "node:assert/strict";
import { fstatSync, openSync, readSync } from "node:fs";
import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { buildSync } from "esbuild";
import { fileURLToPath } from "node:url";

const root = new URL("../../", import.meta.url);
const { outputFiles } = buildSync({
  stdin: {
    contents: `
      export { installFileVfs } from "./gbz/fileVfs";
      export { openSidecar } from "./gbz/sidecar";
      export { SqliteWasmGbzSource } from "./gbz/sqliteWasmSource";
      export { listHaplotypes, pathBounds } from "./gbz/bounds";
      export { queryInterval } from "./gbz/subgraph";
      export { project } from "./plot/projection";
      export { traceSequence, baseSite, positionOf, allele, contextAt, nativePosition, nativeBases } from "./plot/sequence";
    `,
    resolveDir: fileURLToPath(new URL("eg-browser/src/components/pangenome/", root)),
  },
  bundle: true, format: "esm", write: false, platform: "browser",
});
export const {
  installFileVfs, openSidecar, SqliteWasmGbzSource, listHaplotypes, pathBounds, queryInterval, project,
  traceSequence, baseSite, positionOf, allele, contextAt, nativePosition, nativeBases,
} = await import("data:text/javascript;base64," + Buffer.from(outputFiles[0].contents).toString("base64"));

export function local(path, descriptors) {
  const fd = openSync(path, "r");
  descriptors.push(fd);
  const stats = { size: fstatSync(fd).size, calls: 0, bytes: 0 };
  return {
    size: stats.size, stats,
    read(offset, length) {
      assert(offset >= 0 && length > 0 && offset + length <= stats.size);
      const data = new Uint8Array(length);
      for (let at = 0; at < length;) {
        const n = readSync(fd, data, at, length - at, offset + at);
        assert(n, "Unexpected EOF in " + path);
        at += n;
      }
      ++stats.calls;
      stats.bytes += length;
      return data;
    },
  };
}

export const sqlite = await sqlite3InitModule();
export const vfs = installFileVfs(sqlite);
