import sqlite3InitModule from "@sqlite.org/sqlite-wasm";
import type { Sqlite3Static } from "@sqlite.org/sqlite-wasm";

import { listHaplotypes, pathBounds } from "../bounds";
import type { HaplotypeSummary } from "../bounds";
import { fileReader, installFileVfs, takeReadFailure, urlInfo, urlReader } from "../fileVfs";
import type { FileVfs, SliceReader } from "../fileVfs";
import { browserListStore, keepHaplotypes, keptHaplotypes } from "../keptList";
import { SqliteWasmGbzSource } from "../sqliteWasmSource";
import { queryInterval, tallyOf } from "../subgraph";
import { packCarriers } from "../tallyWire";
import type { DatabaseSummary, GbzRequest, GbzResponse } from "./protocol";

/* ══════════════════════════════════════════════════════════════════════════
   Owns the GBZ-base databases the user has opened.

   Everything runs here rather than on the main thread for two reasons. A query
   decodes hundreds of node records and walks them, which is enough to drop
   frames. And the databases are read through `FileReaderSync`, which exists
   only in a worker - see `fileVfs.ts` for why a synchronous read is the one
   thing this needs.
   ══════════════════════════════════════════════════════════════════════════ */

let engine: Promise<{ sqlite3: Sqlite3Static; vfs: FileVfs }> | null = null;
const loadEngine = () => {
  if (!engine) {
    engine = sqlite3InitModule().then((sqlite3) => ({
      sqlite3,
      vfs: installFileVfs(sqlite3),
    }));
  }
  return engine;
};

const open = new Map<string, SqliteWasmGbzSource>();

/* Where a hosted database's list of haplotypes is kept between visits. */
const listStore = browserListStore();

/* Work for the moment after the reply to the message in hand has gone: see
   openDatabase. */
let afterReply: (() => void) | null = null;

function sourceFor(id: string): SqliteWasmGbzSource {
  const source = open.get(id);
  if (!source) throw new Error(`Database "${id}" is not open`);
  return source;
}

/* A database read from disk or from a web server: the reader is the only
   difference, and nothing past this line knows which it is. */
async function openDatabase(
  id: string,
  name: string,
  reader: SliceReader,
  url?: string,
  /* False when opened again only to query, as a page refresh does: the
     haplotype list is a read of the whole Paths table, and only the start
     page shows it. A query finds its own path. */
  listPaths = true,
  /* A hosted file's first hundred bytes (fileVfs.ts urlInfo): with it the
     list of haplotypes is taken from the browser's store where this file's is
     kept there, and kept there once read. */
  stamp?: string,
): Promise<DatabaseSummary> {
  const { sqlite3, vfs } = await loadEngine();
  open.get(id)?.close();

  const source = SqliteWasmGbzSource.open(sqlite3, vfs, reader);
  let tags: Record<string, string>;
  try {
    tags = source.tags();
  } catch {
    source.close();
    throw new Error(
      `${name} is not a GBZ-base database (no Tags table). Convert a .gbz with gbz2db first.`,
    );
  }
  if (!tags.version) {
    source.close();
    throw new Error(`${name} is missing the GBZ-base version tag`);
  }

  let haplotypes: HaplotypeSummary[] = [];
  let kept = false;
  if (listPaths) {
    const held =
      url && stamp ? await keptHaplotypes(listStore, url, stamp, tags) : null;
    if (held) {
      haplotypes = held;
      kept = true;
    } else {
      haplotypes = listHaplotypes(source);
      if (url && stamp) {
        void keepHaplotypes(listStore, url, stamp, tags, haplotypes);
      }
    }
  }
  const reference = haplotypes.find((h) => h.isReference) ?? null;
  open.set(id, source);

  /* The list came from the store, so the names in the file are still unread,
     and the first range or view asked for would wait for them: the whole
     Paths table where the file has no index of names, a few pages where it
     has. They are read now, once the start page has its answer, while the
     reader is choosing a region. A message that comes meanwhile waits for
     bytes it would have had to fetch itself. */
  if (kept && reference) {
    afterReply = () => {
      try {
        if (open.get(id) === source) {
          source.pathsNamed(
            reference.sample,
            reference.contig,
            reference.haplotype,
          );
        }
      } catch {
        /* Nothing is lost: the first look-up reads them. */
      }
    };
  }

  return {
    id,
    name,
    bytes: reader.size,
    url,
    tags,
    haplotypes,
    reference,
    /* Not measured here: a path's range is a walk to its end, record by
       record over the network, and the path the reader goes on to pick is
       often another. The start page measures the one picked; see
       LocalDatabaseCard. */
    referenceBounds: null,
  };
}

async function handle(request: GbzRequest): Promise<GbzResponse> {
  const { token } = request;
  /* A read failure left from an earlier request is not this one's. */
  takeReadFailure();
  try {
    switch (request.type) {
      case "warm":
        await loadEngine();
        return { token, ok: true, type: "warm" };
      case "open":
        return {
          token,
          ok: true,
          type: "open",
          summary: await openDatabase(
            request.id,
            request.name,
            fileReader(request.file),
          ),
        };
      case "openUrl": {
        const info = await urlInfo(request.url);
        return {
          token,
          ok: true,
          type: "open",
          summary: await openDatabase(
            request.id,
            request.name,
            urlReader(request.url, info.size),
            request.url,
            request.listPaths ?? true,
            info.stamp,
          ),
        };
      }
      case "close":
        open.get(request.id)?.close();
        open.delete(request.id);
        return { token, ok: true, type: "close" };
      case "interval":
        return {
          token,
          ok: true,
          type: "interval",
          result: queryInterval(sourceFor(request.id), request.query),
        };
      case "tally":
        return {
          token,
          ok: true,
          type: "tally",
          carriers: (() => {
            const carriers = tallyOf(sourceFor(request.id), request.tally);
            return carriers ? packCarriers(carriers) : null;
          })(),
        };
      case "pathBounds":
        return {
          token,
          ok: true,
          type: "pathBounds",
          result: pathBounds(sourceFor(request.id), request.query),
        };
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    /* SQLite reports a failed read as "disk I/O error"; what the reader saw
       says what happened (fileVfs.ts takeReadFailure). */
    const why = takeReadFailure();
    return {
      token,
      ok: false,
      error: why && /SQLITE_IOERR/.test(message) ? `${why} (SQLite: ${message})` : message,
    };
  }
}

self.onmessage = async (event: MessageEvent<GbzRequest>) => {
  const response = await handle(event.data);

  self.postMessage(response);
  const later = afterReply;
  afterReply = null;
  if (later) setTimeout(later, 0);
};
