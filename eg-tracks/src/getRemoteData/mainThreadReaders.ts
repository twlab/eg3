import Feature from "../models/Feature";
import ChromosomeInterval, { type IChromosomeInterval } from "../models/ChromosomeInterval";
import NavigationContext from "../models/NavigationContext";
import DisplayedRegionModel from "../models/DisplayedRegionModel";
import type { HicSource } from "./hicSource";
import type VcfSource from "./VcfSource";
import { resolveTrackUrl, withTimeout } from "./readerRequest";

interface ReaderRequest {
  trackModel: {
    fileObj?: File;
    files?: File[];
    url: string;
    indexUrl?: string;
    options?: { ensemblStyle?: boolean; [key: string]: unknown };
  };
  basesPerPixel: number;
  reload?: boolean;
  nav: IChromosomeInterval[];
  visRegion: DisplayedRegionModel;
}

// A cloned DisplayedRegionModel can retain its prototype but lose the
// identity of the feature keys in NavigationContext. Rebuild both together.
function restoreRegion(alignment: DisplayedRegionModel) {
  const visRegionFeatures: Feature[] = [];
  for (const feature of alignment._navContext._features) {
    const newChr = new ChromosomeInterval(
      feature.locus.chr,
      feature.locus.start,
      feature.locus.end,
    );
    visRegionFeatures.push(new Feature(feature.name, newChr));
  }
  const visRegionNavContext = new NavigationContext(
    alignment._navContext._name,
    visRegionFeatures,
  );
  return new DisplayedRegionModel(
    visRegionNavContext,
    alignment._startBase,
    alignment._endBase,
  );
}

// Hi-C interactions and VCF variants need their prototypes on the main
// thread. Keep the imports here so inline workers never bundle either reader.
export const mainThreadReaders = {
  hic: (request: ReaderRequest) =>
    withTimeout(readHic(request), request.trackModel.fileObj ? 40_000 : 90_000),
  vcf: (request: ReaderRequest) =>
    withTimeout(readVcf(request), request.trackModel.fileObj ? 30_000 : 90_000),
};

type Track = { type: string; tracks?: Track[] };

export function needsMainThread(track: Track): boolean {
  return Object.prototype.hasOwnProperty.call(mainThreadReaders, track.type) ||
    track.type === "dynamichic" || (Array.isArray(track.tracks) && track.tracks.some(needsMainThread));
}

const hicUrls = new Map<string, HicSource>();
const hicFiles = new WeakMap<File, HicSource>();
const vcfFiles = new WeakMap<File, VcfSource>();

async function readHic(request: ReaderRequest) {
  const { fileObj, url } = request.trackModel;
  return fileObj
    ? readHicSource(request, hicFiles, fileObj)
    : readHicSource(request, hicUrls, resolveTrackUrl(url));
}

// Local files use weak keys so closing a track can release its data.
interface HicCache<Key> {
  get(key: Key): HicSource | undefined;
  set(key: Key, source: HicSource): void;
  delete(key: Key): void;
}

async function readHicSource<Key extends File | string>(
  { trackModel, reload, visRegion, basesPerPixel }: ReaderRequest,
  cache: HicCache<Key>,
  key: Key,
) {
  const { HicSource } = await import("./hicSource");
  let source = cache.get(key);
  if (reload || !source) {
    source = new HicSource(key);
    cache.set(key, source);
  }
  try {
    const data = await source.getData(restoreRegion(visRegion), basesPerPixel, trackModel.options);
    return { data, fileInfos: source.getFileInfo() };
  } catch (error) {
    if (cache.get(key) === source) cache.delete(key);
    throw error;
  }
}

// Only share a remote VCF reader while a request is pending. A later pan
// uses normal HTTP caching, and Reload must always open a fresh index.
const pendingVcfs = new Map<string, VcfSource>();

async function readVcf({ trackModel, reload, nav, basesPerPixel }: ReaderRequest) {
  const { default: VcfSource } = await import("./VcfSource");
  const { fileObj, files, options } = trackModel;
  if (fileObj) {
    if (!files || files.length !== 2) throw new Error("Select the VCF file and its .tbi index together.");
    let source = vcfFiles.get(fileObj);
    const pair = source?.url;
    if (reload || !source || !Array.isArray(pair) || files.some((file, i) => file !== pair[i])) {
      source = new VcfSource(files);
      vcfFiles.set(fileObj, source);
    }
    return source.getData(nav, basesPerPixel, options);
  }

  const url = resolveTrackUrl(trackModel.url);
  const indexUrl = trackModel.indexUrl ? resolveTrackUrl(trackModel.indexUrl) : null;
  const key = JSON.stringify([url, indexUrl]);
  let source = pendingVcfs.get(key);
  if (reload || !source) {
    source = new VcfSource(url, indexUrl, reload ? "reload" : "default");
    pendingVcfs.set(key, source);
  }
  try {
    return await source.getData(nav, basesPerPixel, options);
  } finally {
    if (pendingVcfs.get(key) === source) pendingVcfs.delete(key);
  }
}
