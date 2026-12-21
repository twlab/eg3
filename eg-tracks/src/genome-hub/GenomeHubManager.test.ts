import { afterEach, expect, it, vi } from "vitest";
import type { IGenome } from "../types/genome-hub";

const genome: IGenome = { id: "demo", name: "demo", chromosomes: [{ name: "seq", length: 200 }] };
const reference = { url: "https://data.example.org/ref.fa" };

afterEach(() => vi.unstubAllGlobals());

async function setup(stored?: IGenome) {
  vi.resetModules();
  const { default: GenomeHubManager } = await import("./GenomeHubManager");
  let data = structuredClone(stored);
  const read = { result: data, onsuccess: vi.fn() };
  const store = {
    get: vi.fn(() => read),
    put: vi.fn((value: IGenome) => { data = structuredClone(value); }),
    getAll: vi.fn(() => ({ result: [data] })),
  };
  const tx = {
    objectStore: () => store, oncomplete: vi.fn(), onabort: vi.fn(), abort: vi.fn(),
    error: null as DOMException | null,
  };
  const transaction = vi.fn(() => tx);
  const open = vi.fn(() => {
    const req = { result: { transaction }, onsuccess: vi.fn() };
    queueMicrotask(() => req.onsuccess());
    return req;
  });
  vi.stubGlobal("indexedDB", { open });
  return { manager: GenomeHubManager.getInstance(), store, tx, read, transaction };
}

it("updates only the public reference and publishes the saved assembly on commit", async () => {
  const stored = { ...genome, name: "new name", defaultTracks: [{ type: "ruler" }] };
  const { manager, store, read, tx, transaction } = await setup(stored);
  const pending = manager.updatePublicFasta(genome, reference);
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledWith(genome.id));
  read.onsuccess();
  const expected = { ...stored, publicFasta: reference };
  expect(transaction).toHaveBeenCalledExactlyOnceWith("genomes", "readwrite");
  expect(store.put).toHaveBeenCalledWith(expected);
  expect(manager.getGenomeFromCache(genome.id)).toBeUndefined();
  tx.oncomplete();
  await expect(pending).resolves.toEqual([expected]);
  expect(manager.getGenomeFromCache(genome.id)).toEqual(expected);
});

it("removes the field and leaves the previous cached assembly intact on a late abort", async () => {
  const previous = { ...genome, publicFasta: reference };
  const { manager, store, read, tx } = await setup(previous);
  const lookup = manager.getGenomeById(genome.id);
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledOnce());
  read.onsuccess();
  await lookup;
  read.result = structuredClone(previous);
  const pending = manager.updatePublicFasta(previous);
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledTimes(2));
  read.onsuccess();
  expect(store.put).toHaveBeenCalledWith(genome);
  tx.error = new DOMException("No space", "QuotaExceededError");
  tx.onabort();
  await expect(pending).rejects.toMatchObject({ name: "QuotaExceededError" });
  expect(manager.getGenomeFromCache(genome.id)).toEqual(previous);
});

it.each([
  undefined, { ...genome, chromosomes: [{ name: "seq", length: 500 }] }, { ...genome, publicFasta: reference },
])("refuses to overwrite a missing assembly or a changed map or reference", async stored => {
  const { manager, store, read, tx } = await setup(stored);
  const pending = manager.updatePublicFasta(genome, reference);
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledOnce());
  read.onsuccess();
  await expect(pending).rejects.toThrow(/changed/);
  expect(tx.abort).toHaveBeenCalledOnce();
  expect(store.put).not.toHaveBeenCalled();
});

it("refuses signed URLs before accessing storage", async () => {
  const { manager, transaction } = await setup(genome);
  await expect(manager.updatePublicFasta(genome, { url: reference.url + "?token=secret" })).rejects.toThrow(/public HTTPS/);
  expect(transaction).not.toHaveBeenCalled();
});
