import { describe, expect, it } from "vitest";
import Chromosome from "wuepgg3-track/src/models/Chromosome";
import Genome from "wuepgg3-track/src/models/Genome";
import {
  analysisHeader, analysisJSON, chartData, matchingTrack, plotTracks, readAnalysis, trackSource,
  type NumericalTrack, type PlotAnalysis,
} from "./plotAnalysis";

const genome = new Genome("test", [new Chromosome("chr1", 1000)]);
const track: NumericalTrack = {
  name: "Signal", type: "bigwig", url: "https://example.org/a.bw", metadata: {}, id: 7, isSelected: true,
};
const gene: PlotAnalysis = {
  ...analysisHeader, genome: "test", setName: "Promoters",
  regions: [{ name: "A", chr: "chr1", start: 5, end: 7, strand: "-", chromosomeLength: 1000 }],
  flanking: { type: 1, upstream: 1, downstream: 1 }, tracks: [trackSource(track)],
  kind: "line", dataPoints: 50, color: "#168375", values: [[1.5, -1.25]], page: 0, hidden: [0], selected: [],
  view: { x: [1.2, 2], y: [-0.2, 0.3] },
};
const read = (a: unknown) => readAnalysis(JSON.stringify(a), false, "test", genome);

describe("saved analyses", () => {
  it("keeps exact strand-oriented values, zoom, hidden lines and intervals without session objects", () => {
    const opened = read({ ...gene, session: { id: "ignore" }, tracks: [{ ...gene.tracks[0], options: { token: "ignore" } }] });
    expect(opened).toEqual(gene);
    expect(analysisJSON(opened)).not.toContain("ignore");
    expect(chartData(opened)).toMatchObject({ rows: [{ name: "A", values: [1.5, -1.25] }] });
  });

  it("recomputes correlation from complete pairs and preserves skipped rows", () => {
    const data = {
      ...gene, kind: "scatter", size: 12, hidden: [], selected: [1], view: undefined,
      tracks: [gene.tracks[0], gene.tracks[0]], regions: Array(3).fill(gene.regions[0]),
      means: [{ x: 1, y: 4 }, { x: 0, y: null }, { x: 2, y: -1 }], correlation: 0,
    };
    const opened = readAnalysis(JSON.stringify(data), true, "test", genome);
    expect(opened).toMatchObject({ selected: [1], means: data.means });
    expect(chartData(opened)).toMatchObject({ correlation: -1, points: [{ x: 1, y: 4 }, { x: 2, y: -1 }] });
    expect(() => readAnalysis(JSON.stringify({ ...data, selected: [2] }), true, "test", genome)).toThrow();
    expect(() => read(data)).toThrow(/Scatter Plot/);
  });

  it("only matches the same chromosome naming choice on a rerun", () => {
    const explicit = { ...track, options: { ensemblStyle: true } };
    const source = read({ ...gene, tracks: [trackSource(explicit)] }).tracks[0];
    expect(matchingTrack(source, [track])).toBe("");
    expect(matchingTrack(source, [explicit])).toBe("7");
    expect(() => read({ ...gene, tracks: [{ ...source, ensemblStyle: "true" }] })).toThrow();
  });

  it.each([
    { version: 99 }, { genome: "another" }, { regions: [] }, { regions: [{ ...gene.regions[0], end: 1001 }] },
    { regions: [{ ...gene.regions[0], chromosomeLength: 950 }] }, { values: [[1]] }, { values: [[null, 4]] },
    { view: { x: [2, 1], y: [0, 1] } }, { hidden: [1] }, { selected: [0] }, { dataPoints: 0 },
    { tracks: [{ ...gene.tracks[0], url: "https://example.org/a?token=secret" }] },
    { color: "url(https://example.org/paint)" },
  ])("rejects incompatible or malformed settings %j", changes => {
    expect(() => read({ ...gene, ...changes })).toThrow();
  });

  it("does not emit an analysis that cannot be reopened", () => {
    expect(() => analysisJSON({ ...gene, values: [[Infinity]] })).toThrow(/non-finite/);
    expect(() => analysisJSON({ ...gene, regions: Array(10001).fill(gene.regions[0]) })).toThrow(/10,000/);
  });
});

