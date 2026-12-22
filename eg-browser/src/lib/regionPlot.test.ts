import { expect, it } from "vitest";
import Chromosome from "wuepgg3-track/src/models/Chromosome";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import Feature from "wuepgg3-track/src/models/Feature";
import FlankingStrategy from "wuepgg3-track/src/models/FlankingStrategy";
import Genome from "wuepgg3-track/src/models/Genome";
import { isPlotTrack, plotRegions, readPlotTrack } from "./regionPlot";

const genome = new Genome("test", [new Chromosome("chr1", 1000)]);
const flankingStrategy = new FlankingStrategy(FlankingStrategy.SURROUND_ALL, 20, 10);
const features = [
  new Feature("left", new ChromosomeInterval("chr1", 5, 105), "+"),
  new Feature("right", new ChromosomeInterval("chr1", 900, 995), "-"),
];
const track = { id: "track", name: "Signal", url: "", metadata: {}, isSelected: false };

it("flanks each strand in input order and clips to the genome", () => {
  expect(plotRegions({ features, flankingStrategy }, genome)).toMatchObject([
    { name: "left", strand: "+", locus: { chr: "chr1", start: 0, end: 115 } },
    { name: "right", strand: "-", locus: { chr: "chr1", start: 890, end: 1000 } },
  ]);
});

it("keeps the biological promoter and strand for plots when No flip is enabled", () => {
  const set = {
    features,
    flankingStrategy: new FlankingStrategy(FlankingStrategy.SURROUND_START, 10, 20),
    noFlip: true,
  };
  expect(plotRegions(set, genome)?.[1]).toMatchObject({
    name: "right", strand: "-", locus: { chr: "chr1", start: 975, end: 1000 },
  });
});

it("rejects missing regions without silently dropping a plot label", () => {
  const outside = new Feature("missing", new ChromosomeInterval("chr2", 0, 120));
  expect(plotRegions({ features: [...features, outside], flankingStrategy }, genome)).toBeUndefined();
  expect(plotRegions({ features: [], flankingStrategy }, genome)).toBeUndefined();
  expect(plotRegions(undefined, genome)).toBeUndefined();
});

it("keeps one row per input interval, including empty rows and zero bigWig scores", async () => {
  const bigwig = { ...track, type: "bigwig" };
  expect(isPlotTrack(bigwig)).toBe(true);
  const rows = await readPlotTrack(features, bigwig, async ({ nav, trackModel }) => {
    expect(trackModel).toBe(bigwig);
    expect(nav).toHaveLength(1);
    const { chr, start, end } = nav[0];
    return [{ chr, data: start === 5 ? [{ start, end, score: 0 }] : [] }];
  });
  expect(rows).toMatchObject([
    [{ name: "", value: 0, locus: { chr: "chr1", start: 5, end: 105 } }],
    [],
  ]);
});

it("reads bedGraph chromosome and signed signal from the record", async () => {
  const bedgraph = { ...track, type: "bedgraph" };
  expect(isPlotTrack(bedgraph)).toBe(true);
  expect(isPlotTrack(track)).toBe(false);
  const rows = await readPlotTrack(features.slice(0, 1), bedgraph, async () => [
    { chr: "chr1", data: [{ chr: "1", start: 10, end: 30, 3: "-1.25" }] },
  ]);
  expect(rows).toMatchObject([[{ name: "", value: -1.25, locus: { chr: "1", start: 10, end: 30 } }]]);
});

it("reads a local file once and keeps an empty interval in the correct slot", async () => {
  const local = { ...track, type: "bedgraph", fileObj: new File([], "example.bedGraph"), isText: true };
  let calls = 0;
  const results = await readPlotTrack(features, local, async ({ nav }) => {
    calls++;
    expect(nav.map(interval => interval.start)).toEqual([5, 900]);
    return [{ chr: "chr1", data: [] }, { chr: "chr1", data: [{ start: 902, end: 904, 3: "7.25" }] }];
  });
  expect(calls).toBe(1);
  expect(results).toMatchObject([[], [{ value: 7.25 }]]);
  await expect(readPlotTrack(features, local, async () => [])).rejects.toThrow(/interval/);
});

it("excludes neighboring text records and keeps the full overlap at either boundary", async () => {
  const local = { ...track, type: "bedgraph", fileObj: new File([], "example.bedGraph"), isText: true };
  const data = [[0, 5], [3, 8], [100, 110], [105, 111]].map(([start, end]) => ({ start, end, 3: "1" }));
  const rows = await readPlotTrack(features, local, async () => [
    { chr: "chr1", data }, { chr: "chr1", data },
  ]);
  expect(rows).toMatchObject([[
    { locus: { start: 3, end: 8 } }, { locus: { start: 100, end: 110 } },
  ], []]);
});

it("preserves display chromosomes and distinguishes blank scores from measured zeros in full reads", async () => {
  const rows = await readPlotTrack(features, track, async ({ nav, fullResolution }) => {
    expect(fullResolution).toBe(true);
    expect(nav.map(l => l.start)).toEqual([5, 900]);
    return [
      { chr: "chr1", data: [
        { chr: "1", start: 0, end: 5, 3: "1" },
        { chr: "1", start: 5, end: 20, 3: "  " },
        { chr: "1", start: 20, end: 30, 3: "0" },
        { chr: "1", start: 105, end: 106, 3: "2" },
      ] },
      { chr: "chr1", data: [] },
    ];
  }, true);
  expect(rows).toMatchObject([[
    { locus: { chr: "chr1", start: 5, end: 20 }, value: NaN },
    { locus: { chr: "chr1", start: 20, end: 30 }, value: 0 },
  ], []]);
});

it("refuses zoomed bigWig summaries or missing groups for a full-resolution plot", async () => {
  await expect(readPlotTrack(features.slice(0, 1), track, async () => [
    { chr: "chr1", data: [{ start: 10, end: 30, summary: true, score: 1 }] },
  ], true)).rejects.toThrow(/zoom summaries/);
  await expect(readPlotTrack(features, track, async () => [], true)).rejects.toThrow(/interval/);
});

it("keeps each record once per window across full-read batches and reuses the local index", async () => {
  const local = { ...track, type: "bigwig", fileObj: new File([], "track.bw") };
  const long = new Feature("long", new ChromosomeInterval("chr1", 5, 500_100));
  const records = [
    { start: 4, end: 500_005, score: 1 },
    { start: 500_005, end: 500_110, score: 2 },
  ];
  const reloads: boolean[] = [];
  const rows = await readPlotTrack([long, features[0]], local, async ({ nav, reload }) => {
    reloads.push(!!reload);
    return nav.map(({ chr, start, end }) => ({
      chr, data: records.filter(r => r.start < end && r.end >= start),
    }));
  }, true);
  expect(reloads).toEqual([true, false, false]);
  expect(rows.map(row => row.map(r => r.value))).toEqual([[1, 2], [1]]);
});

it("stops the next batch when a plot is closed during a sparse read", async () => {
  const controller = new AbortController();
  const long = new Feature("long", new ChromosomeInterval("chr1", 0, 3_000_000));
  let reads = 0;
  await expect(readPlotTrack([long], track, async () => {
    reads++;
    controller.abort();
    return [{ chr: "chr1", data: [] }];
  }, true, controller.signal)).rejects.toMatchObject({ name: "AbortError" });
  expect(reads).toBe(1);
});
