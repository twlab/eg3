import { referenceGenome } from "../geneSearch/referenceGenome";
import TabixSource from "./tabixSource";
import { fetchFourDnBoundaries, isFourDnBoundaryUrl } from "./fourDnBoundaries";
import BigSourceWorkerGmod from "./BigSourceWorkerGmod";
import BamSource from "./BamSource";
import BigSourceWorker from "./BigSourceWorker";
import BigBedFeatureSource from "./BigBedFeatureSource";
import { ZOOM_REQUIRED } from "./trackFetchError";
import { mainThreadReaders } from "./mainThreadReaders";
import { resolveTrackUrl, withTimeout } from "./readerRequest";

const apiConfigMap = { WashU: "https://lambda.epigenomegateway.org/v3" };

// Track types grouped by the data source they fetch through. A type only needs
// to appear in one set; getRemoteData uses these to pick the fetch strategy.
const BED_OR_TABIX = new Set([
  "bed",
  "bedcolor",
  "hammock",
  "pairwise",
  "snv",
  "snv2",
  "omero4dn",
  "omeroidr",
  "bedgraph",
  "qbed",
  "dbedgraph",
  "modbed",
  "refbed",
  "matplot",
  "categorical",
  "longrange",
  "longrangecolor",
  "methylc",
  "genomealign",
]);
const BIG = new Set(["boxplot", "bigwig", "dynseq", "biginteract"]);
const BIGBED = new Set(["bigbed", "bigbedcolor", "biggenepred", "rgbpeak"]);
const JASPAR = new Set(["jaspar"]);
const REPEATMASKER = new Set(["repeatmasker"]);
const RMSKV2 = new Set(["rmskv2"]);
const BAM = new Set(["bam"]);
const GENE_ANNOTATION = new Set(["geneannotation"]);
const SNP = new Set(["snp"]);

const WORKER_TYPES = [
  ...BED_OR_TABIX,
  ...BIG,
  ...BIGBED,
  ...JASPAR,
  ...REPEATMASKER,
  ...RMSKV2,
  ...BAM,
  ...GENE_ANNOTATION,
  ...SNP,
];

const cachedFetchInstance: { [key: string]: any } = {};
// GMOD reads the entire contig tree on first use. Keep a few warm
// readers per worker so panning across a large assembly stays responsive.
const recentBigBedFeatures = new Set<string>();

export const workerFetchTypeMap: { [key: string]: any } = WORKER_TYPES.reduce(
  (map, type) => {
    map[type] = (regionData: any) => getRemoteData(regionData);
    return map;
  },
  {} as { [key: string]: any },
);

// The public API also works outside TrackManager, including the embedded viewer.
export const fetchTypeMap: typeof workerFetchTypeMap = {
  ...workerFetchTypeMap,
  ...mainThreadReaders,
};

async function refGeneFetch(regionData: any) {
  let genomeName;
  let apiConfigPrefix;

  const trackModel = regionData.trackModel;
  if (trackModel["apiConfig"] && trackModel["apiConfig"]["genome"]) {
    genomeName = trackModel["apiConfig"]["genome"];
  } else {
    genomeName = referenceGenome(regionData.genomeName);
  }

  if (
    trackModel["apiConfig"] &&
    trackModel["apiConfig"]["format"] in apiConfigMap
  ) {
    apiConfigPrefix = apiConfigMap[`${trackModel["apiConfig"]["format"]}`];
  } else {
    apiConfigPrefix = apiConfigMap.WashU;
  }

  try {
    const fetchPromises = regionData.nav.map(async (region: any) => {
      const url = `${apiConfigPrefix}/${genomeName}/genes/${regionData.name}/queryRegion?chr=${region.chr}&start=${region.start}&end=${region.end}`;

      try {
        const genRefResponse = await fetch(url, {
          method: "GET",
          mode: "cors",
          cache: regionData.reload ? "reload" : "default",
          credentials: "omit",
        });

        if (!genRefResponse.ok) {
          throw new Error(`HTTP error! status: ${genRefResponse.status}`);
        }

        return genRefResponse.json();
      } catch (error) {
        console.error(
          `Error fetching data for region ${region.chr}:${region.start}-${region.end}:`,
          error,
        );
        throw error;
      }
    });

    const results = await Promise.all(fetchPromises);
    return regionData.nav.map((locus, index) => ({
      chr: locus.chr,
      locus: locus,
      data: results[index],
    }));
  } catch (error) {
    console.error("Error in refGeneFetch:", error);
    throw error;
  }
}