describe("plot sources", () => {
  it("allows mixed-case formats and excludes missing files and foreign assemblies", () => {
    const list = plotTracks([
      { ...track, name: "", type: "bigWig" }, { ...track, name: "", type: "bedGraph", id: 9 },
      { ...track, genome: "other" }, { ...track, metadata: { genome: "other" } }, { ...track, url: "" },
      { ...track, url: "", fileObj: new File([], "signal.bw") },
    ], "test");
    expect(list.map(t => [t.type, t.label])).toEqual([
      ["bigwig", "a.bw"], ["bedgraph", "a.bw (2)"], ["bigwig", "Signal"],
    ]);
    expect(matchingTrack(trackSource(track), list)).toBe("7");
    expect(matchingTrack(trackSource(track), [track, track])).toBe("");
    expect(matchingTrack(trackSource({ ...track, indexUrl: "https://example.org/a.tbi" }), list)).toBe("");
  });

  it("omits private addresses, file objects and credentials even if a URL was used as a label", () => {
    const signed = track.url + "?access_token=private";
    for (const source of [
      { url: signed, label: signed }, { indexUrl: signed }, { url: "https://localhost/a" },
      { fileObj: new File([], "private.bw") }, { files: [new File([], "private.gz")] },
    ]) {
      const ref = trackSource({ ...track, ...source, apiConfig: { authorization: "private" } });
      expect(ref.url).toBeUndefined();
      expect(ref.indexUrl).toBeUndefined();
      expect(JSON.stringify(ref)).not.toContain("private");
      expect(matchingTrack(ref, [track])).toBe("");
    }
  });
});

describe("covered-base analyses", () => {
  const weighted = { ...gene, version: 2, method: "covered-bases", view: undefined,
    values: [[null, 0]], coveredBases: [[0, 1]] };

  it("round-trips blank bins and measured zeros, with coverage in display order", () => {
    const result = read(weighted);
    expect(JSON.parse(analysisJSON(result))).toEqual(weighted);
    expect(chartData(result)).toMatchObject({ rows: [{ name: "A", values: [null, 0] }] });
    expect(read(gene)).toEqual(gene);
  });

  it("validates the correct terminal bin width on the reverse strand", () => {
    const values = [Array(45).fill(3)];
    const coveredBases = [Array(45).fill(4)];
    coveredBases[0][0] = 3;
    const partial = { ...weighted, regions: [{ ...gene.regions[0], start: 10, end: 189 }], values, coveredBases };
    expect(read(partial)).toMatchObject({ values, coveredBases });
    coveredBases[0].reverse();
    expect(() => read(partial)).toThrow();
    const unstranded = { ...partial, regions: [{ ...partial.regions[0], strand: "." }] };
    expect(read(unstranded)).toMatchObject({ values, coveredBases });
  });

  it.each([
    { method: "records" }, { method: undefined }, { version: 1 }, { coveredBases: [] }, { coveredBases: [[0]] },
    { coveredBases: [[1, 1]] }, { coveredBases: [[0, 0]] }, { coveredBases: [[0, 1.5]] },
    { values: [[null, null]], coveredBases: [[0, 0]] },
  ])("rejects an inconsistent analysis %j", change => {
    expect(() => read({ ...weighted, ...change })).toThrow();
  });

  it("preserves the covered lengths for both tracks and rejects missing counts", () => {
    const means = [{ x: 0, y: 2, xBases: 1, yBases: 2 }, { x: null, y: 3, xBases: 0, yBases: 1 }];
    const data = { ...weighted, kind: "scatter", tracks: [gene.tracks[0], gene.tracks[0]],
      regions: [gene.regions[0], gene.regions[0]], size: 10, hidden: [], means };
    const readScatter = (value: unknown) => readAnalysis(JSON.stringify(value), true, "test", genome);
    const restored = readScatter(data);
    expect(JSON.parse(analysisJSON(restored))).toMatchObject({ version: 2, method: "covered-bases", means });
    expect(chartData(restored)).toMatchObject({ points: [{ x: 0, y: 2 }] });
    for (const change of [{ xBases: 0 }, { yBases: 3 }, { yBases: -1 }, { xBases: undefined }]) {
      expect(() => readScatter({ ...data, means: [{ ...means[0], ...change }, means[1]] })).toThrow();
    }
  });
});

