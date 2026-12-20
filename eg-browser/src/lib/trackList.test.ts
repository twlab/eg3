import { describe, expect, it } from "vitest";
import type { ITrackModel } from "wuepgg3-track";
import {
  moveTracks, rememberRemoved, removedTracks, restoreTracks, selectTracks, trackIds,
} from "./trackList";

// Several displayed rows can show the same source with different settings.
function track(id: number | string, isSelected = false): ITrackModel {
  return {
    id, isSelected, type: "bigwig", name: "Signal", url: "https://example.org/signal.bw",
    metadata: { genome: "hg38" }, options: { label: "Signal", height: 40 },
  };
}

describe("Track List", () => {
  it.each([
    ["up", [2, 3, 1, 4, 6, 5, 7]],
    ["down", [1, 4, 2, 3, 5, 7, 6]],
    ["top", [2, 3, 6, 1, 4, 5, 7]],
    ["bottom", [1, 4, 5, 7, 2, 3, 6]],
  ] as const)("moves selected runs %s in display order without mutating the input", (direction, expected) => {
    const rows = [1, 2, 3, 4, 5, 6, 7].map(id => track(id));
    const moved = moveTracks(rows, trackIds([rows[5], rows[1], rows[2]]), direction);
    expect(moved.map(row => row.id)).toEqual(expected);
    expect(rows.map(row => row.id)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    moved.forEach((row, i) => expect(row).toBe(rows[expected[i] - 1]));
  });

  it("keeps runs at the edge in place while moving other runs one row", () => {
    const [a, b, c, d, e] = [1, 2, 3, 4, 5].map(id => track(id));
    const rows = [a, b, c, d, e];
    const ids = trackIds([a, b, d, e]);
    expect(moveTracks(rows, ids, "up")).toEqual([a, b, d, e, c]);
    expect(moveTracks(rows, ids, "down")).toEqual([c, a, b, d, e]);
  });

  it("selects and clears matching IDs without changing selections outside the filter", () => {
    const hidden = track(1, true);
    const match = track(2);
    const ids = trackIds([track("2")]);
    const selected = selectTracks([hidden, match], ids, true);
    expect(selected).toEqual([hidden, { ...match, isSelected: true }]);
    expect(selectTracks(selected, ids, false)).toEqual([hidden, match]);
    expect(hidden.isSelected).toBe(true);
    expect(match.isSelected).toBe(false);
  });

  it("derives the removed rows from each displayed snapshot on undo and redo", () => {
    const before = [track(1, true), track(2, true)];
    const after = [before[1]];
    const saved = rememberRemoved([], removedTracks(before, after));
    const restored = restoreTracks(after, saved);
    expect(restored).toEqual([before[1], { ...before[0], isSelected: false }]);
    expect(before[0].isSelected).toBe(true);
    const snapshots = [after, before, after, restored, after, restored];
    expect(snapshots.map(rows => removedTracks(saved, rows))).toEqual([
      [before[0]], [], [before[0]], [], [before[0]], [],
    ]);
  });

  it("restores the latest settings once per ID, skipping already displayed rows", () => {
    const saved = rememberRemoved([], [track(1), track(2)]);
    const edited = { ...track("1", true), flip: true, options: { label: "Edited", height: 95 } };
    const latest = rememberRemoved(saved, [edited]);
    expect(latest).toEqual([track(2), edited]);
    const visible = track("2", true);
    const restored = restoreTracks([visible], latest);
    expect(restored).toEqual([visible, { ...edited, isSelected: false }]);
    expect(restoreTracks(restored, latest)).toEqual(restored);
  });
});
