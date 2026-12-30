import { afterEach, expect, it, vi } from "vitest";
import { publicGraphUrl, remoteIndex, remoteReader } from "./remote";
import { BLOCK_SIZE } from "./fileVfs";

const file = "https://graphs.example.org/region.gbz.db";
const headers = { "Content-Range": "bytes 0-65535/171000", ETag: '"v1"' };

afterEach(() => vi.unstubAllGlobals());

it("batches adjacent reads of large path indexes and checks the index version on every batch", async () => {
  const size = 10 * 1024 ** 2;
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(BLOCK_SIZE), {
    status: 206, headers: { ...headers, "Content-Range": "bytes 0-65535/" + size },
  }));
  const requests: string[] = [];
  vi.stubGlobal("XMLHttpRequest", class {
    status = 206;
    responseURL = file;
    get response() {
      const [start, end] = requests.at(-1)!.slice(6).split("-").map(Number);
      return new Uint8Array(end - start + 1).fill(9).buffer;
    }
    open() {}
    setRequestHeader(_key: string, value: string) { requests.push(value); }
    send() {}
    getResponseHeader(key: string) {
      if (key === "ETag") return requests.length > 2 ? '"new-index"' : headers.ETag;
      if (key === "Content-Range") return "bytes " + requests[requests.length - 1].slice(6) + "/" + size;
      return null;
    }
  });
  const reader = await remoteIndex(file);
  for (let n = 0; n <= 10; n++) {
    const bytes = reader.read(n * BLOCK_SIZE, BLOCK_SIZE);
    expect(bytes.length).toBe(BLOCK_SIZE);
    expect(bytes[0]).toBe(n ? 9 : 0);
  }
  expect(requests).toEqual(["bytes=65536-196607", "bytes=196608-720895"]);
  expect(() => reader.read(11 * BLOCK_SIZE, BLOCK_SIZE)).toThrow(/changed/);
});

it("refuses stale conditional reads even after a successful probe with a hidden ETag", async () => {
  const etag = '"trusted"';
  const get = vi.fn(async () => new Response(new Uint8Array(BLOCK_SIZE), {
    status: 206, headers: { "Content-Range": headers["Content-Range"] },
  }));
  vi.stubGlobal("fetch", get);
  const requested = vi.fn();
  vi.stubGlobal("XMLHttpRequest", class {
    status = 412;
    responseURL = file;
    open() {}
    setRequestHeader = requested;
    send() {}
    getResponseHeader() { return null; }
  });
  const reader = await remoteReader(file, { etag, size: 171000 });
  expect(get).toHaveBeenCalledWith(file, expect.objectContaining({
    headers: { Range: "bytes=0-65535", "If-Match": etag },
  }));
  expect(() => reader.read(BLOCK_SIZE, BLOCK_SIZE)).toThrow(/do not match/);
  expect(requested).toHaveBeenCalledWith("If-Match", etag);
  await expect(remoteReader(file, { etag, size: 170999 })).rejects.toThrow(/do not match/);
});

it("opens only public HTTPS addresses and keeps credentials out of errors", () => {
  expect(publicGraphUrl(" " + file + " ")).toBe(file);
  for (const invalid of [file + "?token=private", file + "#private", "https://user:private@example.org/file",
    "http://example.org/file", "https://127.0.0.1/private", "file:///private"]) {
    expect(() => publicGraphUrl(invalid)).toThrow(/^Enter a public HTTPS [^:]*fragment\.$/);
  }
});

it("keeps the probe for the signature and SQLite's first read", async () => {
  const data = new Uint8Array(BLOCK_SIZE).fill(19);
  const get = vi.fn(async () => new Response(data, { status: 206, headers }));
  vi.stubGlobal("fetch", get);
  const reader = await remoteReader(file);
  expect(reader.size).toBe(171000);
  expect(reader.read(0, 16)).toEqual(data.slice(0, 16));
  expect(reader.read(0, BLOCK_SIZE).length).toBe(BLOCK_SIZE);
  expect(get).toHaveBeenCalledTimes(1);
  expect(get).toHaveBeenCalledWith(file, expect.objectContaining({
    headers: { Range: "bytes=0-65535" }, credentials: "omit", cache: "no-store", redirect: "error",
  }));
});