describe("aligned heatmaps", () => {
  const layout = { order: "cluster" as const, k: 2, indices: [1, 0], groups: [2, 1], shared: true };
  const heat = {
    ...gene, kind: "heatmap" as const, version: 2 as const, method: "covered-bases" as const, hidden: [],
    view: { x: [1, 2], y: [0, 1] } as const, layout,
    regions: [gene.regions[0], { ...gene.regions[0], name: "B", start: 50, end: 52 }],
    tracks: [gene.tracks[0], { ...gene.tracks[0], label: "B" }],
    values: [[1, 2], [4, 4]], coveredBases: [[1, 1], [1, 1]],
    comparisons: [{ values: [[null, 0], [3, 1]], coveredBases: [[0, 1], [1, 1]] }],
  };

  it("round-trips order, scales, zoom and each track’s coverage without copying foreign fields", () => {
    const saved = read({ ...heat, layout: { ...layout, token: "ignore" },
      comparisons: [{ ...heat.comparisons[0], file: "ignore" }] });
    expect(JSON.parse(analysisJSON(saved))).toEqual(heat);
    expect(() => analysisJSON({ ...saved, comparisons: [{ values: [[NaN, 0], [0, 0]] }] })).toThrow(/non-finite/);
    const single = { ...heat, layout: { ...layout, shared: false }, comparisons: undefined, tracks: [heat.tracks[0]] };
    expect(read(single)).toEqual(single);
  });

  it("handles multiple legacy matrices without fabricating coverage", () => {
    const legacy = { ...heat, version: 1, method: undefined, coveredBases: undefined,
      comparisons: [{ values: [[0, 1], [4, 3]] }] };
    expect(read(legacy)).toEqual(legacy);
    expect(() => read({ ...legacy, comparisons: heat.comparisons })).toThrow();
    expect(() => read({ ...legacy, comparisons: [{ values: [[0, null], [4, 3]] }] })).toThrow();
  });

  it("requires a complete permutation and legal group assignments", () => {
    for (const change of [{ order: "unknown" }, { k: 7 }, { k: 1 }, { indices: [0, 0] },
      { indices: [1] }, { indices: [1, 2] }, { groups: [0] }, { groups: [1, 3] },
      { groups: [1, 0] }, { groups: [1, 2] },
      { order: "high", groups: [1, 1] }, { shared: "false" }]) {
      expect(() => read({ ...heat, layout: { ...layout, ...change } })).toThrow();
    }
    expect(() => read({ ...gene, layout })).toThrow();
  });

  it("rejects saved clusters that include gaps or drop complete rows", () => {
    expect(() => read({ ...heat, values: [[1, null], [4, 4]], coveredBases: [[1, 0], [1, 1]] })).toThrow(/profiles/);
    expect(() => read({ ...heat, layout: { ...layout, groups: [0, 1] } })).toThrow(/profiles/);
  });

  it("validates matrix counts, source addresses, bin dimensions and per-track coverage", () => {
    for (const change of [
      { layout: undefined }, { tracks: [heat.tracks[0]] }, { comparisons: [] },
      { comparisons: Array(4).fill(heat.comparisons[0]), tracks: Array(5).fill(heat.tracks[0]) },
      { tracks: [heat.tracks[0], { ...heat.tracks[1], url: "https://example.org/b?key=secret" }] },
      { comparisons: [{ values: heat.values }] },
      { comparisons: [{ values: [[1, 2]], coveredBases: heat.coveredBases }] },
      { comparisons: [{ values: [[1], [2, 3]], coveredBases: [[1], [1, 1]] }] },
      { comparisons: [{ ...heat.comparisons[0], coveredBases: heat.coveredBases }] },
    ]) expect(() => read({ ...heat, ...change })).toThrow();
  });
});
