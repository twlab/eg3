import { needsFullBrowser } from "../lib/browserFeatures";
import DisplayedRegionModel from "../models/DisplayedRegionModel";
import type { GenomeConfig } from "../models/genomes/GenomeConfig";
import { TrackModel } from "../models/TrackModel";
import type { ITrackModel } from "../types/track-container";
import { fetchGenomicData } from "../getRemoteData/fetchFunctions";
import { trackFetchMessage } from "../getRemoteData/trackFetchError";

export interface TracksProps extends Partial<Omit<ITrackModel, "tracks">> {
  type: string;
  tracks?: TracksProps[];
  showOnHubLoad?: boolean;
}

export function viewerRegion(config: GenomeConfig, region: string) {
  try {
    const range = config.navContext.parse(region);
    if (range && range.start < range.end) {
      return new DisplayedRegionModel(config.navContext, range.start, range.end);
    }
  } catch {
    // An unknown chromosome or reversed interval is an invalid region.
  }
  return null;
}

export function viewerModel(
  track: TracksProps,
  index: number,
  id: string,
  defaults: object,
) {
  const type = track.type.toLowerCase();
  const model = new TrackModel({
    ...track,
    id,
    type,
    name: track.name || (type === "ruler" ? "ruler" : `track ${index + 1}`),
    options: { ...defaults, ...track.options, packageVersion: true },
  });
  model.tracks?.forEach((child, i) => { child.id = id + "-subtrack-" + i; });
  return model;
}

export interface ViewerRequest {
  region: DisplayedRegionModel;
  model: TrackModel;
  genomeName: string;
  width: number;
  reload: boolean;
}

export interface ViewerResult {
  request: ViewerRequest;
  records: any[];
  error?: string;
}

async function readTrack(request: ViewerRequest) {
  const { model, region, genomeName, width, reload } = request;
  if (model.type === "genomealign" || model.type === "g3d" || needsFullBrowser(model.type)) {
    return { error: "This track needs the full browser.", records: [] };
  }
  // Use the shared loader once, including its indexed BAM and Hi-C readers.
  // Derive loci from the parsed region so sequence IDs and clipped bounds
  // match the ruler, including for custom genomes.
  const [data] = await fetchGenomicData([{
    primaryGenName: genomeName,
    bpRegionSize: region.getWidth(),
    windowWidth: width,
    genomicLoci: region.getGenomeIntervals(),
    trackModelArr: [model],
    visData: { visRegion: region },
    reload,
  }]);
  const [track] = data.fetchResults;
  return { records: track.result, error: track.errorType };
}

/** Unsubscribe on prop changes and unmount. Shared readers can finish later. */
export function watchViewerTrack(
  request: ViewerRequest,
  publish: (value: ViewerResult) => void,
) {
  let active = true;
  // StrictMode may immediately clean up and restart the effect.
  queueMicrotask(async () => {
    if (!active) return;
    let result;
    try {
      result = await readTrack(request);
    } catch (error) {
      result = { records: [], error: trackFetchMessage(error, "Could not load track data") };
    }
    if (active) publish({ request, ...result });
  });
  return () => { active = false; };
}
