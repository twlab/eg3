import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_INDEX_BYTES } from "./fastaBytes";
import { fetchFastaIndex, openRemoteBytes, resolveFastaUrls } from "./remoteFasta";

const url = "https://example.org/reference.fa";
const pageSize = 65536;
const request = vi.fn<typeof fetch>();

beforeEach(() => { vi.stubGlobal("fetch", request.mockReset()); });
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("FASTA URLs", () => {
  it("infers sidecars from the file path without forwarding query parameters", () => {
    expect(resolveFastaUrls(url + "?auth=SECRET#fragment")).toEqual({ url: url + "?auth=SECRET", fai: url + ".fai" });
    const bgzf = url + ".BGZF";
    expect(resolveFastaUrls(bgzf + "?signature=one")).toEqual({
      url: bgzf + "?signature=one", fai: bgzf + ".fai", gzi: bgzf + ".gzi",
    });
    const fai = "https://other.example/index?signature=two";
    const gzi = "http://localhost:8181/file?signature=three";
    expect(resolveFastaUrls(url, fai, gzi)).toEqual({ url, fai, gzi });
  });

  it("accepts S3 paths for the data and either index", () => {
    const key = "s3://lab-dev/assemblies/my reference.fa.gz";
    const remote = "https://lab-dev.s3.amazonaws.com/assemblies/my%20reference.fa.gz";
    expect(resolveFastaUrls(key)).toEqual({ url: remote, fai: remote + ".fai", gzi: remote + ".gzi" });
    expect(resolveFastaUrls(url, "s3://lab.dev/file.fai", "s3://lab-dev/file.gzi")).toEqual({
      url, fai: "https://s3.amazonaws.com/lab.dev/file.fai", gzi: "https://lab-dev.s3.amazonaws.com/file.gzi",
    });
  });

  it.each(["", "relative/path.fa", "file:///tmp/private.fa", "data:text/plain,AAA",
    "https://user:SECRET@example.org/file", "s3://a..b/key", "s3://bucket", "s3://bucket:8080/key",
  ])("rejects unsafe or malformed URLs before making requests", async value => {
    await expect(openRemoteBytes(value)).rejects.toThrow(/URL/);
    await expect(fetchFastaIndex(value)).rejects.toThrow(/URL/);
    if (value) expect(() => resolveFastaUrls(url, value)).toThrow(/URL/);
    expect(request).not.toHaveBeenCalled();
  });
});

function rangeResponse(start: number, size: number, tag = "v1") {
  const end = Math.min(size, start + pageSize);
  const bytes = new Uint8Array(end - start).fill(start / pageSize % 251);
  return new Response(bytes, {
    status: 206, headers: { "Content-Range": "bytes " + start + "-" + (end - 1) + "/" + size, ETag: tag },
  });
}

