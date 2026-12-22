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

const edits = { name: "  Lab assembly  ", defaultRegion: " seq:7-7 " };

it("edits display and requested annotations only, without changing the original track identity", async () => {
  const original = {
    ...genome, name: "Stable", publicFasta: reference, group: "Group",
    defaultTracks: [{ type: "ruler", name: "Ruler" }],
    annotationTracks: { Genes: [] },
  };
  const { manager, store, read, tx, transaction } = await setup(original);
  const annotationTracks = { Genes: [{ type: "refbed", name: "Genes", genome: "Stable" }] };
  // Only the permitted fields in changes may be written.
  const changes = { ...edits, id: "different", chromosomes: [], publicFasta: undefined, annotationTracks };
  const pending = manager.updateGenome({ ...original, customGenome: true }, changes);
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledWith(genome.id));
  read.onsuccess();
  const expected = { ...original, defaultRegion: "seq:7-7", displayName: "Lab assembly", annotationTracks };
  expect(transaction).toHaveBeenCalledExactlyOnceWith("genomes", "readwrite");
  expect(store.put).toHaveBeenCalledWith(expected);
  expect(manager.isGenomeCached(genome.id)).toBe(false);
  tx.oncomplete();
  await expect(pending).resolves.toEqual([expected]);
  expect(manager.getGenomeFromCache(genome.id)).toEqual(expected);
});

it("allows resetting the label on older imports with a fallback name and grouped coordinates", async () => {
  const older = { id: "demo", displayName: "Old", chromosomes: [{ name: "HG#1-2", length: 1200 }] };
  const { manager, store, read, tx } = await setup(older as IGenome);
  const pending = manager.updateGenome({ ...older, name: older.id, customGenome: true }, {
    name: "demo", defaultRegion: "HG#1-2:1,001-1,200", defaultTracks: [],
  });
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledOnce());
  read.onsuccess();
  tx.oncomplete();
  await expect(pending).resolves.toEqual([{
    id: "demo", chromosomes: older.chromosomes, defaultRegion: "HG#1-2:1001-1200", defaultTracks: [],
  }]);
});

it.each([
  undefined, { ...genome, displayName: "Changed" }, { ...genome, publicFasta: reference },
  { ...genome, annotationTracks: { Genes: [] } }, { ...genome, chromosomes: [{ name: "seq", length: 201 }] },
])("rejects edits after a concurrent change or deletion", async stored => {
  const { manager, store, read, tx } = await setup(stored);
  const pending = manager.updateGenome(genome, edits);
  await vi.waitFor(() => expect(store.get).toHaveBeenCalledOnce());
  read.onsuccess();
  await expect(pending).rejects.toThrow(/changed or was removed/);
  expect(tx.abort).toHaveBeenCalledOnce();
  expect(store.put).not.toHaveBeenCalled();
  expect(manager.isGenomeCached(genome.id)).toBe(false);
});

it("refuses blank or invalid labels and out-of-range coordinates before accessing storage", async () => {
  const { manager, transaction } = await setup(genome);
  for (const name of [" ", "a".repeat(121), "a\nb", "a\0"]) {
    await expect(manager.updateGenome(genome, { ...edits, name })).rejects.toThrow(/display name/);
  }
  for (const defaultRegion of ["", "seq:0-10", "seq:2-1", "seq:1-201", "other:1-10", "seq:1-1,2"]) {
    await expect(manager.updateGenome(genome, { ...edits, defaultRegion })).rejects.toThrow(/opening region/);
  }
  expect(transaction).not.toHaveBeenCalled();
});
