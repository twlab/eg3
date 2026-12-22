import { afterEach, expect, it, vi } from "vitest";
import { downloadExample, examples, type Example } from "./examples";

afterEach(() => { vi.unstubAllGlobals(); });

it("only fetches the chosen guide ZIP and omits credentials and referrers", async () => {
  const request = vi.fn<typeof fetch>().mockResolvedValue(new Response("sample"));
  vi.stubGlobal("fetch", request);
  await expect(downloadExample("../other" as Example["id"])).rejects.toThrow(/Unknown/);
  expect(request).not.toHaveBeenCalled();

  const file = await downloadExample(examples[0].id);
  expect(request).toHaveBeenCalledExactlyOnceWith(
    "https://epgg.github.io/downloads/genomes/yeast-r64-115.eg3.zip",
    expect.objectContaining({ credentials: "omit", referrerPolicy: "no-referrer", redirect: "error" }),
  );
  expect(file.name).toBe("yeast-r64-115.eg3.zip");
  expect(await file.text()).toBe("sample");
});

it("bounds the download even when the server omits the length", async () => {
  const chunk = new Uint8Array(1024 * 1024);
  const body = new ReadableStream({
    start(controller) {
      for (let i = 0; i < 17; i++) controller.enqueue(chunk);
      controller.close();
    },
  });
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(body)));
  await expect(downloadExample("fly-4-115")).rejects.toThrow(/Could not download/);
});