async function snpFetch(regionData: any) {
  const SNP_REGION_API: { [key: string]: any } = {
    hg19: "https://grch37.rest.ensembl.org/overlap/region/human",
    hg38: "https://rest.ensembl.org/overlap/region/human",
  };

  const api =
    regionData.genomeName in SNP_REGION_API
      ? SNP_REGION_API[`${regionData.genomeName}`]
      : null;

  if (!api) {
    return [];
  }

  const headers = {
    "Content-Type": "application/json",
  };

  try {
    const fetchPromises = regionData.nav.map(async (region: any) => {
      if (region.end - region.start > 30000) {
        throw new Error(ZOOM_REQUIRED);
      }

      const url = `${api}/${region.chr.substr(3)}:${region.start}-${
        region.end
      }?content-type=application%2Fjson&feature=variation`;

      try {
        const response = await fetch(url, {
          headers,
          mode: "cors",
          cache: regionData.reload ? "reload" : "default",
        });

        if (!response.ok) {
          throw new Error(`HTTP error! status: ${response.status}`);
        }

        return response.json();
      } catch (error) {
        if (region.end - region.start > 30000) {
          throw new Error(ZOOM_REQUIRED);
        } else {
          console.error(
            `Error fetching SNP data for region ${region.chr}:${region.start}-${region.end}: `,
            error,
          );
          throw error;
        }
      }
    });

    const results = await Promise.all(fetchPromises);
    // Normalize the Ensembl API shape to placeable raw records: browser chr
    // and 0-based start (the Snp model used `chr${seq_region_name}` and
    // start-1). Rendered straight from these via the getFeature* accessors.
    return results.flat().map((record: any) => ({
      ...record,
      chr: `chr${record.seq_region_name}`,
      start: record.start - 1,
    }));
  } catch (error) {
    console.error("Error in snpFetch:", error);
    throw error;
  }
}

// Build (or reuse) the data source instance for a track type.
function createFetchInstance(type: string, url: string, indexUrl: any, reload: boolean) {
  const cache = reload ? "reload" : "default";
  if (BED_OR_TABIX.has(type)) return new TabixSource(url, indexUrl, undefined, cache, type);
  if (type === "biggenepred" || type === "rgbpeak") return new BigBedFeatureSource(url, type, cache);
  if (BIGBED.has(type)) return new BigSourceWorker(url, cache);
  if (BIG.has(type)) return new BigSourceWorkerGmod(url, cache);
  if (REPEATMASKER.has(type)) return new BigSourceWorker(url, cache);
  if (RMSKV2.has(type)) return new BigSourceWorkerGmod(url, cache);
  if (JASPAR.has(type)) return new BigSourceWorkerGmod(url, cache);
  if (BAM.has(type)) return new BamSource(url, cache, indexUrl);
  throw new Error(`Unsupported track type: ${type}. `);
}

// Reuse the index across batches of one analysis, independently of the
// display cache and Reload track. Dropping this reader releases its sources.
export function createSignalReader() {
  const sources: typeof cachedFetchInstance = {};
  return (request: any) => withTimeout(fetchFromSource(request, sources), 90_000);
}

async function fetchFromSource(regionData: any, sources = cachedFetchInstance) {
  const { type, indexUrl: indexPath } = regionData.trackModel;
  const indexUrl = indexPath ? resolveTrackUrl(indexPath) : null;
  const url = resolveTrackUrl(regionData.trackModel.url);

  if (type === "bed" && !indexUrl && regionData.trackModel.options?.unindexedBed === true &&
      isFourDnBoundaryUrl(url)) {
    return fetchFourDnBoundaries(url, regionData.nav, regionData.reload);
  }

  // A shared data URL may have different explicit indexes or readers.
  const key = JSON.stringify([type, url, indexUrl]);
  // A reader can itself be waiting on a stalled header or index request.
  if (regionData.reload || !sources[key]) {
    sources[key] = createFetchInstance(type, url, indexUrl, regionData.reload);
  }
  const fetchInstance = sources[key];
  if (fetchInstance instanceof BigBedFeatureSource) recentBigBedFeatures.delete(key);

  try {
    if (!fetchInstance) {
      return;
    }
    const options = {
      ...regionData.trackModel.options,
      trackType: regionData.trackModel.type,
    };
    if (JASPAR.has(type) && regionData.basesPerPixel > 2) {
      throw new Error(ZOOM_REQUIRED);
    }
    if (
      (REPEATMASKER.has(type) || RMSKV2.has(type)) &&
      regionData.basesPerPixel > 1000
    ) {
      throw new Error(ZOOM_REQUIRED);
    }
    return await fetchInstance.getData(regionData.nav, regionData.basesPerPixel, options, regionData.fullResolution);
  } catch (error) {
    if (sources[key] === fetchInstance) delete sources[key];
    throw error;
  } finally {
    // A late completion must never evict a replacement opened by Reload track.
    if (sources === cachedFetchInstance && sources[key] === fetchInstance) {
      if (fetchInstance instanceof BigBedFeatureSource && !regionData.reload) {
        recentBigBedFeatures.add(key);
        if (recentBigBedFeatures.size > 4) {
          const oldest = recentBigBedFeatures.values().next().value!;
          recentBigBedFeatures.delete(oldest);
          delete cachedFetchInstance[oldest];
        }
      } else {
        delete sources[key];
      }
    }
  }
}

function getRemoteData(regionData: any) {
  const type = regionData.trackModel.type;

  let dataPromise: Promise<any>;
  if (GENE_ANNOTATION.has(type)) {
    dataPromise = refGeneFetch(regionData);
  } else if (SNP.has(type)) {
    dataPromise = snpFetch(regionData);
  } else {
    dataPromise = fetchFromSource(regionData);
  }

  return withTimeout(dataPromise, 90_000);
}

export default fetchTypeMap;
