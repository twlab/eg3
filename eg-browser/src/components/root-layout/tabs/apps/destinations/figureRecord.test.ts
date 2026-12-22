import { expect, it } from "vitest";
import { buildFigureRecord, figureLinks, recordName } from "./figureRecord";
import type { ComposedFigure, Snapshot, Styling } from "./figureSvg";

const url = "https://data.example.org/signal.bw";
const searchIndex = "s3://public-hub/index.names.tsv.gz";
const style: Styling = {
  title: "Test / β-cell", background: "White", labelWidth: 0, fontSize: 12,
  metadata: true, colorKey: true, highlights: true, coordinates: false, dividers: false,
};

function example() {
  const snapshot = {
    genome: "hg38", region: "chr1:101-200", capturedAt: "2026-10-01T00:00:00.000Z", windowWidth: 610,
    intervals: [{ chromosome: "chr1", start: 100, end: 200, strand: "+", name: "private" }],
    trackData: {
      1: {
        trackModel: {
          type: "bigwig", name: "private", url, indexUrl: url + "?private=1",
          options: { searchIndex }, metadata: { accession: "ENCFF094XCU", hidden: "private" },
          details: { patient: "private" }, apiConfig: { key: "private" },
        },
        configOptions: {
          color: "#abc", color2: "url(https://private.org/color)", smooth: 0, yScale: "auto", yMax: 999,
          group: "private", height: Infinity, label: "private", unused: "private", array: ["private"],
        },
        trackState: { groupScale: { private: { min: { private: 0 } } } },
      },
      2: { trackModel: { type: "bigwig", url: "https://private.org/hidden" } },
    },
  } as unknown as Snapshot;
  const axis = (textContent: string) => ({ svg: { querySelector: () => ({ textContent }) } });
  const row = {
    id: "1", label: "H3K27ac", flipped: true, height: 48, subLabels: [],
    axes: [axis("10.2468 to -2.1"), axis("private"), axis("NaN to 0")],
    metadata: [{ term: "sample", value: "CH12", color: "rgb(10, 20, 30)" }],
  };
  const figure = {
    width: 786, height: 125, labelWidth: 160, layout: [{ row, top: 15, height: 60 }],
    highlights: [{ x: 10, width: 80, color: "rgba(10, 20, 30, 0.2)", tag: "private" }],
  } as unknown as ComposedFigure;
  return { snapshot, figure };
}

it("keeps the rendered range and geometry without hidden renderer data", () => {
  const { snapshot, figure } = example();
  const record = buildFigureRecord(snapshot, figure, style, "test", "png", 3);
  expect(record.view).toMatchObject({
    browserRegion: "chr1:101-200", intervalCoordinateSystem: "0-based, half-open",
    intervals: [{ chromosome: "chr1", start: 100, end: 200, strand: "+" }],
  });
  expect(record.layout).toMatchObject({ title: style.title, coordinates: false, colorKey: true, labelWidth: 160 });
  expect(record.figure).toEqual({ file: "test.png", format: "png", widthPx: 2358, heightPx: 375, scale: 3 });
  expect(record.tracks).toHaveLength(1);
  expect(record.tracks[0]).toMatchObject({
    label: "H3K27ac", flip: true, height: 60, plotHeight: 48, top: 15, axisDomains: [[10.2468, -2.1]],
    scaleGroup: 1, source: { kind: "remote", accession: "ENCFF094XCU" },
    metadata: [{ term: "sample", value: "CH12", color: "rgb(10, 20, 30)" }],
  });
  expect(record.tracks[0].options).toEqual({ color: "#abc", smooth: 0, yScale: "auto" });
  expect(JSON.stringify(record)).not.toMatch(/private|https:|s3:/);
});

it("keeps only reviewed eligible links and fixed limits", () => {
  const { snapshot, figure } = example();
  expect(figureLinks(snapshot, figure)).toEqual([url, searchIndex]);
  snapshot.trackData[1].configOptions = { yScale: "fixed", yMin: -1, yMax: 20 };
  const record = buildFigureRecord(snapshot, figure, { ...style, metadata: false }, "test", "pdf", 4, [url]);
  expect(record.layout.colorKey).toBe(false);
  expect(record.tracks[0].options).toEqual({ yScale: "fixed", yMin: -1, yMax: 20 });
  expect(record.figure.scale).toBe(1);
  expect(record.tracks[0].source).toEqual({ kind: "remote", accession: "ENCFF094XCU", url });
  expect(JSON.stringify(record)).not.toMatch(/CH12|private|s3:/);
});

it("omits private links, location labels and URL-like titles even from archive names", () => {
  const { snapshot, figure } = example();
  snapshot.selectedRegionSet = true;
  snapshot.region = "private";
  const title = "https://private.org/sample.bw?token=private";
  const stem = recordName(snapshot, title);
  expect(stem).toBe("hg38-region-set");
  for (const address of [title, "https://user:private@data.org/a", "https://site.local/private",
    "http://private.org/a", "https://127.0.0.1/private", "blob:private", "file:///private"]) {
    snapshot.trackData[1].trackModel.url = address;
    figure.layout[0].row.label = address;
    expect(figureLinks(snapshot, figure)).toEqual([]);
    const record = buildFigureRecord(snapshot, figure, { ...style, title }, stem, "svg", 1, [address]);
    expect(record.view.browserRegion).toBeUndefined();
    expect(JSON.stringify(record)).not.toContain("private");
  }
});

it("maps composite members in legend order and never exports a local file or an unshown series", () => {
  const { snapshot, figure } = example();
  const track = snapshot.trackData[1].trackModel;
  track.type = "matplot";
  track.tracks = [
    { ...track, type: "bedgraph", fileObj: new Blob(["private"]) },
    { ...track, type: "bigwig", url: url + "2", options: {} },
    { ...track, url: "https://private.org/omitted" },
  ];
  figure.layout[0].row.subLabels = [{ text: "A", color: "red" }, { text: "B", color: "blue" }];
  const links = figureLinks(snapshot, figure);
  expect(links).toEqual([url + "2"]);
  const record = buildFigureRecord(snapshot, figure, style, "test", "svg", 1, links);
  expect(record.tracks[0].series).toMatchObject([
    { label: "A", type: "bedgraph", source: { kind: "local" } },
    { label: "B", type: "bigwig", source: { kind: "remote", url: url + "2" } },
  ]);
  expect(JSON.stringify(record)).not.toContain("private");
});
