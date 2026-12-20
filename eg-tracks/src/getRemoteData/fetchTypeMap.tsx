import { referenceGenome } from "../geneSearch/referenceGenome";
import TabixSource from "./tabixSource";
import { fetchFourDnBoundaries, isFourDnBoundaryUrl } from "./fourDnBoundaries";
import BigSourceWorkerGmod from "./BigSourceWorkerGmod";
import VcfSource from "./VcfSource";
import { HicSource } from "./hicSource";
import BamSource from "./BamSource";
import Feature from "../models/Feature";
import ChromosomeInterval from "../models/ChromosomeInterval";
import NavigationContext from "../models/NavigationContext";
import DisplayedRegionModel from "../models/DisplayedRegionModel";
import BigSourceWorker from "./BigSourceWorker";
import BigBedFeatureSource from "./BigBedFeatureSource";
import { ZOOM_REQUIRED } from "./trackFetchError";
function objToInstanceAlign(alignment: { [key: string]: any }) {
  let visRegionFeatures: Feature[] = [];

  for (let feature of alignment._navContext._features) {
    let newChr = new ChromosomeInterval(
      feature.locus.chr,
      feature.locus.start,
      feature.locus.end,
    );
    visRegionFeatures.push(new Feature(feature.name, newChr));
  }

  let visRegionNavContext = new NavigationContext(
    alignment._navContext._name,
    visRegionFeatures,
  );

  let visRegion = new DisplayedRegionModel(
    visRegionNavContext,
    alignment._startBase,
    alignment._endBase,
  );
  return visRegion;
}
const apiConfigMap = { WashU: "https://lambda.epigenomegateway.org/v3" };

// How long any single fetch is allowed to run before we give up. Hic-based
// tracks are heavier, so they get a longer budget than everything else.
const DEFAULT_TIMEOUT_MS = 90000;
const HIC_TIMEOUT_MS = 90000;
const LONG_TIMEOUT_TYPES = new Set(["hic", "dynamichic"]);

function timeoutForType(type: string) {
  return LONG_TIMEOUT_TYPES.has(type) ? HIC_TIMEOUT_MS : DEFAULT_TIMEOUT_MS;
}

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
const VCF = new Set(["vcf"]);
const HIC = new Set(["hic"]);
const BAM = new Set(["bam"]);
const GENE_ANNOTATION = new Set(["geneannotation"]);
const SNP = new Set(["snp"]);

// Every supported track type routes through getRemoteData; the strategy is
// derived from regionData.trackModel.type, so no second argument is needed.
const ALL_TYPES = [
  ...BED_OR_TABIX,
  ...BIG,
  ...BIGBED,
  ...JASPAR,
  ...REPEATMASKER,
  ...RMSKV2,
  ...VCF,
  ...HIC,
  ...BAM,
  ...GENE_ANNOTATION,
  ...SNP,
];

const cachedFetchInstance: { [key: string]: any } = {};
// GMOD reads the entire contig tree on first use. Keep a few warm
// readers per worker so panning across a large assembly stays responsive.
const recentBigBedFeatures = new Set<string>();

export const fetchTypeMap: { [key: string]: any } = ALL_TYPES.reduce(
  (map, type) => {
    map[type] = (regionData: any) => getRemoteData(regionData);
    return map;
  },
  {} as { [key: string]: any },
);

// Reject if the wrapped promise doesn't settle within `ms` milliseconds.
function withTimeout<T>(promise: Promise<T>, ms: number): Promise<T> {
  let timer: any;
  const timeout = new Promise<T>((_, reject) => {
    timer = setTimeout(
      () => reject(new Error(`Request timed out after ${ms / 1000} seconds. `)),
      ms,
    );
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}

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
  if (VCF.has(type)) return new VcfSource(url, indexUrl, cache);
  if (type === "biggenepred" || type === "rgbpeak") return new BigBedFeatureSource(url, type, cache);
  if (BIGBED.has(type)) return new BigSourceWorker(url, cache);
  if (BIG.has(type)) return new BigSourceWorkerGmod(url, cache);
  if (REPEATMASKER.has(type)) return new BigSourceWorker(url, cache);
  if (RMSKV2.has(type)) return new BigSourceWorkerGmod(url, cache);
  if (JASPAR.has(type)) return new BigSourceWorkerGmod(url, cache);
  if (HIC.has(type)) return new HicSource(url);
  if (BAM.has(type)) return new BamSource(url, cache, indexUrl);
  throw new Error(`Unsupported track type: ${type}. `);
}

// Inline workers run from a blob URL. They inherit the site's origin, but
// fetch cannot resolve a path like /browser/hg19/track.gz against blob:.
function resolveTrackUrl(url: string) {
  const origin = globalThis.location?.origin;
  return typeof url === "string" && url.startsWith("/") && origin && origin !== "null"
    ? new URL(url, origin).href
    : url;
}

async function fetchFromSource(regionData: any) {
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
  if (regionData.reload || !cachedFetchInstance[key]) {
    cachedFetchInstance[key] = createFetchInstance(type, url, indexUrl, regionData.reload);
  }
  const fetchInstance = cachedFetchInstance[key];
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
    if (HIC.has(type)) {
      const data = await fetchInstance.getData(
        objToInstanceAlign(regionData.visRegion),
        regionData.basesPerPixel,
        options,
      );
      return { data, fileInfos: fetchInstance.getFileInfo() };
    }
    return await fetchInstance.getData(regionData.nav, regionData.basesPerPixel, options);
  } catch (error) {
    if (cachedFetchInstance[key] === fetchInstance) delete cachedFetchInstance[key];
    throw error;
  } finally {
    // A late completion must never evict a replacement opened by Reload track.
    if (!HIC.has(type) && cachedFetchInstance[key] === fetchInstance) {
      if (fetchInstance instanceof BigBedFeatureSource && !regionData.reload) {
        recentBigBedFeatures.add(key);
        if (recentBigBedFeatures.size > 4) {
          const oldest = recentBigBedFeatures.values().next().value!;
          recentBigBedFeatures.delete(oldest);
          delete cachedFetchInstance[oldest];
        }
      } else {
        delete cachedFetchInstance[key];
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

  return withTimeout(dataPromise, timeoutForType(type));
}

export default fetchTypeMap;
