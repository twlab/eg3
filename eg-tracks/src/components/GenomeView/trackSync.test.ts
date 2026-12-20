import { describe, expect, it } from "vitest";
import { isTrackReorder, shouldSyncTracks } from "./trackSync";

describe("track edits during initial rendering", () => {
  const defaults = [{ id: 0, type: "ruler" }, { id: 1, type: "refbed" }];
  const caches = { 0: {}, 1: { 0: { dataCache: null } } };

  it("queues newly selected hub tracks while a default track is still fetching", () => {
    const twoCell = { id: "2C", type: "bigwig" };
    const eightCell = { id: "8C", type: "bigwig" };
    const next = [twoCell, eightCell, ...defaults];
    expect(shouldSyncTracks(defaults, caches, true)).toBe(false);
    expect(shouldSyncTracks(next, caches, true)).toBe(true);
    expect(shouldSyncTracks(next, { ...caches, "2C": {}, "8C": {} }, true)).toBe(false);
  });

  it("respects deferred session restores, initial configuration changes and 3D-only additions", () => {
    const extra = { id: 2, type: "bigbed", waitToUpdate: true };
    expect(shouldSyncTracks([extra], caches, true)).toBe(false);
    expect(shouldSyncTracks([extra], caches, false)).toBe(false);
    expect(shouldSyncTracks([{ ...defaults[0], changeConfigInitial: true }], caches, true)).toBe(true);
    expect(shouldSyncTracks([...defaults, { id: 2, type: "g3d" }], caches, true)).toBe(false);
    expect(shouldSyncTracks(defaults, caches, false)).toBe(true);
  });
});

describe("reusing data during a history change", () => {
  const a = { id: 0, type: "ruler", name: "A", metadata: {}, url: "", isSelected: false };
  const b = { ...a, id: "b", type: "bigwig", url: "a.bw", options: { height: 40 } };

  it("recognizes a pure reorder with transient UI flags", () => {
    expect(isTrackReorder([a, b], [{ ...b, isSelected: true }, { ...a, changeConfigInitial: true }])).toBe(true);
  });

  it("rejects changes to sources, options, composition and membership", () => {
    for (const change of [{ url: "b.bw" }, { options: { height: 30 } }, { tracks: [a] }, { flip: true }]) {
      expect(isTrackReorder([a, b], [{ ...b, ...change }, a])).toBe(false);
    }
    expect(isTrackReorder([a, b], [b])).toBe(false);
    expect(isTrackReorder([a, b], [b, b])).toBe(false);
    expect(isTrackReorder([a, b], [a, b])).toBe(false);
    expect(isTrackReorder(undefined, [b, a])).toBe(false);
  });
});
