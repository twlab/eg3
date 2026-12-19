import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { TrackContainerRepresentable } from "./index";

const root = vi.hoisted(() => vi.fn((_props: any) => null));
vi.mock("../components/GenomeView/GenomeRoot", () => ({ default: root }));

it("commits one-based coordinates after dragging and selecting, while highlights stay zero-based", () => {
  const onNewRegion = vi.fn();
  const onNewRegionSelect = vi.fn();
  const onNewHighlight = vi.fn();
  const props = {
    tracks: [],
    highlights: [],
    genomeName: "test",
    legendWidth: 120,
    showGenomeNav: true,
    showToolBar: true,
    onNewRegion,
    onNewRegionSelect,
    onNewHighlight,
    onTracksChange: vi.fn(),
    onSetSelected: vi.fn(),
    viewRegion: null,
    userViewRegion: null,
    selectedRegionSet: null,
    overrideViewRegion: null,
    tool: { tool: null, actionTool: null, actionCount: 0 },
    setScreenshotData: vi.fn(),
    isScreenShotOpen: false,
    currentState: {},
    darkTheme: false,
    genomeConfig: {
      id: "test", name: "test", defaultRegion: "chr7:27050000-27100000",
      chromosomes: [{ name: "chr7", length: 100_000_000 }, { name: "chr8", length: 1000 }],
    },
  };
  renderToStaticMarkup(createElement(TrackContainerRepresentable, props));
  const tracks = root.mock.calls[0][0];
  tracks.onNewRegion(27_049_998.9, 27_099_999.9);
  expect(onNewRegion).toHaveBeenLastCalledWith("chr7:27050000-27100000");
  tracks.onNewRegionSelect(99.8, 200.2, true);
  expect(onNewRegionSelect).toHaveBeenLastCalledWith("chr7:101-200");
  expect(onNewHighlight).toHaveBeenCalledWith([expect.objectContaining({ start: 100, end: 200 })]);
  // Round before splitting. A fractional overshoot should not add another chromosome.
  tracks.onNewRegion(99_999_990.1, 100_000_000.2);
  expect(onNewRegion).toHaveBeenLastCalledWith("chr7:99999991-100000000");
  tracks.onNewRegion(99_999_990, 100_000_040);
  expect(onNewRegion).toHaveBeenLastCalledWith("chr7:99999990-chr8:40");
});
