import { describe, expect, it } from "vitest";
import { acceptsTrackResult, prepareTrackReload } from "./trackReload";

function cache(trackType = "bigwig", usePrimaryNav = true) {
  return {
    trackType,
    usePrimaryNav,
    firstLoad: false,
    generation: 1,
    error: "Request timed out",
    fileInfos: { stale: true },
    [-1]: { dataCache: [] },
    0: { dataCache: [1], xvalues: [1], placeFeature: {} },
    1: { dataCache: null },
  };
}

describe("Reload track", () => {
  it("clears failed and derived data for one row, leaving its group peers intact", () => {
    const caches = { 0: cache(), peer: cache() };
    const progress = { done: { 0: true, peer: true }, groups: { signal: { 0: true, peer: true } } };
    const targets = prepareTrackReload("0", caches, progress, 2, 0, false);
    expect([...targets]).toEqual(["0"]);
    expect(caches[0]).toEqual({
      trackType: "bigwig", usePrimaryNav: true, firstLoad: true, error: null, generation: 2,
    });
    expect(caches.peer).toEqual(cache());
    expect(progress).toEqual({ done: { peer: true }, groups: { signal: { peer: true } } });
  });

  it("ignores delayed results and errors even after consecutive retries", () => {
    const caches = { selected: cache(), peer: cache() };
    const progress = { done: {}, groups: {} };
    for (const generation of [2, 3]) {
      prepareTrackReload("selected", caches, progress, generation, 0, false);
    }
    expect(acceptsTrackResult(caches.selected, 1)).toBe(false);
    expect(acceptsTrackResult(caches.selected, 2)).toBe(false);
    expect(acceptsTrackResult(caches.selected, 3)).toBe(true);
    expect(acceptsTrackResult(caches.peer, 1)).toBe(true);
    expect(acceptsTrackResult(undefined, 1)).toBe(false);
  });

  it("waits for alignment coordinates when reloading a query track during initial load", () => {
    const caches = {
      align: { ...cache("genomealign", false), 0: { dataCache: null } },
      query: cache("bed", false),
      unrelated: cache(),
    };
    const targets = prepareTrackReload("query", caches, { done: {}, groups: {} }, 2, 0, false);
    expect([...targets]).toEqual(["query", "align"]);
  });

  it("reloads shared query coordinates and dependent rows only when reloading an alignment", () => {
    const caches = {
      primary: cache(),
      align: cache("genomealign", false),
      query: cache("bed", false),
      waiting: { ...cache(), 0: { dataCache: null } },
    };
    const progress = { done: {}, groups: {} };
    expect([...prepareTrackReload("primary", caches, progress, 2, 0, false)]).toEqual(["primary"]);
    expect([...prepareTrackReload("align", caches, progress, 3, 0, false)]).toEqual([
      "align", "query", "waiting",
    ]);
    expect(prepareTrackReload("align", caches, progress, 4, 0, true).has("primary")).toBe(true);
  });
});
