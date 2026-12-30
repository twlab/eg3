import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import { listHaplotypes, pathBounds } from "./bounds";
import type { Request, Reply } from "./client";
import { remoteReader } from "./remote";
import { fileReader, installFileVfs, type SliceReader } from "./fileVfs";
import { SqliteWasmGbzSource } from "./sqliteWasmSource";
import { queryInterval } from "./subgraph";

// Each new graph gets its own worker, so the VFS never retains a previous input.
const engine = sqlite3InitModule();
let reader: SliceReader | undefined;
let graph: SqliteWasmGbzSource | undefined;

async function handle(message: Request): Promise<Reply> {
  const { token } = message;
  try {
    const sqlite3 = await engine;
    if (message.type === "open") {
      const source = message.input;
      const name = "url" in source ? "Remote graph" : source.name;
      reader = "url" in source ? await remoteReader(source.url) : fileReader(source);
      if (new TextDecoder().decode(reader.read(0, 16)) !== "SQLite format 3\0") {
        throw new Error("Choose a GBZ-base SQLite database (.gbz.db). Convert raw GBZ files with gbz-base construct first.");
      }
      graph = SqliteWasmGbzSource.open(sqlite3, installFileVfs(sqlite3), reader);
      const haplotypes = listHaplotypes(graph);
      if (!haplotypes.some(h => h.isReference)) {
        throw new Error("This graph has no indexed reference paths.");
      }
      return { token, result: { name, haplotypes } };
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
    if (message.type === "open" || reader?.failure) {
      graph?.close();
      graph = undefined;
    }
    return { token, error: reader?.failure?.message ?? (e instanceof Error ? e.message : "Cannot read this graph.") };
  }
}

self.onmessage = async ({ data }: MessageEvent<Request>) => self.postMessage(await handle(data));
