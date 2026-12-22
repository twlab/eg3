import { BigWig } from "@gmod/bbi";
import { originalBigWigRecords } from "./readerRequest";
import { RemoteFile } from "generic-filehandle2";
import { hprcContig, isHprcTrack } from "./hprcContig";
import { chromAlias } from "./fetchFunctions";

// Build a bbi reader with an explicit HTTP cache mode. bbi reads bigwig/bigbed
// files with byte-range requests; `cache` controls how those interact with the
// browser's disk cache.
function makeBigWig(url: string, cache: RequestCache = "default"): BigWig {
  return new BigWig({
    filehandle: new RemoteFile(url, { overrides: { cache } }),
  });
}

/**
 * Reads and gets data from bigwig or bigbed files hosted remotely using @gmod/bbi library
 *
 * @author Daofeng Li
 */
class BigSourceWorkerGmod {
  url: string;
  bw: BigWig;
  private chromNamingCache: boolean | null = null;

  /**
   *
   * @param {string} url - the URL from which to fetch data
   */
  constructor(url, private readonly cache: RequestCache = "default") {
    this.url = url;
    // Default cache mode: reuse the browser's HTTP cache to avoid refetching.
    this.bw = makeBigWig(url, cache);
    this.chromNamingCache = null;
  }

  // Retry a failed cached read directly, with a fresh reader for this call.
  private async readWithCacheRetry<T>(
    read: (reader: BigWig) => Promise<T>,
  ): Promise<T> {
    try {
      return await read(this.bw);
    } catch (error) {
      if (this.cache === "reload") throw error;
      return read(makeBigWig(this.url, "reload"));
    }
  }

  async detectChromosomeNaming(): Promise<boolean | null> {
    if (this.chromNamingCache !== null) {
      return this.chromNamingCache;
    }
    try {
      const naming = await this.readWithCacheRetry(async (bw) => {
        const header = await bw.getHeader();
        const firstChrom = Object.keys(header.refsByName || {})[0];
        if (!firstChrom) {
          return false;
        }
        return (
          !chromAlias[firstChrom] &&
          Object.values(chromAlias).some((aliases) => aliases.has(firstChrom))
        );
      });
      this.chromNamingCache = naming;
      return naming;
    } catch (error) {
      console.error(
        "Error detecting chromosome naming. Check URL and file format.",
      );
      return null;
    }
  }

  /**
   * Gets BigWig or BigBed features inside the requested locations.
   *
   * @param {ChromosomeInterval[]} loci - locations for which to fetch data
   * @param {number} [basesPerPixel] - used to determine fetch resolution
   * @return {Promise<DASFeature[]>} a Promise for the data
   * @override
   */
  async getData(loci, basesPerPixel, options, fullResolution = false) {
    const request = fullResolution ? originalBigWigRecords : undefined;
    const hprc = isHprcTrack(this.url, "bigwig");
    const isEnsembl = !hprc && (options.ensemblStyle ?? (await this.detectChromosomeNaming()));

    const dataForEachLocus = await this.readWithCacheRetry(async (bw) => {
      const refs = hprc ? (await bw.getHeader()).refsByName : null;
      return Promise.all(
        loci.map((locus) => {
          if (refs) {
            const name = hprcContig(locus.chr, refs);
            return name ? bw.getFeatures(name, locus.start, locus.end, request) : [];
          }
          let chrom = isEnsembl ? locus.chr.replace("chr", "") : locus.chr;
          if (chrom === "M") {
            chrom = "MT";
          }
          return bw.getFeatures(chrom, locus.start, locus.end, request);
        }),
      );
    });

    // Return one group per locus carrying the locus chr once, instead of
    // stamping chr onto every feature. The chr is reattached when formatting.
    return loci.map((locus, index) => ({
      chr: locus.chr,
      data: dataForEachLocus[index],
    }));
  }
}

export default BigSourceWorkerGmod;
