import { afterEach, expect, it, vi } from "vitest";
import {
  authorize, canLink, forgetGroup, forgetGroups, MAX_COPY_BYTES, PermissionNeeded, pickLink,
  readGroups, readRememberedUsage, resolveFiles, writeGroups, type StoredFile, type StoredGroup,
} from "./storage";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const source = new File(["ACGT"], "sample.fa", { lastModified: 100, type: "text/plain" });
const copy: StoredFile = { kind: "copy", file: source };
const group = (...files: StoredFile[]): StoredGroup => ({ key: "ref", label: "DNA", files });

function link(file = source, permission: PermissionState = "granted") {
  const queries = vi.fn().mockResolvedValue(permission);
  const requests = vi.fn().mockResolvedValue("granted");
  const getFile = vi.fn().mockResolvedValue(file);
  const handle = { kind: "file", name: file.name, queryPermission: queries,
    requestPermission: requests, getFile } as unknown as FileSystemFileHandle;
  const { name, size, lastModified } = file;
  return { queries, requests, getFile, entry: { kind: "link" as const, handle, name, size, lastModified } };
}

it("requires a secure picker, handles cancellation and keeps only a matching file handle", async () => {
  const { entry } = link();
  const picker = vi.fn().mockRejectedValueOnce(new DOMException("Cancelled", "AbortError"))
    .mockResolvedValueOnce([entry.handle]);
  vi.stubGlobal("window", { isSecureContext: false, showOpenFilePicker: picker });
  expect(canLink()).toBe(false);
  await expect(pickLink(source)).rejects.toThrow(/HTTPS/);
  expect(picker).not.toHaveBeenCalled();
  vi.stubGlobal("window", { isSecureContext: true });
  expect(canLink()).toBe(false);
  vi.stubGlobal("window", { isSecureContext: true, showOpenFilePicker: picker });
  expect(canLink()).toBe(true);
  await expect(pickLink(source)).resolves.toBeUndefined();
  const picked = pickLink(source);
  expect(picker).toHaveBeenCalledTimes(2);
  expect(picker).toHaveBeenLastCalledWith({ multiple: false });
  expect(await picked).toEqual(entry);
});

it.each([
  new File(["ACGT"], "other.fa", { lastModified: 100 }),
  new File(["AGT"], "sample.fa", { lastModified: 100 }),
  new File(["ACGT"], "sample.fa", { lastModified: 200 }),
])("checks file name, size and modification date on selection and refresh", async changed => {
  const { entry, getFile } = link();
  getFile.mockResolvedValue(changed);
  vi.stubGlobal("window", { isSecureContext: true, showOpenFilePicker: async () => [entry.handle] });
  await expect(pickLink(source)).rejects.toThrow(/differs/);
  await expect(resolveFiles(group(entry))).rejects.toThrow(/differs/);
});

it("never prompts on refresh or opens part of a group while another handle needs permission", async () => {
  const data = link(), index = link(new File(["index"], "sample.fa.fai"), "prompt");
  const files = group(data.entry, index.entry, copy);
  const error = await resolveFiles(files).catch(e => e);
  expect(error).toBeInstanceOf(PermissionNeeded);
  expect(error.handle).toBe(index.entry.handle);
  expect(data.queries).toHaveBeenCalledWith({ mode: "read" });
  expect(data.getFile).not.toHaveBeenCalled();
  expect(index.getFile).not.toHaveBeenCalled();
  expect(index.requests).not.toHaveBeenCalled();
  const activated = authorize(error.handle);
  expect(index.requests).toHaveBeenCalledWith({ mode: "read" });
  await activated;
  index.queries.mockResolvedValue("granted");
  const restored = await resolveFiles(files);
  expect(restored.map(f => f.name)).toEqual(["sample.fa", "sample.fa.fai", "sample.fa"]);
  expect(index.requests).toHaveBeenCalledTimes(1);
});

