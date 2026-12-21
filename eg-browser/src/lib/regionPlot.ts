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
  const results = await Promise.all(regions.map(({ locus: { chr, start, end } }) =>
    read({ nav: [{ chr, start, end }], trackModel }),
  ));
  // bigWig groups carry the chromosome and numeric scores. bedGraph records
  // carry their own chromosome and a text value in the fourth column.
  return results.map(groups => groups.flatMap(group =>
    (group.data ?? []).map(record => {
      const locus = new ChromosomeInterval(record.chr ?? group.chr, record.start, record.end);
      const value = record.score !== undefined ? record.score : record[3];
      return new NumericalFeature("", locus).withValue(Number(value));
    }),
  ));
}
