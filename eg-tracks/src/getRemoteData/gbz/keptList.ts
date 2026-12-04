import type { HaplotypeSummary } from "./bounds";

/* ══════════════════════════════════════════════════════════════════════════
   The list of haplotypes of a hosted database, kept in the browser between
   visits.

   The list is what opening a database reads every path's name for: in HPRC
   v2 the whole Paths table, 4.8 MB in a dozen requests, or 3.4 MB of its
   index of names where the file has one. Nothing else on the start page
   needs those bytes. Kept here, a later visit opens with the file's first
   block alone.

   A kept list is used only for the file it was made from. What says so is
   the file's first hundred bytes - SQLite's header, which holds the page
   count and a counter SQLite raises every time the file is changed - and
   its Tags table, both read at every open anyway. Anything that does not fit,
   and any failure of the store (a private window, no room), is "nothing
   kept": the list is then read from the file as before. It is never an error.
   ══════════════════════════════════════════════════════════════════════════ */

/** What is kept for one database, under its address. */
export interface KeptList {
  /** The file's first hundred bytes, as text. */
  stamp: string;
  /** Its Tags, as `tagsText` writes them. */
  tags: string;
  haplotypes: HaplotypeSummary[];
}

/** Somewhere a list can be kept under a database's address. */
export interface ListStore {
  get(url: string): Promise<KeptList | null | undefined>;
  put(url: string, kept: KeptList): Promise<void>;
}

/** A Tags table as one text, whatever order its rows came in. */
export const tagsText = (tags: Record<string, string>): string =>
  JSON.stringify(
    Object.entries(tags).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)),
  );

/** The list kept for this file at this address, or null. */
export async function keptHaplotypes(
  store: ListStore | null,
  url: string,
  stamp: string,
  tags: Record<string, string>,
): Promise<HaplotypeSummary[] | null> {
  if (!store) return null;
  try {
    const kept = await store.get(url);
    if (
      !kept ||
      kept.stamp !== stamp ||
      kept.tags !== tagsText(tags) ||
      !Array.isArray(kept.haplotypes) ||
      kept.haplotypes.length === 0
    ) {
      return null;
    }
    return kept.haplotypes;
  } catch {
    return null;
  }
}

/** Keeps a list for this file at this address, in place of any kept there. */
export async function keepHaplotypes(
  store: ListStore | null,
  url: string,
  stamp: string,
  tags: Record<string, string>,
  haplotypes: HaplotypeSummary[],
): Promise<void> {
  if (!store || haplotypes.length === 0) return;
  try {
    await store.put(url, { stamp, tags: tagsText(tags), haplotypes });
  } catch {
    /* Not kept: the next visit lists from the file. */
  }
}

const DATABASE = "eg3-pangenome";
const STORE = "haplotype-lists";

/**
 * The browser's store: IndexedDB, which a worker can use and which holds a
 * list of HPRC's size (1.7 MB as text) without the limit local storage has.
 * Null where there is none, as in node.
 */
export function browserListStore(): ListStore | null {
  if (typeof indexedDB === "undefined") return null;
  const opened = (): Promise<IDBDatabase> =>
    new Promise((resolve, reject) => {
      const request = indexedDB.open(DATABASE, 1);
      request.onupgradeneeded = () => {
        if (!request.result.objectStoreNames.contains(STORE)) {
          request.result.createObjectStore(STORE);
        }
      };
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
      request.onblocked = () => reject(new Error("the store is blocked"));
    });
  const run = async <T>(
    mode: IDBTransactionMode,
    work: (store: IDBObjectStore) => IDBRequest<T>,
  ): Promise<T> => {
    const database = await opened();
    try {
      return await new Promise<T>((resolve, reject) => {
        const transaction = database.transaction(STORE, mode);
        const request = work(transaction.objectStore(STORE));
        transaction.oncomplete = () => resolve(request.result);
        transaction.onerror = () => reject(transaction.error);
        transaction.onabort = () => reject(transaction.error);
      });
    } finally {
      database.close();
    }
  };
  return {
    get: (url) => run<KeptList | undefined>("readonly", (store) => store.get(url)),
    put: async (url, kept) => {
      await run("readwrite", (store) => store.put(kept, url));
    },
  };
}
