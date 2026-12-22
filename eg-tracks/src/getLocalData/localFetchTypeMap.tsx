import LocalBigSourceGmod from "./LocalBigSourceGmod";
import LocalTabixSource from "./localTabixSource";
import BedTextSource from "./BedTextSource";
import LongrangeAndreaTextSource from "./LongrangeAndreaTextSource";
import LocalBigSource from "./LocalBigSource";
import BigBedFeatureSource from "../getRemoteData/BigBedFeatureSource";
import { mainThreadReaders } from "../getRemoteData/mainThreadReaders";
import { withTimeout } from "../getRemoteData/readerRequest";

// Track types grouped by the data source they fetch through. A type only needs
// to appear in one set; fetchLocalSource uses these to pick the fetch strategy.
const BED_OR_TABIX = new Set([
  "bed",
  "bedcolor",
  "hammock",
  "pairwise",
  "snv",
  "snv2",
  "omero4dn",
  "bedgraph",
  "qbed",
  "refbed",
  "matplot",
  "categorical",
  "longrange",
  "longrangecolor",
  "methylc",
]);
const BIG = new Set(["bigwig", "dynseq", "biginteract"]);
const BIGBED = new Set(["bigbed", "biggenepred", "rgbpeak"]);
const LOCAL_TYPES = [...BED_OR_TABIX, ...BIG, ...BIGBED];

// Track types served from an in-browser text blob via getTextData.
const TEXT_TYPES = [
  "bed",
  "bedcolor",
  "bedgraph",
  "qbed",
  "refbed",
  "longrange",
  "longrangecolor",
];

const cachedLocalFetchInstance: { [key: string]: any } = {};

// Embedded rows own their unique reader IDs. Once a row is removed or
// replaced, its Tabix reader must no longer retain the project's Files.
export function releaseLocalReader(id: string | number) {
  delete cachedLocalFetchInstance[id];
}

export const workerLocalFetchTypeMap: { [key: string]: any } = LOCAL_TYPES.reduce(
  (map, type) => {
    map[type] = (regionData: any) => withTimeout(fetchLocalSource(regionData), 30_000);
    return map;
  },
  {} as { [key: string]: any },
);

export const localFetchTypeMap: typeof workerLocalFetchTypeMap = {
  ...workerLocalFetchTypeMap,
  ...mainThreadReaders,
};

export const textFetchTypeMap: { [key: string]: any } = TEXT_TYPES.reduce(
  (map, type) => {
    map[type] = (regionData: any) =>
      withTimeout(getTextData(regionData), 30_000);
    return map;
  },
  {} as { [key: string]: any },
);

async function getTextData(regionData: any) {
  if (regionData.reload || !(regionData.trackModel.id in cachedLocalFetchInstance)) {
    if (
      regionData.trackModel.type === "longrange" &&
      regionData.trackModel.textConfig.subType === "AndreaGillespie"
    ) {
      cachedLocalFetchInstance[`${regionData.trackModel.id}`] =
        new LongrangeAndreaTextSource({
          blob: regionData.trackModel.fileObj,
          textConfig: regionData.trackModel.textConfig,
          url: "",
        });
    } else {
      cachedLocalFetchInstance[`${regionData.trackModel.id}`] =
        new BedTextSource({
          blob: regionData.trackModel.fileObj,
          textConfig: regionData.trackModel.textConfig,
          url: "",
          type: regionData.trackModel.type,
        });
    }
  }

  let fetchInstance = cachedLocalFetchInstance[`${regionData.trackModel.id}`];

  return await fetchInstance.getData(
    regionData.nav,
    regionData.fullResolution ? regionData.trackModel.options : undefined,
  );
}

async function fetchLocalSource(regionData: any) {
  const type = regionData.trackModel.type;

  if (regionData.reload || !(regionData.trackModel.id in cachedLocalFetchInstance)) {
    if (type === "biggenepred" || type === "rgbpeak") {
      cachedLocalFetchInstance[`${regionData.trackModel.id}`] =
        new BigBedFeatureSource(regionData.trackModel.fileObj, type);
    } else if (BIGBED.has(type)) {
      cachedLocalFetchInstance[`${regionData.trackModel.id}`] =
        new LocalBigSource(regionData.trackModel.fileObj);
    } else if (BIG.has(type)) {
      cachedLocalFetchInstance[`${regionData.trackModel.id}`] =
        new LocalBigSourceGmod(regionData.trackModel.fileObj);
    } else if (BED_OR_TABIX.has(type)) {
      cachedLocalFetchInstance[`${regionData.trackModel.id}`] =
        new LocalTabixSource(regionData.trackModel);
    }
  }

  let fetchInstance = cachedLocalFetchInstance[`${regionData.trackModel.id}`];

  if (BIGBED.has(type)) {
    return await fetchInstance.getData(
      regionData.nav,
      regionData.basesPerPixel,
      regionData.trackModel.options,
    );
  }

  return await fetchInstance.getData(
    regionData.nav,
    regionData.trackModel.options,
    regionData.fullResolution,
  );
}
