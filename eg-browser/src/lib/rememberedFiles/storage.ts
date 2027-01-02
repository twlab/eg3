// Private to this browser and origin. Keep files and handles out of Redux,
// which also feeds shared views, session exports and online sessions.
export type StoredFile =
  | { kind: "copy"; file: File }
  | { kind: "link"; handle: FileSystemFileHandle; name: string; size: number; lastModified: number };
export type StoredGroup = { key: string; label: string; files: StoredFile[] };
export const MAX_COPY_BYTES = 256 * 1024 * 1024;

const storeName = "sessions";
const blockedMessage = "Close other tabs for this site and try again.";

function openDatabase(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open("_eg-remembered-files", 1);
    let blocked = false;
    request.onblocked = () => {
      blocked = true;
      reject(new DOMException(blockedMessage, "BlockedError"));
    };
    request.onupgradeneeded = () => request.result.createObjectStore(storeName);
    request.onsuccess = () => {
      // A blocked request can complete after the caller has given up.
      if (blocked) request.result.close();
      else resolve(request.result);
    };
    request.onerror = () => reject(request.error);
  });
}

async function transaction<T = void>(
  mode: "readonly" | "readwrite",
  run: (store: IDBObjectStore) => IDBRequest<T> | void,
): Promise<T | undefined> {
  let db: IDBDatabase | undefined;
  try {
    db = await openDatabase();
    const tx = db.transaction(storeName, mode);
    return await new Promise<T | undefined>((resolve, reject) => {
      // A successful request can still be followed by a quota failure.
      tx.onabort = () => reject(tx.error);
      try {
        const request = run(tx.objectStore(storeName));
        tx.oncomplete = () => resolve(request?.result);
      } catch (error) {
        tx.abort();
        reject(error);
      }
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === "BlockedError") throw new Error(blockedMessage);
    if (error instanceof DOMException && error.name === "QuotaExceededError") {
      throw new Error("There is not enough browser storage. Choose fewer files or free up space on this device.");
    }
    throw new Error("Cannot access remembered files. Check this site's storage settings.");
  } finally {
    db?.close();
  }
}

// IndexedDB has already materialized these copies. Changing one group's
// selection should not reread the other groups' bytes or original paths.
const snapshots = new WeakSet<File>();

// Generated files and ZIP members have no original path in the picker.
// Only the initial import can tell them apart from files chosen on disk.
const generated = new WeakSet<File>();
export function copyOnly(file: File) {
  generated.add(file);
  return file;
}

export function hasOriginal(file: File) {
  return !generated.has(file) && !snapshots.has(file);
}

export async function readGroups(key: string): Promise<StoredGroup[]> {
  await pending;
  const groups = await transaction<StoredGroup[]>("readonly", store => store.get(key)) ?? [];
  for (const group of groups) {
    for (const entry of group.files) if (entry.kind === "copy") snapshots.add(entry.file);
  }
  return groups;
}

type RememberedUsage = { bytes: number; copies: number; links: number };

// A group may mix a linked FASTA with copied indexes. Count only payloads
// stored by the browser. No file reads or permission checks are needed.
function groupUsage(groups: StoredGroup[] = []): RememberedUsage | undefined {
  if (!Array.isArray(groups)) return;
  const usage = { bytes: 0, copies: 0, links: 0 };
  for (const group of groups) {
    if (!Array.isArray(group?.files)) return;
    for (const entry of group.files) {
      if (entry?.kind === "copy" && entry.file instanceof Blob) {
        usage.bytes += entry.file.size;
        usage.copies++;
      } else if (entry?.kind === "link" && entry.handle) {
        usage.links++;
      } else return;
    }
  }
  return usage;
}

export async function readRememberedUsage(keys: string[]): Promise<Map<string, RememberedUsage>> {
  const usage = new Map<string, RememberedUsage>();
  if (!keys.length) return usage;
  const unique = new Set(keys);
  await pending;
  await transaction("readonly", store => {
    for (const key of unique) {
      const request = store.get(key);
      request.onsuccess = () => {
        const counts = groupUsage(request.result);
        if (counts) usage.set(key, counts);
      };
    }
  });
  // A missing key accounts for zero bytes. Corrupt data is unknown.
  if (usage.size !== unique.size) throw new Error("Could not measure remembered files.");
  return usage;
}

// A File from the system picker may still refer to the original path after an
// IndexedDB round trip. Build independent blobs in bounded chunks instead.
async function copyFile(file: File): Promise<File> {
  if (snapshots.has(file)) return file;
  const parts: Blob[] = [];
  const chunk = 4 * 1024 * 1024;
  try {
    for (let start = 0; start < file.size; start += chunk) {
      const end = Math.min(file.size, start + chunk);
      const data = await file.slice(start, end).arrayBuffer();
      if (data.byteLength !== end - start) throw new Error();
      parts.push(new Blob([data]));
    }
    return new File(parts, file.name, { type: file.type, lastModified: file.lastModified });
  } catch {
    throw new Error("Could not copy " + file.name + ". Check that the file is still available and unchanged.");
  }
}

async function save(key: string, groups: StoredGroup[]) {
  let total = 0;
  for (const group of groups) {
    for (const entry of group.files) {
      if (entry.kind === "copy") total += entry.file.size;
      if (total > MAX_COPY_BYTES) throw new Error("A session can remember up to 256 MiB of copies. Choose fewer files.");
    }
  }
  const stored: StoredGroup[] = [];
  for (const group of groups) {
    const files: StoredFile[] = [];
    for (const entry of group.files) {
      if (entry.kind === "copy") {
        files.push({ kind: "copy", file: await copyFile(entry.file) });
      } else {
        const { handle, name, size, lastModified } = entry;
        files.push({ kind: "link", handle, name, size, lastModified });
      }
    }
    stored.push({ key: group.key, label: group.label, files });
  }
  await transaction("readwrite", store => store.put(stored, key));
}

// Keep a later Forget from racing an earlier copy that is still reading files.
let pending = Promise.resolve();
function update(run: () => Promise<void>) {
  const next = pending.then(run);
  pending = next.catch(() => {});
  return next;
}

export function writeGroups(key: string, groups: StoredGroup[]): Promise<void> {
  return groups.length ? update(() => save(key, groups)) : forgetGroups([key]);
}

// A manual replacement must not restore files another tab has forgotten.
// Read the current selection and remove just this row in one transaction.
export function forgetGroup(key: string, groupKey: string): Promise<void> {
  return update(async () => {
    await transaction("readwrite", store => {
      const request = store.get(key);
      request.onsuccess = () => {
        const groups: StoredGroup[] = request.result ?? [];
        const remaining = groups.filter(group => group.key !== groupKey);
        if (remaining.length === groups.length) return;
        if (remaining.length) store.put(remaining, key);
        else store.delete(key);
      };
    });
  });
}

export function forgetGroups(keys: string[]): Promise<void> {
  if (!keys.length) return Promise.resolve();
  return update(async () => {
    await transaction("readwrite", store => {
      for (const key of keys) store.delete(key);
    });
  });
}

// The DOM typings include handles but omit the optional local file picker
// and its permissions. Only request read access to individual files.
type PickerWindow = Window & {
  showOpenFilePicker?: (options: { multiple: false }) => Promise<FileSystemFileHandle[]>;
};
type ReadHandle = FileSystemFileHandle & {
  queryPermission(options: { mode: "read" }): Promise<PermissionState>;
  requestPermission(options: { mode: "read" }): Promise<PermissionState>;
};

export function canLink(): boolean {
  return typeof window !== "undefined" && window.isSecureContext === true &&
    typeof (window as PickerWindow).showOpenFilePicker === "function";
}

export class PermissionNeeded extends Error {
  constructor(readonly handle: FileSystemFileHandle) {
    super("Allow this site to read " + handle.name + " again.");
  }
}

function denied(handle: FileSystemFileHandle) {
  return new Error("Cannot read " + handle.name + ". Check file permissions or choose the file again.");
}

export async function authorize(handle: FileSystemFileHandle): Promise<void> {
  // Call directly from the user's click while transient activation is present.
  let result: PermissionState;
  try {
    result = await (handle as ReadHandle).requestPermission({ mode: "read" });
  } catch {
    throw denied(handle);
  }
  if (result !== "granted") throw denied(handle);
}

async function currentFile(link: Extract<StoredFile, { kind: "link" }>): Promise<File> {
  const file = await link.handle.getFile().catch(() => { throw denied(link.handle); });
  if (file.name !== link.name || file.size !== link.size || file.lastModified !== link.lastModified) {
    throw new Error("The name, size or modification date differs for " + link.name + ". Reopen the matching files together.");
  }
  return file;
}

export async function pickLink(file: File): Promise<StoredFile | undefined> {
  if (!canLink()) throw new Error("File links need HTTPS and a supported browser.");
  let handle: FileSystemFileHandle | undefined;
  try {
    [handle] = await (window as PickerWindow).showOpenFilePicker!({ multiple: false });
  } catch (error) {
    if (error instanceof DOMException && error.name === "AbortError") return;
    throw new Error("Could not open the file picker. Try again from the browser window.");
  }
  if (!handle) return;
  const link = { kind: "link" as const, handle, name: file.name, size: file.size, lastModified: file.lastModified };
  await currentFile(link);
  return link;
}

export async function resolveFiles(group: StoredGroup): Promise<File[]> {
  // Check the whole group first. No permission dialogs at startup, and no
  // partial attachment of the data if one of the indexes is unavailable.
  for (const entry of group.files) {
    if (entry.kind !== "link") continue;
    const handle = entry.handle as ReadHandle;
    if (handle.kind !== "file" || !handle.queryPermission) throw denied(handle);
    const state = await handle.queryPermission({ mode: "read" }).catch(() => "denied");
    if (state === "prompt") throw new PermissionNeeded(handle);
    if (state !== "granted") throw denied(handle);
  }
  return Promise.all(group.files.map(entry => entry.kind === "copy" ? entry.file : currentFile(entry)));
}
