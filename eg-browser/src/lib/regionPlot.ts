import type { Feature, Genome, IChromosomeInterval, ITrackModel, RegionSet } from "wuepgg3-track";
import ChromosomeInterval from "wuepgg3-track/src/models/ChromosomeInterval";
import { NumericalFeature } from "wuepgg3-track/src/models/Feature";

export function isPlotTrack(track: ITrackModel | undefined): track is ITrackModel & { type: "bigwig" | "bedgraph" } {
  return track?.type === "bigwig" || track?.type === "bedgraph";
}

export function plotRegions(
  set: Pick<RegionSet, "features" | "flankingStrategy"> | undefined,
  genome: Genome | null,
) {
  if (!set?.features.length || !genome) return;
  const regions = set.features.map(feature =>
    set.flankingStrategy.makeFlankedFeature(feature, genome),
  );
  // A missing interval must not shift the labels or pair two different regions.
  if (regions.every(region => region !== null)) return regions;
}

interface SignalRecord {
  start: number;
  end: number;
  chr?: string;
  score?: number;
  summary?: boolean;
  3?: number | string;
}

type SignalReader = (request: {
  nav: IChromosomeInterval[];
  trackModel: ITrackModel;
  fullResolution?: boolean;
  reload?: boolean;
}) => Promise<{ chr: string; data?: SignalRecord[] }[]>;

export class PlotReadError extends Error {}

// Limit simultaneous requests and peak decoded data for dense, per-base
// signals. Split long windows without changing the original input records.
const maxBatchBases = 250_000;
const maxBatchRegions = 32;
const maxRecords = 1_000_000;

export async function readFullSignal(
  loci: IChromosomeInterval[], trackModel: ITrackModel, read: SignalReader,
  signal?: AbortSignal, budget = maxRecords,
) {
  const rows = loci.map(() => [] as NumericalFeature[]);
  let count = 0;
  let batch: { locus: IChromosomeInterval; row: number }[] = [];
  let bases = 0;
  let reload = trackModel.fileObj instanceof File;

  async function flush() {
    signal?.throwIfAborted();
    const groups = await read({ nav: batch.map(part => part.locus), trackModel, fullResolution: true, reload });
    signal?.throwIfAborted();
    // Start each local plot with the current file, then reuse its index.
    reload = false;
    if (groups.length !== batch.length) throw new Error("Missing signal intervals.");
    for (const [i, { locus, row }] of batch.entries()) {
      const group = groups[i];
      // Readers return groups in query order with the display chromosome.
      // Individual bedGraph rows may still carry the file's alias (e.g. 1).
      if (group.chr !== locus.chr || !group.data) throw new Error("Missing signal interval.");
      for (const record of group.data) {
        if (record.summary) throw new PlotReadError("The track returned zoom summaries instead of original values.");
        if (record.start >= locus.end || record.end <= locus.start) continue;
        // A record spanning a split is returned on both sides. Keep it
        // only in the first part it touches, including a left overhang.
        if (locus.start !== loci[row].start && record.start < locus.start) continue;
        if (++count > budget) {
          throw new PlotReadError("The selection exceeds 1,000,000 records. Choose fewer or shorter regions.");
        }
        const interval = new ChromosomeInterval(locus.chr, record.start, record.end);
        const score = record.score ?? record[3];
        const value = typeof score === "number" ? score : score?.trim() ? Number(score) : NaN;
        rows[row].push(new NumericalFeature("", interval).withValue(value));
      }
    }
    batch = [];
    bases = 0;
  }

  for (const [row, { chr, start, end }] of loci.entries()) {
    for (let left = start; left < end; left += maxBatchBases) {
      const right = Math.min(left + maxBatchBases, end);
      if (batch.length === maxBatchRegions || bases + (right - left) > maxBatchBases) await flush();
      batch.push({ locus: { chr, start: left, end: right }, row });
      bases += right - left;
    }
  }
  if (batch.length) await flush();
  return rows;
}

export async function readPlotTrack(
  regions: Feature[],
  trackModel: ITrackModel,
  read: SignalReader,
  fullResolution = false,
  signal?: AbortSignal,
) {
  const loci = regions.map(({ locus: { chr, start, end } }) => ({ chr, start, end }));
  if (fullResolution) return readFullSignal(loci, trackModel, read, signal);
  // Local readers return a group per interval, including empty ones. Send the
  // entire set together so a plain-text file is indexed only once.
  const results = trackModel.fileObj instanceof File
    ? (await read({ nav: loci, trackModel })).map(group => [group])
    : await Promise.all(loci.map(locus => read({ nav: [locus], trackModel })));
  if (results.length !== regions.length) throw new Error("Missing signal intervals.");
  // bigWig groups carry the chromosome and numeric scores. bedGraph records
  // carry their own chromosome and a text value in the fourth column.
  // A text index can return a whole storage bin. Keep overlapping records
  // in full, excluding both neighbors that just touch a query boundary.
  return results.map((groups, i) => groups.flatMap(group =>
    (group.data ?? []).filter(record =>
      record.start < loci[i].end && record.end > loci[i].start,
    ).map(record => {
      const locus = new ChromosomeInterval(record.chr ?? group.chr, record.start, record.end);
      const value = record.score !== undefined ? record.score : record[3];
      return new NumericalFeature("", locus).withValue(Number(value));
    }),
  ));
}

export async function readPlotSignal(
  regions: Feature[], track: ITrackModel & { type: "bigwig" | "bedgraph" },
  fullResolution = false,
  signal?: AbortSignal,
) {
  if (track.fileObj instanceof File) {
    const { localFetchTypeMap, textFetchTypeMap } = await import("wuepgg3-track/src/getLocalData/localFetchTypeMap");
    return readPlotTrack(regions, track, (track.isText ? textFetchTypeMap : localFetchTypeMap)[track.type], fullResolution, signal);
  }
  const { fetchTypeMap } = await import("wuepgg3-track/src/getRemoteData/fetchTypeMap");
  return readPlotTrack(regions, track, fetchTypeMap[track.type], fullResolution, signal);
}
