import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { listHaplotypes, pathBounds } from "./bounds";
import type { Request, Reply } from "./client";
import { publicGraphUrl, remoteIndex, remoteReader } from "./remote";
import { hprcPicker, hprcStartup } from "./hprcPicker";
import { openSidecar } from "./sidecar";
import { fileReader, installFileVfs, type SliceReader } from "./fileVfs";
import { SqliteWasmGbzSource } from "./sqliteWasmSource";
import { queryInterval } from "./subgraph";
import { VisitLimitError } from "./visitLimit";

// Each new graph gets its own worker, so the VFS never retains a previous input.
const engine = sqlite3InitModule();
let reader: SliceReader | undefined;
let graph: SqliteWasmGbzSource | undefined;
let index: ReturnType<typeof openSidecar> | undefined;

async function handle(message: Request): Promise<Reply> {
  const { token } = message;
  try {
    const sqlite3 = await engine;
    if (message.type === "open") {
      const source = message.input;
      const vfs = installFileVfs(sqlite3);
      const file = "url" in source ? publicGraphUrl(source.url) : "file" in source ? source.file : source;
      const name = typeof file === "string" ? "Remote graph" : file.name;
      const sidecar = "url" in source ? source.indexUrl || undefined : "index" in source ? source.index : undefined;
      let data: SliceReader;
      if (typeof file === "string" && typeof sidecar === "string") {
        // xRead must be synchronous. Isolate the index so that reading
        // a checksum from a graph callback never re-enters graph SQLite.
        const [engine, source] = await Promise.all([sqlite3InitModule(), remoteIndex(sidecar)]);
        index = openSidecar(engine, installFileVfs(engine), source);
        const plan = hprcStartup(file, sidecar, source, index.version);
        [data] = await Promise.all([
          remoteReader(file, index.version, plan?.graph),
          plan && source.preload?.(plan.index),
        ]);
      } else {
        if (sidecar && typeof sidecar !== "string") index = openSidecar(sqlite3, vfs, fileReader(sidecar));
        data = typeof file === "string" ? await remoteReader(file) : fileReader(file);
      }
      reader = index ? index.verify(data, sqlite3) : data;
      if (new TextDecoder().decode(reader.read(0, 16)) !== "SQLite format 3\0") {
        throw new Error("Choose a GBZ-base SQLite database (.gbz.db). Convert raw GBZ files with gbz-base construct first.");
      }
      graph = SqliteWasmGbzSource.open(sqlite3, vfs, reader, index?.db);
      const preset = typeof sidecar === "string" && index
        ? hprcPicker(sidecar, index.reader.etag, index.version.sourceHash) : undefined;
      const haplotypes = preset ?? listHaplotypes(graph);
      if (!haplotypes.some(h => h.isReference)) {
        throw new Error("This graph has no indexed reference paths.");
      }
      return { token, result: { name, haplotypes, sourceHash: index?.version.sourceHash, indexFormat: index?.version.format } };
    }
    if (reader?.failure) throw reader.failure;
    if (!graph) throw new Error("Open a graph before choosing a reference.");
    if (message.type === "bounds") return { token, result: pathBounds(graph, message.input) };
    const { start, end, haplotype } = message.input;
    if (!Number.isSafeInteger(haplotype) || !Number.isSafeInteger(start) || !Number.isSafeInteger(end) ||
        start < 0 || end <= start) throw new Error("Choose a valid reference haplotype and interval.");
    if (end - start > 150_000) throw new Error("Zoom in to 150 kb or less to view this graph.");
    return { token, result: queryInterval(graph, { context: 32, walkOn: true, ...message.input }) };
  } catch (e) {
    const failure = reader?.failure ?? index?.reader.failure;
    if (message.type === "open" || failure) {
      graph?.close();
      graph = undefined;
      index?.close();
      index = undefined;
    }
    if (!failure && e instanceof VisitLimitError) return { token, error: e.message, code: "visit-limit" };
    return { token, error: failure?.message ?? (e instanceof Error ? e.message : "Cannot read this graph.") };
  }
}

self.onmessage = async ({ data }: MessageEvent<Request>) => self.postMessage(await handle(data));
