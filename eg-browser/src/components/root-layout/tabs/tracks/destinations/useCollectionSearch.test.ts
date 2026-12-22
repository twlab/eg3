import { beforeEach, expect, it, vi } from "vitest";
import type { Request, Result } from "@/lib/collections";
import { createCollectionSearch } from "./useCollectionSearch";

const { readers, Reader } = vi.hoisted(() => {
  class Reader {
    messages: Request[] = [];
    terminate = vi.fn();
    onmessage!: (event: { data: Result }) => void;
    constructor() { readers.push(this); }
    postMessage(data: Request) { this.messages.push(data); }
    send(data: Result) { this.onmessage({ data }); }
    ready() { this.send({ assays: [], outputs: [] }); }
  }
  const readers: Reader[] = [];
  return { readers, Reader };
});

vi.mock("@/lib/collections.worker?worker&inline", () => ({ default: Reader }));
beforeEach(() => { readers.length = 0; });

it("loads two indexes at a time and reuses them for the latest search and page", () => {
  const update = vi.fn();
  const search = createCollectionSearch("hg38", ["chip", "4dn", "signals"], update);
  search.search("");
  expect(readers).toHaveLength(0);
  search.search("K562");
  expect(readers).toHaveLength(2);
  const [chip, fourDn] = readers;
  expect(chip.messages[0]).toMatchObject({ category: "chip", assembly: "hg38" });
  expect(fourDn.messages[0]).toMatchObject({ category: "4dn", assembly: "GRCh38" });
  chip.ready();
  expect(readers).toHaveLength(3);
  search.search("heart");
  fourDn.ready();
  expect(fourDn.messages).toHaveLength(2);
  expect(fourDn.messages[1]).toMatchObject({ query: "heart" });
  search.setPage("chip", 1);
  expect(chip.messages.at(-1)).toMatchObject({ query: "heart", page: 1 });
  const page = { rows: [], count: 10, query: "heart", page: 1 };
  chip.send({ ...page, query: "K562" });
  chip.send({ ...page, page: 0 });
  expect(update).not.toHaveBeenCalled();
  chip.send(page);
  expect(update).toHaveBeenCalledWith("chip", { matches: page });
  search.search("heart ATAC");
  expect(chip.messages.at(-1)).toMatchObject({ query: "heart ATAC", page: 0 });
  expect(readers).toHaveLength(3);
  search.stop();
  readers.forEach(reader => expect(reader.terminate).toHaveBeenCalledOnce());
});

it("keeps failures independent, queues retries and cancels unfinished reads when cleared", () => {
  const update = vi.fn();
  const search = createCollectionSearch("hg38", ["chip", "signals", "4dn"], update);
  search.search("test");
  readers[0].send({ error: "offline" });
  expect(update).toHaveBeenCalledWith("chip", { error: "offline" });
  expect(readers[0].terminate).toHaveBeenCalledOnce();
  search.retry("chip");
  expect(readers).toHaveLength(3);
  readers[1].ready();
  expect(readers[3].messages[0]).toMatchObject({ category: "chip" });
  search.search("");
  expect(readers[1].terminate).not.toHaveBeenCalled();
  expect(readers[2].terminate).toHaveBeenCalledOnce();
  expect(readers[3].terminate).toHaveBeenCalledOnce();
  update.mockClear();
  search.search("new");
  expect(readers[1].messages.at(-1)).toMatchObject({ query: "new" });
  readers[2].send({ error: "old failure" });
  search.stop();
  readers[1].send({ rows: [], count: 0, page: 0, query: "new" });
  expect(update).not.toHaveBeenCalled();
});
