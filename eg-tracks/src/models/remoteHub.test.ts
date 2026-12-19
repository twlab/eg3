import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readRemoteHub } from "./remoteHub";

const request = vi.fn<typeof fetch>();
beforeEach(() => {
  vi.stubGlobal("document", { baseURI: "https://embed.example/demo/" });
  vi.stubGlobal("fetch", request);
});
afterEach(() => {
  vi.unstubAllGlobals();
  request.mockReset();
});

describe("remote data hubs", () => {
  it("resolves a relative hub and uses its final location for data, indexes and child tracks", async () => {
    const response = new Response(`[
      {type:'ruler'},
      {type:'bedGraph',url:'../data/a.gz',indexUrl:'indexes/a.tbi',showOnHubLoad:true},
      {type:'refBed',url:'genes.gz',indexUrl:'genes.tbi',options:{searchIndex:'names.json'}},
      {type:'bigGenePred',url:'/genes.bb',options:{searchTrix:'a.ix',searchTrixIndex:'a.ixx'}},
      {type:'matplot',tracks:[{type:'bigwig',url:'./signal.bw?version=1'}]},
    ]`);
    const base = "https://tracks.example/files/";
    Object.defineProperty(response, "url", { value: base + "hub.json?version=3" });
    request.mockResolvedValueOnce(response);
    const { signal } = new AbortController();
    const tracks = await readRemoteHub("example.json", signal);
    expect(request).toHaveBeenCalledWith("https://embed.example/demo/example.json", { signal });
    expect(tracks).toMatchObject([
      { type: "ruler", metadata: { "Track type": "ruler" } },
      { type: "bedGraph", url: "https://tracks.example/data/a.gz", indexUrl: base + "indexes/a.tbi", showOnHubLoad: true },
      { type: "refBed", url: base + "genes.gz", indexUrl: base + "genes.tbi", options: { searchIndex: base + "names.json" } },
      { type: "bigGenePred", url: "https://tracks.example/genes.bb", options: { searchTrix: base + "a.ix", searchTrixIndex: base + "a.ixx" } },
      { type: "matplot", tracks: [{ type: "bigwig", url: base + "signal.bw?version=1" }] },
    ]);
  });

  it("preserves absolute URLs and explicit hidden tracks", async () => {
    const track = { type: "bigwig", url: "https://files.example/track.bw?key=one", showOnHubLoad: false, metadata: { assay: "example" } };
    request.mockResolvedValueOnce(Response.json([track]));
    expect(await readRemoteHub("/hub.json")).toEqual([{ ...track, metadata: { "Track type": "bigwig", assay: "example" } }]);
  });

  it("reports HTTP failure even for JSON error pages", async () => {
    request.mockResolvedValueOnce(Response.json([], { status: 404 }));
    await expect(readRemoteHub("missing.json")).rejects.toThrow("404");
  });

  it.each(["{}", "[null]", "[{url:'no-type.bw'}]", "[{type:'bigwig',url:'file:///data.bw'}]"])(
    "rejects invalid hub %s", async text => {
      request.mockResolvedValueOnce(new Response(text));
      await expect(readRemoteHub("bad.json")).rejects.toThrow();
    },
  );

  it("rejects invalid hub URLs before requesting them", async () => {
    await expect(readRemoteHub("data:text/plain,[]")).rejects.toThrow();
    await expect(readRemoteHub("https://user:password@example.org/hub")).rejects.toThrow();
    expect(request).not.toHaveBeenCalled();
  });
});
