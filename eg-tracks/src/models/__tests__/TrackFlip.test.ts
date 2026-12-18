import { describe, expect, it, vi } from "vitest";
import { fetchDataHubTracks } from "../../util";
import { verticalFlipTransform } from "../util";
import TrackModel, { setTrackFlip } from "../TrackModel";

describe("vertical track orientation", () => {
  it("defaults to upright and normalizes hub options on a copy", () => {
    const options = { flip: true, color: "blue" };
    expect(new TrackModel({ name: "legacy" }).flip).toBe(false);
    const track = new TrackModel({ name: "signal", options });
    expect(track.flip).toBe(true);
    expect(track.options).not.toHaveProperty("flip");
    expect(options.flip).toBe(true);
    const upright = new TrackModel({ name: "signal", options, flip: false });
    expect(upright.flip).toBe(false);
  });

  it("sets mixed selections by ID and preserves edits made while the menu was open", () => {
    const first = new TrackModel({ id: 0, name: "signal", isSelected: true });
    const second = new TrackModel({
      id: "b", name: "signal", isSelected: true, flip: true,
    });
    const other = new TrackModel({ id: "c", name: "signal" });
    const selected = [first, second];
    const current = [first.cloneAndSetOption("height", 120), second, other];

    const next = setTrackFlip(current, selected, true);
    expect(next.map((track) => track.flip)).toEqual([true, true, false]);
    expect(current.map((track) => track.flip)).toEqual([false, true, false]);
    expect(next[0].options?.height).toBe(120);
    expect(next[0].isSelected).toBe(true);
    expect(next[2]).toBe(other);
    expect(setTrackFlip(next, selected, false).map((track) => track.flip)).toEqual([
      false, false, false,
    ]);
  });

  it("reflects an exported row around its own midpoint and preserves horizontal pan", () => {
    // A row from y=217 to y=303 maps 217 to 303 and 303 back to 217.
    expect(verticalFlipTransform(217, 86, -1164)).toBe("translate(-1164 520) scale(1 -1)");
    // A second reflection on the glyphs keeps a label upright in its local box.
    expect(verticalFlipTransform(-3.5, 15)).toBe("translate(0 8) scale(1 -1)");
  });

  it("retains the parent and child orientations through a JSON round trip", () => {
    const track = new TrackModel({
      type: "matplot",
      name: "combined",
      flip: true,
      tracks: [{ name: "first" }, { name: "second", flip: true }],
    });
    const saved = JSON.stringify(track.serialize());
    const restored = TrackModel.deserialize(JSON.parse(saved));
    expect(restored.flip).toBe(true);
    expect(restored.tracks?.map((child) => child.flip)).toEqual([false, true]);
  });

  it("preserves flip when projecting a hub into displayed tracks", async () => {
    const tracks = [
      { name: "peaks", type: "bed", showOnHubLoad: true, flip: true },
    ];
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify(tracks)));
    try {
      const loaded = await fetchDataHubTracks({
        url: "https://example.org/hub.json",
        name: "Example",
      });
      expect(loaded[0].flip).toBe(true);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
