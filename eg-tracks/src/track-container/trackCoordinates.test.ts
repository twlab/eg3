import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it, vi } from "vitest";
import { TrackContainerRepresentable } from "./index";
import type { ITrackContainerState } from "../types";

const root = vi.hoisted(() => vi.fn((_props: any) => null));
vi.mock("../components/GenomeView/GenomeRoot", () => ({ default: root }));

function viewerProps() {
  return {
    tracks: [],
    highlights: [],
    genomeName: "test",
    legendWidth: 120,
    showGenomeNav: true,
    showToolBar: true,
    onNewRegion: vi.fn(),
    onNewRegionSelect: vi.fn(),
    onNewHighlight: vi.fn(),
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
}

it("commits one-based coordinates after dragging and selecting, while highlights stay zero-based", () => {
  const props = viewerProps();
  const { onNewRegion, onNewRegionSelect, onNewHighlight } = props;
  renderToStaticMarkup(createElement(TrackContainerRepresentable, props));
  const tracks = root.mock.lastCall![0];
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

it("uses original 3D gene sources, matching live tracks and the session's custom genome flag", () => {
  const props = viewerProps();
  const indexed = (name: string, genome: string) => ({
    name, genome, type: "refbed", url: "https://example.org/" + name + ".gz",
    options: { searchIndex: "https://example.org/" + name + ".names.gz" },
    id: name, metadata: {}, isSelected: false,
  });
  const catalog = indexed("Catalog", "hg38");
  const remote = indexed("Remote", "local-id");
  const structure = { name: "Structure", type: "g3d", id: 1, metadata: {}, url: "", isSelected: false };
  const config = {
    ...props.genomeConfig, name: "hg38", id: "local-id",
    annotationTracks: { Genes: [catalog] },
    defaultTracks: [{ type: "geneAnnotation", name: "Legacy" }],
  };
  function render(customGenome: boolean, tracks = [structure, remote, indexed("Other", "mm10")]) {
    renderToStaticMarkup(createElement(TrackContainerRepresentable, {
      ...props, tracks, genomeConfig: config, genomeName: config.id, customGenome,
    }));
    const viewer: ITrackContainerState = root.mock.lastCall![0];
    expect(viewer.genomeConfig.defaultTracks).toBe(viewer.tracks);
    return viewer.getGeneTabs!().map(tab => tab.label);
  }
  expect(render(false)).toEqual(["Catalog", "Remote", "Reference genes"]);
  expect(render(true)).toEqual(["Catalog", "Remote"]);
  expect(render(true, [structure])).toEqual(["Catalog"]);
});
