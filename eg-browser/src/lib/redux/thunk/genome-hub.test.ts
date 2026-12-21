import { configureStore } from "@reduxjs/toolkit";
import { afterEach, expect, it, vi } from "vitest";
import genomeHub from "../slices/genomeHubSlice";

const genome = {
  id: "demo",
  name: "Demo",
  chromosomes: [{ name: "chr1", length: 400 }],
  defaultRegion: "chr1:1-400",
};

afterEach(() => vi.unstubAllGlobals());

async function setup() {
  // Keep real thunk, manager and repository code. Control the commit event
  // separately from successful requests to simulate late storage failures.
  vi.resetModules();
  const { default: GenomeHubManager } = await import("wuepgg3-track/src/genome-hub/GenomeHubManager");
  vi.doMock("wuepgg3-track", () => ({ GenomeHubManager }));
  const { createLocalGenome } = await import("./genome-hub");
  const manager = GenomeHubManager.getInstance();
  const store = configureStore({ reducer: { genomeHub } });
  const request = { result: genome.id, onsuccess: vi.fn() };
  const records = {
    add: vi.fn(() => request),
    put: vi.fn(() => request),
    getAll: vi.fn(() => ({ result: [genome, { id: "legacy", chromosomes: [] }] })),
  };
  const tx = {
    objectStore: () => records,
    oncomplete: vi.fn(),
    onabort: vi.fn(),
    error: null as DOMException | null,
  };
  const open = vi.fn(() => {
    const req = { result: { transaction: () => tx }, onsuccess: vi.fn() };
    queueMicrotask(() => req.onsuccess());
    return req;
  });
  vi.stubGlobal("indexedDB", { open });
  return {
    manager, tx, records, request, open,
    save: () => store.dispatch(createLocalGenome(genome)).unwrap(),
    state: () => store.getState().genomeHub,
  };
}

it("adds once and exposes the committed list and cache when the thunk resolves", async () => {
  const { manager, save, tx, records, state, request } = await setup();
  const pending = save();
  await vi.waitFor(() => expect(records.add).toHaveBeenCalledWith(genome));
  expect(records.put).not.toHaveBeenCalled();
  request.onsuccess();
  await Promise.resolve();
  expect(manager.isGenomeCached(genome.id)).toBe(false);
  expect(state().customGenomes.ids).toEqual([]);
  tx.oncomplete();
  await pending;
  expect(manager.getGenomeFromCache(genome.id)).toEqual(genome);
  expect(state().customGenomeLoadStatus).toBe("success");
  expect(state().customGenomes.entities.demo).toMatchObject({ ...genome, customGenome: true });
  expect(state().customGenomes.entities.legacy.name).toBe("legacy");
});

it.each([
  ["ConstraintError", /ID "demo" already exists/],
  ["QuotaExceededError", /not enough browser storage/],
])("reports %s without publishing a failed save", async (name, message) => {
  const { manager, save, tx, records, state } = await setup();
  const pending = save();
  await vi.waitFor(() => expect(records.add).toHaveBeenCalledOnce());
  tx.error = new DOMException("Write failed", name);
  tx.onabort();
  await expect(pending).rejects.toMatchObject({ message: expect.stringMatching(message) });
  expect(manager.isGenomeCached(genome.id)).toBe(false);
  expect(state().customGenomes.ids).toEqual([]);
});

it("allows a retry after storage access was denied", async () => {
  const { open, save, tx, records } = await setup();
  open.mockImplementationOnce(() => { throw new DOMException("Denied", "SecurityError"); });
  await expect(save()).rejects.toMatchObject({ message: expect.stringMatching(/Allow browser storage/) });
  const retry = save();
  await vi.waitFor(() => expect(records.add).toHaveBeenCalledOnce());
  tx.oncomplete();
  await retry;
});

it("keeps the JSON overwrite path and its old cache entry if the transaction aborts", async () => {
  const { manager, tx, records, request } = await setup();
  const first = manager.putGenome(genome);
  await vi.waitFor(() => expect(records.put).toHaveBeenCalledOnce());
  tx.oncomplete();
  await first;
  const overwrite = manager.putGenome({ ...genome, name: "Replacement" });
  await vi.waitFor(() => expect(records.put).toHaveBeenCalledTimes(2));
  request.onsuccess();
  tx.error = new DOMException("Write failed", "QuotaExceededError");
  tx.onabort();
  await expect(overwrite).rejects.toMatchObject({ name: "QuotaExceededError" });
  expect(manager.getGenomeFromCache(genome.id)).toEqual(genome);
});
