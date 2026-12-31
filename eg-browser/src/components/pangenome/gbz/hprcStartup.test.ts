import { afterEach, expect, it, vi } from "vitest";
import { hprcSource } from "../hprc";
import { BLOCK_SIZE } from "./fileVfs";
import { hprcStartup } from "./hprcPicker";
import { remoteIndex, remoteReader } from "./remote";

const indexETag = '"c7d88717c83a48d41f55948fc5e79469"';
const graph = {
  size: 10_050_412_544, etag: '"eaf5aa05b1f22aafcff32b94a18b34a9-1199"', format: 2,
  sourceHash: "a5d9a9ec9f4e56f553741de8b5baf9538ef2d7e4a17493f596b145df97c8e8dd",
};
const { url, indexUrl } = hprcSource;
const index = { size: 1_918_005_248, etag: indexETag, read: vi.fn(), preload: vi.fn() };

afterEach(() => vi.unstubAllGlobals());

it("reserves the startup blocks for this exact pair and layout", () => {
  expect(hprcStartup(url, indexUrl, index, graph)).toBeDefined();
  expect(hprcStartup(url + ".copy", indexUrl, index, graph)).toBeUndefined();
  expect(hprcStartup(url, indexUrl + ".copy", index, graph)).toBeUndefined();
  for (const change of [{ etag: null }, { etag: '"other"' }, { size: index.size - 1 }]) {
    expect(hprcStartup(url, indexUrl, { ...index, ...change }, graph)).toBeUndefined();
  }
  for (const change of [{ format: 1 }, { sourceHash: "0".repeat(64) }, { etag: null }, { etag: '"other"' }, { size: 1 }]) {
    expect(hprcStartup(url, indexUrl, index, { ...graph, ...change })).toBeUndefined();
  }
});

// The graph host honors If-Match but hides ETag. The index must expose it.
function response(range: string, isGraph: boolean, etag: string | null = indexETag) {
  const [start, end] = range.slice(6).split("-").map(Number);
  const bytes = new Uint8Array(end + 1 - start);
  for (let i = 0; i < bytes.length; i += BLOCK_SIZE) {
    bytes.fill((start + i) / BLOCK_SIZE, i, i + BLOCK_SIZE);
  }
  return new Response(bytes, {
    status: 206, headers: {
      "Content-Range": "bytes " + start + "-" + end + "/" + (isGraph ? graph.size : index.size),
      ...(!isGraph && etag ? { ETag: etag } : {}),
    },
  });
}

it("dispatches the fixed reads together, then serves them in SQLite order without refetching", async () => {
  const pending: (() => void)[] = [];
  const get = vi.fn(async (address: string, init: RequestInit) => {
    const isGraph = address === url;
    const headers = new Headers(init.headers);
    expect(headers.get("If-Match")).toBe(isGraph ? graph.etag : null);
    expect(init).toMatchObject({ credentials: "omit", cache: "no-store", redirect: "error" });
    const reply = response(headers.get("Range")!, isGraph);
    if (isGraph || headers.get("Range") !== "bytes=0-65535") {
      await new Promise<void>(resolve => pending.push(resolve));
    }
    return reply;
  });
  vi.stubGlobal("fetch", get);
  const source = await remoteIndex(indexUrl);
  expect(get).toHaveBeenCalledTimes(1);
  const plan = hprcStartup(url, indexUrl, source, graph)!;
  const results = Promise.all([remoteReader(url, graph, plan.graph), source.preload!(plan.index)]);
  expect(pending).toHaveLength(9);
  for (const finish of pending.reverse()) finish();
  const [data] = await results;
  for (const n of [0, 149830, 149864]) {
    expect(data.read(n * BLOCK_SIZE, BLOCK_SIZE)[0]).toBe(n % 256);
  }
  for (const n of [9, 1, 73, 74, 75, 9316, 150, 122]) {
    const bytes = source.read(n * BLOCK_SIZE, BLOCK_SIZE);
    expect(bytes.length).toBe(BLOCK_SIZE);
    expect(bytes[BLOCK_SIZE - 1]).toBe(n % 256);
  }
  expect(get).toHaveBeenCalledTimes(10);
});

it.each([null, '"stale"'])("rejects a prefetched index response with ETag %s", async etag => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(response("bytes=0-65535", false))
    .mockResolvedValueOnce(response("bytes=65536-131071", false, etag)));
  const source = await remoteIndex(indexUrl);
  await expect(source.preload!([1])).rejects.toThrow(/changed/);
});

it("rejects a graph change during prefetch even when block zero succeeded", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(response("bytes=0-65535", true))
    .mockResolvedValueOnce(new Response(null, { status: 412 })));
  await expect(remoteReader(url, graph, [1])).rejects.toThrow(/do not match/);
});

it("rejects an oversized body even with valid headers on a prefetched graph range", async () => {
  vi.stubGlobal("fetch", vi.fn()
    .mockResolvedValueOnce(response("bytes=0-65535", true))
    .mockResolvedValueOnce(new Response(new Uint8Array(BLOCK_SIZE + 1), {
      status: 206, headers: { "Content-Range": "bytes 65536-131071/" + graph.size },
    })));
  await expect(remoteReader(url, graph, [1])).rejects.toThrow(/exceeds/);
});
