import { afterEach, expect, it, vi } from "vitest";
import Json5Fetcher from "../Json5Fetcher";

afterEach(() => { vi.unstubAllGlobals(); });

it("reads JSON5 as text even with a JSON content type and forwards cancellation", async () => {
  const request = vi.fn().mockResolvedValue(new Response("[/* note */ {name: 'Track',},]", {
    headers: { "Content-Type": "application/json" },
  }));
  vi.stubGlobal("fetch", request);
  const { signal } = new AbortController();
  expect(await new Json5Fetcher().get("hub.json", signal)).toEqual([{ name: "Track" }]);
  expect(request).toHaveBeenCalledWith("hub.json", { signal });
});

it("rejects error pages, invalid JSON5 and aborted requests without proxy retries", async () => {
  const request = vi.fn()
    .mockResolvedValueOnce(new Response("[]", { status: 404 }))
    .mockResolvedValueOnce(new Response("not a hub"))
    .mockRejectedValueOnce(new DOMException("Canceled", "AbortError"));
  vi.stubGlobal("fetch", request);
  const fetcher = new Json5Fetcher();
  await expect(fetcher.get("hub.json")).rejects.toThrow(/HTTP 404/);
  await expect(fetcher.get("hub.json")).rejects.toThrow(/JSON5/);
  await expect(fetcher.get("hub.json")).rejects.toMatchObject({ name: "AbortError" });
  expect(request).toHaveBeenCalledTimes(3);
});