describe("remote FASTA reads", () => {
  it("reads an exact window across 4 GiB and shares pages within one attachment only", async () => {
    const boundary = 2 ** 32;
    const size = boundary + 20;
    request.mockResolvedValueOnce(rangeResponse(0, size))
      .mockResolvedValueOnce(rangeResponse(boundary - pageSize, size))
      .mockResolvedValueOnce(rangeResponse(boundary, size))
      .mockResolvedValueOnce(rangeResponse(0, size, "v2"));
    const file = await openRemoteBytes(url);
    expect(file.size).toBe(size);
    const reads = await Promise.all([file.read(boundary - 1, boundary + 2), file.read(boundary - 1, boundary + 2)]);
    const page = boundary / pageSize;
    expect([...reads[0]]).toEqual([(page - 1) % 251, page % 251, page % 251]);
    expect(reads[1]).toEqual(reads[0]);
    expect((await file.read(size - 1, size)).length).toBe(1);
    expect(await file.read(size, size)).toEqual(new Uint8Array());
    await expect(file.read(size - 1, size + 1)).rejects.toThrow(/interval/);
    await expect(file.read(0, size)).rejects.toThrow(/interval/);
    await openRemoteBytes(url);
    expect(request.mock.calls.map(([, init]) => new Headers(init?.headers).get("Range"))).toEqual([
      "bytes=0-65535", "bytes=4294901760-4294967295", "bytes=4294967296-4294967315", "bytes=0-65535",
    ]);
    for (const [, init] of request.mock.calls) {
      expect(init).toMatchObject({ credentials: "omit", cache: "no-store", referrerPolicy: "no-referrer" });
      expect(init?.signal).toBeInstanceOf(AbortSignal);
    }
  });

  it("caps concurrent reads, evicts old pages and retries rejected requests", async () => {
    let running = 0;
    let peak = 0;
    const size = pageSize * 50;
    request.mockImplementation(async (_, options) => {
      peak = Math.max(peak, ++running);
      await new Promise(resolve => setTimeout(resolve, 1));
      running--;
      const range = new Headers(options?.headers).get("Range")!;
      return rangeResponse(Number(range.split(/[=-]/)[1]), size);
    });
    const file = await openRemoteBytes(url);
    const span = await file.read(pageSize - 1, 9 * pageSize + 1);
    expect(span.length).toBe(8 * pageSize + 2);
    expect([span[0], span[1], span.at(-2), span.at(-1)]).toEqual([0, 1, 8, 9]);
    expect(peak).toBeGreaterThan(1);
    await Promise.all(Array.from({ length: 40 }, (_, i) => file.read(pageSize * i, pageSize * i + 1)));
    expect(peak).toBeLessThanOrEqual(6);
    request.mockRejectedValueOnce(new Error("failed"));
    await expect(file.read(0, 1)).rejects.toThrow(/CORS/);
    expect(await file.read(0, 1)).toEqual(Uint8Array.of(0));
  });

  it("cancels a server ignoring Range without reading the response body", async () => {
    const cancel = vi.fn();
    const pull = vi.fn();
    request.mockResolvedValueOnce(new Response(new ReadableStream({ cancel, pull }, { highWaterMark: 0 })));
    await expect(openRemoteBytes(url)).rejects.toThrow(/HTTP 206/);
    expect(cancel).toHaveBeenCalledOnce();
    expect(pull).not.toHaveBeenCalled();
  });

  it.each([
    ["", "AAA", /CORS/],
    ["bytes 0-2/*", "AAA", /Content-Range/],
    ["bytes 1-3/4", "AAA", /invalid/],
    ["bytes 0-2/4", "AAA", /invalid/],
    ["bytes 0-2/3", "AA", /truncated/],
    ["bytes 0-2/3", "AAAA", /too large/],
    ["bytes 0-65535/9007199254740992", "AA", /invalid/],
  ] as const)("rejects malformed, hidden and incomplete ranges", async (range, bytes, reason) => {
    request.mockResolvedValueOnce(new Response(bytes, { status: 206, headers: { "Content-Range": range } }));
    await expect(openRemoteBytes(url)).rejects.toThrow(reason);
  });

  it("detects a change to the same-size object between pages", async () => {
    const size = pageSize * 2;
    request.mockResolvedValueOnce(rangeResponse(0, size)).mockResolvedValueOnce(rangeResponse(pageSize, size, "v2"));
    const file = await openRemoteBytes(url);
    await expect(file.read(pageSize, pageSize + 1)).rejects.toThrow(/changed/);
  });

  it("rejects HTTP-compressed ranges and non-HTTP redirects", async () => {
    const gzip = rangeResponse(0, 8);
    gzip.headers.set("Content-Encoding", "gzip");
    const mismatch = rangeResponse(0, 8);
    mismatch.headers.set("Content-Length", "5");
    const redirected = rangeResponse(0, 8);
    Object.defineProperty(redirected, "url", { value: "file:///private" });
    request.mockResolvedValueOnce(gzip).mockResolvedValueOnce(mismatch).mockResolvedValueOnce(redirected);
    await expect(openRemoteBytes(url)).rejects.toThrow(/Content-Encoding/);
    await expect(openRemoteBytes(url)).rejects.toThrow(/length/);
    await expect(openRemoteBytes(url)).rejects.toThrow(/redirect/);
  });
});

describe("remote FASTA index", () => {
  it("returns only the delivered bytes without credentials or a range header", async () => {
    request.mockResolvedValueOnce(new Response(Uint8Array.of(1, 255, 0)));
    expect(await fetchFastaIndex(url + ".gzi")).toEqual(Uint8Array.of(1, 255, 0));
    expect(request.mock.calls[0][1]).toMatchObject({ cache: "no-store", credentials: "omit", headers: undefined });
  });

  it("caps declared and streamed sizes, including untrusted Content-Length", async () => {
    const oversized = MAX_INDEX_BYTES + 1;
    request.mockResolvedValueOnce(new Response("a", { headers: { "Content-Length": String(oversized) } }))
      .mockResolvedValueOnce(new Response(new Uint8Array(oversized), { headers: { "Content-Length": "2" } }));
    await expect(fetchFastaIndex(url)).rejects.toThrow(/32 MiB/);
    await expect(fetchFastaIndex(url)).rejects.toThrow(/32 MiB/);
  });

  it("keeps sensitive request details out of network, stream and timeout errors", async () => {
    const secret = url + "?token=SECRET";
    request.mockRejectedValueOnce(new Error(secret))
      .mockResolvedValueOnce(new Response(new ReadableStream({ start(controller) { controller.error(new Error(secret)); } })));
    await expect(openRemoteBytes(secret)).rejects.toThrow(/^Could not read .*CORS settings\.$/);
    await expect(fetchFastaIndex(secret)).rejects.toThrow(/^Could not read .*CORS settings\.$/);
    vi.spyOn(AbortSignal, "timeout").mockReturnValueOnce(AbortSignal.abort());
    request.mockRejectedValueOnce(new Error(secret));
    await expect(fetchFastaIndex(secret)).rejects.toThrow(/timed out/);
  });
});
