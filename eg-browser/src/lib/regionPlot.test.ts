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