it("cancels an ignored range before reading the full body", async () => {
  const cancel = vi.fn();
  vi.stubGlobal("fetch", async () => new Response(new ReadableStream({ cancel })));
  await expect(remoteReader(file)).rejects.toThrow("ignored");
  expect(cancel).toHaveBeenCalled();
});

it.each([
  [{}, /Content-Range/],
  [{ ...headers, ETag: 'W/"weak"' }, /strong ETag/],
  [{ ...headers, "Content-Range": "bytes 1-65536/171000" }, /wrong byte range/],
  [{ ...headers, "Content-Encoding": "gzip" }, /compression/],
  [{ ...headers, "Content-Length": "6" }, /length/],
  [headers, /incomplete/],
] as const)("rejects missing or inconsistent range metadata %o", async (metadata, error) => {
  vi.stubGlobal("fetch", async () => new Response("short", { status: 206, headers: metadata }));
  await expect(remoteReader(file)).rejects.toThrow(error);
});

it("handles a final short block and offsets above 4 GiB without rounding", async () => {
  const start = 2 ** 32, size = start + 123;
  const requested = vi.fn();
  vi.stubGlobal("fetch", async () => new Response(new Uint8Array(BLOCK_SIZE), {
    status: 206, headers: { ...headers, "Content-Range": "bytes 0-65535/" + size },
  }));
  vi.stubGlobal("XMLHttpRequest", class {
    status = 206;
    responseURL = file;
    response = new ArrayBuffer(123);
    open() {}
    setRequestHeader = requested;
    send() {}
    getResponseHeader(key: string) {
      return key === "ETag" ? headers.ETag : key === "Content-Range" ? "bytes 4294967296-4294967418/" + size : null;
    }
  });
  const reader = await remoteReader(file);
  expect(reader.read(start, 123).length).toBe(123);
  expect(requested).toHaveBeenCalledWith("Range", "bytes=4294967296-4294967418");
});

function probe(pages = 42) {
  const bytes = new Uint8Array(BLOCK_SIZE);
  bytes.set(new TextEncoder().encode("SQLite format 3\0"));
  const header = new DataView(bytes.buffer);
  header.setUint16(16, 4096);
  header.setUint32(28, pages);
  return bytes;
}

it("reads a single small snapshot when the server hides range headers", async () => {
  const block = probe();
  const data = new Uint8Array(42 * 4096);
  data.set(block);
  data[data.length - 1] = 55;
  const get = vi.fn().mockResolvedValueOnce(new Response(block, { status: 206 }))
    .mockResolvedValueOnce(new Response(data));
  vi.stubGlobal("fetch", get);
  const reader = await remoteReader(file);
  expect(reader.read(data.length - 1, 1)[0]).toBe(55);
  expect(get).toHaveBeenCalledTimes(2);
  expect(get.mock.calls[1][1].headers).toBeUndefined();
});

it("refuses an unversioned file above the limit without requesting a snapshot", async () => {
  const get = vi.fn(async () => new Response(probe(2049), { status: 206 }));
  vi.stubGlobal("fetch", get);
  await expect(remoteReader(file)).rejects.toThrow("Content-Range");
  expect(get).toHaveBeenCalledTimes(1);
});

it("rejects a different or oversized snapshot even without Content-Length", async () => {
  for (const extra of [0, 1]) {
    const full = new Uint8Array(42 * 4096 + extra);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValueOnce(new Response(probe(), { status: 206 }))
      .mockResolvedValueOnce(new Response(full)));
    await expect(remoteReader(file)).rejects.toThrow(extra ? /exceeds/ : /changed/);
  }
});
