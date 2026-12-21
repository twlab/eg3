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
  3?: string;
}

type SignalReader = (request: {
  nav: IChromosomeInterval[];
  trackModel: ITrackModel;
}) => Promise<{ chr: string; data?: SignalRecord[] }[]>;

export async function readPlotTrack(
  regions: Feature[],
  trackModel: ITrackModel,
  read: SignalReader,
) {
  const loci = regions.map(({ locus: { chr, start, end } }) => ({ chr, start, end }));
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
) {
  if (track.fileObj instanceof File) {
    const { localFetchTypeMap, textFetchTypeMap } = await import("wuepgg3-track/src/getLocalData/localFetchTypeMap");
    return readPlotTrack(regions, track, (track.isText ? textFetchTypeMap : localFetchTypeMap)[track.type]);
  }
  const { fetchTypeMap } = await import("wuepgg3-track/src/getRemoteData/fetchTypeMap");
  return readPlotTrack(regions, track, fetchTypeMap[track.type]);
}
