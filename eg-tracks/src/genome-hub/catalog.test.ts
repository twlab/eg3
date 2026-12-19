import { afterEach, expect, it, vi } from "vitest";
import { readGenomeText } from "./catalog";

afterEach(() => vi.unstubAllGlobals());

it("reads mixed encodings in UCSC labels and keeps JSON and chromosome maps strict", async () => {
  const url = "https://example.org/example";
  const bytes = new Uint8Array([...new TextEncoder().encode("Lucía\nEckstr"), 0xf6, 109]);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(bytes)));
  for (const kind of ["directory", "hub"] as const) {
    expect(await readGenomeText(url, kind)).toBe("Lucía\nEckström");
  }
  for (const kind of ["json", "sizes"] as const) {
    await expect(readGenomeText(url, kind)).rejects.toThrow();
  }
});

it("bounds decoded bytes even when a response reports a small Content-Length", async () => {
  const block = new Uint8Array(1024 * 1024);
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new ReadableStream({
    pull(controller) { controller.enqueue(block); },
  }), { headers: { "Content-Length": "100" } })));
  await expect(readGenomeText("https://example.org/list", "directory")).rejects.toThrow("too large");
});
