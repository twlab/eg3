import { TabixIndexedFile } from "@gmod/tabix";
import { RemoteFile } from "generic-filehandle";
import { chromAlias } from "./fetchFunctions";

import { ensureMaxListLength } from "../models/util";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";

interface TabixRecord extends IChromosomeInterval {
  n: number;
  [column: number]: string;
}

const CORS_PROXY = "https://epigenome.wustl.edu/cors";

function proxiedUrl(url: string): string {
  return `${CORS_PROXY}/${url.replace(/^https?:\/\//, "")}`;
}

/**
 * A DataSource that gets BedRecords from remote bed files.  Designed to run in webworker context.  Only indexed bed
 * files supported.
 *
 * @author Daofeng Li based on Silas's version
 */
class TabixSource {
  readonly url: string;
  readonly indexUrl: string;
  readonly dataLimit: number;
  tabix: TabixIndexedFile;
  private chromNamingCache: boolean | null = null;
  private usingProxy = false;

  /**
   * Prepares to fetch data from a bed file located at the input url.  Assumes the index is located at the same url,
   * plus a file extension of ".tbi".  This method will request and store the tabix index from this url immediately.
   *
   * @param {string} url - the url of the bed-like file to fetch.
   */
  constructor(
    url: string,
    indexUrl?: string | null,
    dataLimit = 100000,
    private readonly cache: RequestCache = "default",
  ) {
    this.url = url;
    this.indexUrl = indexUrl || url + ".tbi";
    this.dataLimit = dataLimit;
    // Default cache mode: reuse the browser's HTTP cache to avoid refetching.
    this.tabix = this.makeTabix(false, cache);
  }

  // Build a tabix reader with an explicit HTTP cache mode, optionally through
  // the CORS proxy. Range requests are how tabix seeks, so `cache` controls how
  // they interact with the browser's disk cache (see `runWithFallback`).
  makeTabix(useProxy = false, cache: RequestCache = "default") {
    const dataUrl = useProxy ? proxiedUrl(this.url) : this.url;
    const idxUrl = useProxy ? proxiedUrl(this.indexUrl) : this.indexUrl;
    return new TabixIndexedFile({
      filehandle: new RemoteFile(dataUrl, { overrides: { cache } }),
      tbiFilehandle: new RemoteFile(idxUrl, { overrides: { cache } }),
    });
  }

  /**
   * Runs a read against the preferred (cached) reader, escalating only on
   * failure: cached -> same-origin cache-bypass (recovers from Chromium's
   * intermittent net::ERR_CACHE_OPERATION_NOT_SUPPORTED without leaving our
   * origin, and does not stick) -> CORS proxy (committed, since CORS is a
   * persistent property of the URL). See BigSourceWorkerGmod for details.
   */
  async runWithFallback<T>(
    run: (tabix: TabixIndexedFile) => Promise<T>,
  ): Promise<T> {
    // Tier 1: preferred reader (cached, or proxied if already committed).
    try {
      return await run(this.tabix);
    } catch (error) {
      if (this.usingProxy) throw error;
    }

    // Tier 2: same origin, cache bypassed — transient, not persisted.
    try {
      return await run(this.makeTabix(false, "reload"));
    } catch (error) {
      // fall through to the proxy
    }

    // Tier 3: commit to the CORS proxy for this and future reads.
    this.usingProxy = true;
    this.chromNamingCache = null;
    this.tabix = this.makeTabix(true, this.cache);
    return await run(this.tabix);
  }

  async detectChromosomeNaming() {
    if (this.chromNamingCache !== null) {
      return this.chromNamingCache;
    }
    try {
      const naming = await this.runWithFallback(async (tabix) => {
        const names = await tabix.getReferenceSequenceNames();

        const firstChrom = names[0];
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
      throw new Error(
        "Error detecting chromosome naming. Check URL and file format. ",
      );
    }
  }

  /**
   * Gets data for a list of chromosome intervals.
   *
   * @param {ChromosomeInterval[]} loci - locations for which to fetch data
   * @return {Promise<BedRecord[]>} Promise for the data
   */
  getData = async (
    loci: IChromosomeInterval[],
    _basesPerPixel: number,
    options?: { ensemblStyle?: boolean },
  ) => {
    const isEnsembl =
      options?.ensemblStyle ?? (await this.detectChromosomeNaming());

    const dataForEachLocus = await this.runWithFallback((tabix) =>
      Promise.all(
        loci.map((locus) => {
          let chrom = isEnsembl ? locus.chr.replace("chr", "") : locus.chr;
          if (chrom === "M") chrom = "MT";
          return this.getDataForLocus(tabix, chrom, locus.start, locus.end);
        }),
      ),
    );

    // Return one group per locus carrying the locus chr once, instead of
    // stamping chr onto every feature. The chr is reattached when formatting.
    return loci.map((locus, index) => ({
      chr: locus.chr,
      data: dataForEachLocus[index],
    }));
  };

  /**
   * Gets data for a single chromosome interval.
   *
   * @param {TabixIndexedFile} tabix - the reader to fetch from
   * @param {string} chr - genome coordinates
   * @param {number} start - genome coordinates
   * @param {number} end - genome coordinates
   * @return {Promise<BedRecord[]>} Promise for the data
   */
  getDataForLocus = async (
    tabix: TabixIndexedFile,
    chr: string,
    start: number,
    end: number,
  ) => {
    const rawlines: string[] = [];
    await tabix.getLines(chr, start, end, (line) => rawlines.push(line));
    return ensureMaxListLength(rawlines, this.dataLimit).map(this._parseLine);
  };

  /**
   * @param {string} line - raw string the bed-like file
   */
  _parseLine = (line: string) => {
    const columns = line.split("\t");
    if (columns.length < 3) {
      return;
    }
    const feature: TabixRecord = {
      chr: columns[0],
      start: Number.parseInt(columns[1], 10),
      end: Number.parseInt(columns[2], 10),
      n: columns.length, // number of columns in initial data row
    };
    for (let i = 3; i < columns.length; i++) {
      // Copy the rest of the columns to the feature
      feature[i] = columns[i];
    }
    return feature;
  };
}

export default TabixSource;