it("handles refusal, revocation and missing files without opening a new picker", async () => {
  const { entry, getFile, queries, requests } = link(source, "denied");
  await expect(resolveFiles(group(entry))).rejects.toThrow(/Cannot read/);
  expect(requests).not.toHaveBeenCalled();
  expect(getFile).not.toHaveBeenCalled();
  requests.mockResolvedValue("denied");
  await expect(authorize(entry.handle)).rejects.toThrow(/permissions/);
  requests.mockRejectedValue(new DOMException("Not active", "SecurityError"));
  await expect(authorize(entry.handle)).rejects.toThrow(/permissions/);
  queries.mockResolvedValue("granted");
  getFile.mockRejectedValue(new DOMException("Moved", "NotFoundError"));
  await expect(resolveFiles(group(entry))).rejects.toThrow(/choose the file again/);
});

it("checks total copy size for the session before reading any file", async () => {
  const large = new File([], "large");
  Object.defineProperty(large, "size", { value: MAX_COPY_BYTES });
  const first = vi.spyOn(source, "slice");
  await expect(writeGroups("a", [group(copy), group({ kind: "copy", file: large })])).rejects.toThrow(/256 MiB/);
  expect(first).not.toHaveBeenCalled();
});

// Exercise commit and abort events separately from individual requests.
function fakeStorage(failure?: "blocked" | "quota", data = new Map<string, StoredGroup[]>()) {
  const close = vi.fn();
  const store = {
    get(key: string) {
      const request = { result: data.get(key), onsuccess: () => {} };
      queueMicrotask(() => request.onsuccess());
      return request;
    },
    put: (groups: StoredGroup[], key: string) => data.set(key, groups),
    delete: (key: string) => data.delete(key),
  };
  const transaction = () => {
    const tx = {
      objectStore: () => store, oncomplete: () => {}, onabort: () => {},
      error: new DOMException("No space", "QuotaExceededError"),
    };
    // Complete after the individual request's success handler runs.
    queueMicrotask(() => queueMicrotask(() => failure === "quota" ? tx.onabort() : tx.oncomplete()));
    return tx;
  };
  vi.stubGlobal("indexedDB", {
    open() {
      const request = { result: { transaction, close }, onblocked: () => {}, onsuccess: () => {} };
      queueMicrotask(() => {
        if (failure === "blocked") request.onblocked();
        request.onsuccess();
      });
      return request;
    },
  });
  return close;
}

it("measures only requested sessions in one batch without reading files or querying links", async () => {
  const linked = link(source, "prompt");
  linked.entry.size = 3_000_000_000;
  const index = new File(["index"], "sample.fa.fai");
  const data = new Map([
    ["mixed", [group(linked.entry, { kind: "copy" as const, file: index }), group(copy)]],
    ["linked", [group(linked.entry)]],
    ["unrelated", [group(copy)]],
  ]);
  const close = fakeStorage(undefined, data);
  const get = vi.spyOn(data, "get");
  const slice = vi.spyOn(Blob.prototype, "slice");
  const read = vi.spyOn(Blob.prototype, "arrayBuffer");
  expect(await readRememberedUsage([])).toEqual(new Map());
  expect(await readRememberedUsage(["mixed", "linked", "mixed", "missing"])).toEqual(new Map([
    ["mixed", { bytes: source.size + index.size, copies: 2, links: 1 }],
    ["linked", { bytes: 0, copies: 0, links: 1 }],
    ["missing", { bytes: 0, copies: 0, links: 0 }],
  ]));
  expect(close).toHaveBeenCalledTimes(1);
  expect(get.mock.calls.flat()).toEqual(["mixed", "linked", "missing"]);
  for (const operation of [slice, read, linked.queries, linked.requests, linked.getFile]) {
    expect(operation).not.toHaveBeenCalled();
  }
});

