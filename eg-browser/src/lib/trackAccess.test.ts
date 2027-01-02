import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { checkFiles, planAccess, rowAccess } from "./trackAccess";
import type { TrackFile } from "./shareTrackFiles";

const url = "https://tracks.example.org/signal.bw";
const request = vi.fn<typeof fetch>();
const progress = vi.fn<(done: number) => void>();
const run = (urls = [url], signal = new AbortController().signal) => checkFiles(urls, signal, progress);
const data = (url: string): TrackFile => ({ url, role: "data", range: true });

beforeEach(() => {
  vi.stubGlobal("fetch", request.mockReset());
  progress.mockClear();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

it("requests one anonymous, uncached byte even when CORS hides Content-Range", async () => {
  request.mockResolvedValueOnce(new Response("x", { status: 206, headers: { "Content-Range": "bytes 0-0/123" } }))
    .mockResolvedValueOnce(new Response("y", { status: 206 }));
  expect(await run([url, url + ".tbi"])).toEqual(["partial", "partial"]);
  for (const [, init] of request.mock.calls) {
    expect(init).toMatchObject({
      method: "GET", mode: "cors", credentials: "omit", cache: "no-store",
      referrerPolicy: "no-referrer", redirect: "manual",
    });
    expect([...new Headers(init?.headers)]).toEqual([["range", "bytes=0-0"]]);
  }
});

it("checks each file once and interprets an ignored range per reader", async () => {
  const index: TrackFile = { url, role: "index", range: false };
  const { urls, rows } = planAccess([[data(url)], [index], [index, data(url), data(url)]]);
  expect(urls).toEqual([url]);
  expect(rowAccess(rows[0], []).pending).toBe(true);
  // This body never ends. Reading just the first chunk should suffice.
  request.mockResolvedValueOnce(new Response(new ReadableStream({
    start(controller) { controller.enqueue(new Uint8Array([1, 2])); },
  })));
  const results = await run(urls);
  expect(request).toHaveBeenCalledTimes(1);
  expect(request.mock.calls[0][1]?.signal?.aborted).toBe(true);
  expect(rowAccess(rows[0], results).problems).toEqual(["Data · Server ignored the byte range"]);
  expect(rowAccess(rows[1], results)).toEqual({ problems: [], skipped: false, pending: false });
  expect(rowAccess(rows[2], results)).toEqual(rowAccess(rows[0], results));
});

it("omits unsafe or unsupported addresses without retaining them in the plan", async () => {
  const skipped = [
    "relative/file", "blob:https://example.org/private", "file:///private.bw", "http://example.org/x",
    "https://localhost/x", "https://lab.internal/x", "https://127.0.0.1/x", "https://[::1]/x",
    url + "?key=SECRET", url + "#SECRET", "https://user:SECRET@example.org/x", "https://example.org:8443/x",
  ];
  const plan = planAccess([skipped.map(data), []]);
  expect(plan.urls).toEqual([]);
  expect(JSON.stringify(plan)).not.toMatch(/SECRET|private|example\.org/);
  expect(rowAccess(plan.rows[0], [])).toEqual({ problems: [], skipped: true, pending: false });
  expect(await run(plan.urls)).toEqual([]);
  expect(request).not.toHaveBeenCalled();
});

it("distinguishes data, index and name-index failures without disclosing URLs or response text", async () => {
  const secret = url + "?token=SECRET";
  const { urls, rows } = planAccess([[
    data(url), { role: "index", range: false, url: url + ".tbi" },
    { role: "names", range: false, url: url + ".names.tsv.gz" },
  ]]);
  request.mockRejectedValueOnce(new TypeError("Failed to fetch " + secret))
    .mockResolvedValueOnce(new Response(secret, { status: 404 }))
    .mockResolvedValueOnce(new Response(secret, { status: 403 }));
  const results = await run(urls);
  expect(JSON.stringify(results)).not.toMatch(/SECRET|tracks\.example\.org/);
  expect(rowAccess(rows[0], results).problems).toEqual([
    "Data · Possible CORS or network error", "Index · File not found (HTTP 404)",
    "Name index · Access denied (HTTP 403)",
  ]);
});

it("rejects redirects, sign-in pages, empty files and mismatched byte ranges", async () => {
  const responses = [
    Response.redirect("https://example.org/login"),
    { type: "opaqueredirect", status: 0 } as Response,
    new Response("Login", { headers: { "Content-Type": "text/html; charset=utf-8" } }),
    new Response(null),
    new Response("x", { status: 206, headers: { "Content-Range": "bytes 1-1/8" } }),
    new Response("x", { status: 206, headers: { "Content-Length": "9" } }),
    new Response("xyz", { status: 206 }),
  ];
  for (const response of responses) request.mockResolvedValueOnce(response);
  const results = await run(responses.map((_, i) => url + i));
  expect(results).toEqual(["Redirected", "Redirected", "web page", "Empty file", "Unexpected byte range",
    "Unexpected byte range", "Unexpected byte range"].map(message => ({ problem: expect.stringContaining(message) })));
});

function waitForAbort(_: unknown, init?: RequestInit) {
  return new Promise<Response>((_, reject) => {
    init?.signal?.addEventListener("abort", () => reject(new DOMException("Aborted", "AbortError")));
  });
}

it("times out stalled requests and keeps the results in file order", async () => {
  vi.useFakeTimers();
  request.mockImplementationOnce(waitForAbort).mockResolvedValueOnce(new Response("x", { status: 206 }));
  const check = run([url, url + ".tbi"]);
  await vi.advanceTimersByTimeAsync(9_999);
  expect(progress.mock.calls).toEqual([[1]]);
  await vi.advanceTimersByTimeAsync(1);
  expect(await check).toEqual([{ problem: "Timed out" }, "partial"]);
  expect(progress.mock.calls).toEqual([[1], [2]]);
  expect(vi.getTimerCount()).toBe(0);
});

it("limits concurrency, aborts active probes and skips queued work on cancel", async () => {
  vi.useFakeTimers();
  const controller = new AbortController();
  request.mockImplementation(waitForAbort);
  const urls = Array.from({ length: 9 }, (_, i) => url + i);
  const check = run(urls, controller.signal);
  expect(request).toHaveBeenCalledTimes(4);
  controller.abort();
  await check;
  await run(urls, controller.signal);
  expect(request).toHaveBeenCalledTimes(4);
  for (const [, init] of request.mock.calls) expect(init?.signal?.aborted).toBe(true);
  expect(progress).not.toHaveBeenCalled();
  expect(vi.getTimerCount()).toBe(0);
});