it("waits for pending changes and rejects incomplete or unavailable usage", async () => {
  const data = new Map<string, StoredGroup[]>();
  fakeStorage(undefined, data);
  const saving = writeGroups("a", [group(copy)]);
  expect((await readRememberedUsage(["a"])).get("a")?.bytes).toBe(source.size);
  await saving;
  const forgetting = forgetGroups(["a"]);
  expect((await readRememberedUsage(["a"])).get("a")?.bytes).toBe(0);
  await forgetting;
  data.set("bad", [group({ kind: "copy" } as StoredFile)]);
  await expect(readRememberedUsage(["a", "bad"])).rejects.toThrow(/measure/);
  fakeStorage("blocked");
  await expect(readRememberedUsage(["a"])).rejects.toThrow(/other tabs/);
  fakeStorage("quota");
  await expect(readRememberedUsage(["a"])).rejects.toThrow(/space/);
});

it("materializes copied bytes in bounded chunks, leaves large links unread and forgets only matching keys", async () => {
  fakeStorage();
  const large = link();
  large.entry.size = 3_000_000_000;
  const file = new File([new Uint8Array(4 * 1024 * 1024), "end"], "sample.fa", { lastModified: 200 });
  const slice = vi.spyOn(file, "slice");
  expect(await readGroups("a")).toEqual([]);
  await writeGroups("a", [group({ kind: "copy", file }, large.entry)]);
  const [{ files }] = await readGroups("a");
  expect(slice).toHaveBeenCalledTimes(2);
  expect(large.getFile).not.toHaveBeenCalled();
  expect(files[1]).toEqual(large.entry);
  const [snapshot] = await resolveFiles(group(files[0]));
  expect(snapshot).not.toBe(file);
  expect(snapshot.lastModified).toBe(200);
  const existing = vi.spyOn(snapshot, "slice");
  await writeGroups("a", [group(files[0])]);
  expect(existing).not.toHaveBeenCalled();
  expect(await snapshot.slice(-3).text()).toBe("end");
  await Promise.all([writeGroups("b", [group(copy)]), writeGroups("b", [])]);
  expect(await readGroups("b")).toEqual([]);
  expect(await readGroups("a")).toHaveLength(1);
  await forgetGroups(["a", "b"]);
  expect(await readGroups("a")).toEqual([]);
});

it("forgets only the replaced row against the latest selection in one transaction", async () => {
  const close = fakeStorage();
  const row = { ...group(copy), key: "row" };
  const newer = { ...group(copy), key: "new" };
  await writeGroups("session", [group(copy), row]);
  await writeGroups("other", [row]);
  // Another tab removed the reference and added a different track.
  await writeGroups("session", [row, newer]);
  close.mockClear();
  await forgetGroup("session", row.key);
  expect(close).toHaveBeenCalledTimes(1);
  expect((await readGroups("session")).map(item => item.key)).toEqual(["new"]);
  expect(await readGroups("other")).toHaveLength(1);
  await forgetGroup("session", "new");
  await forgetGroup("session", row.key);
  expect(await readGroups("session")).toEqual([]);
});

it("reports quota failures and closes late connections after a blocked open", async () => {
  const close = fakeStorage("blocked");
  await expect(readGroups("a")).rejects.toThrow(/other tabs/);
  expect(close).toHaveBeenCalledTimes(1);
  fakeStorage("quota");
  await expect(writeGroups("a", [group(copy)])).rejects.toThrow(/space/);
  fakeStorage();
  await writeGroups("a", [group(copy)]);
  expect(await readGroups("a")).toHaveLength(1);
});

it("hides database errors and keeps the old session if a replacement file becomes unreadable", async () => {
  vi.stubGlobal("indexedDB", { open() { throw new DOMException("Private detail", "SecurityError"); } });
  await expect(readGroups("a")).rejects.toThrow(/storage settings/);
  fakeStorage();
  const saving = writeGroups("a", [group(copy)]);
  expect(await readGroups("a")).toHaveLength(1);
  await saving;
  const missing = new File(["moved"], "missing.fa");
  vi.spyOn(missing, "slice").mockImplementation(() => { throw new DOMException("Gone", "NotFoundError"); });
  await expect(writeGroups("a", [group({ kind: "copy", file: missing })])).rejects.toThrow(/Could not copy/);
  const [restored] = await readGroups("a");
  expect((await resolveFiles(restored))[0].name).toBe("sample.fa");
});
