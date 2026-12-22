import type { TabixIndexedFile } from "@gmod/tabix";
import { displayChrom } from "../geneSearch/sources";
import { openRemoteTabix } from "./remoteTabix";
import { chromAlias } from "./fetchFunctions";

import { ensureMaxListLength } from "../models/util";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";

interface TabixRecord extends IChromosomeInterval {
  n: number;
  [column: number]: string;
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

  /**
   * Use the companion .tbi by default. Remote refBed can specify a .csi
   * index for assemblies with chromosomes longer than TBI supports.
   *
   * @param {string} url - the url of the bed-like file to fetch.
   */
  constructor(
    url: string,
    indexUrl?: string | null,
    dataLimit = 100000,
    private readonly cache: RequestCache = "default",
    private readonly trackType = "bed",
  ) {
    this.url = url;
    this.indexUrl = indexUrl || url + ".tbi";
    this.dataLimit = dataLimit;
    // Default cache mode: reuse the browser's HTTP cache to avoid refetching.
    this.tabix = this.makeTabix(cache);
  }

  private makeTabix(cache: RequestCache): TabixIndexedFile {
    return openRemoteTabix(this.url, this.indexUrl, cache, this.trackType);
  }

  // Retry a failed cached read directly, with a fresh reader for this call.
  private async readWithCacheRetry<T>(
    read: (reader: TabixIndexedFile) => Promise<T>,
  ): Promise<T> {
    try {
      return await read(this.tabix);
    } catch (error) {
      if (this.cache === "reload") throw error;
      return read(this.makeTabix("reload"));
    }
  }

  async detectChromosomeNaming() {
    if (this.chromNamingCache !== null) {
      return this.chromNamingCache;
    }
    const naming = await this.readWithCacheRetry(async (tabix) => {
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
    options?: { ensemblStyle?: boolean; searchIndex?: string },
    fullResolution = false,
  ) => {
    const searchable = this.trackType === "refbed" && !!options?.searchIndex && !options.ensemblStyle;
    const isEnsembl = !searchable && (options?.ensemblStyle ?? await this.detectChromosomeNaming());

    const dataForEachLocus = await this.readWithCacheRetry(async (tabix) => {
      // An exported project can use different contig spellings in the assembly
      // and its annotation. Use the current reader's cached map, even on retry.
      const names = searchable ? (await tabix.getMetadata()).refNameToId : undefined;
      return Promise.all(loci.map((locus) => {
        if (names) {
          const chrom = displayChrom(locus.chr, names);
          return chrom ? this.getDataForLocus(tabix, chrom, locus.start, locus.end, locus.chr) : [];
        }
        let chrom = isEnsembl ? locus.chr.replace("chr", "") : locus.chr;
        if (chrom === "M") chrom = "MT";
        return this.getDataForLocus(tabix, chrom, locus.start, locus.end, undefined, fullResolution);
      }));
    });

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
    displayChr?: string,
    fullResolution = false,
  ) => {
    const rawlines: string[] = [];
    await tabix.getLines(chr, start, end, (line) => rawlines.push(line));
    const lines = fullResolution ? rawlines : ensureMaxListLength(rawlines, this.dataLimit);
    return lines.map(line => this._parseLine(line, displayChr));
  };

  /**
   * @param {string} line - raw string the bed-like file
   */
  _parseLine = (line: string, displayChr?: string) => {
    const columns = line.split("\t");
    if (columns.length < 3) {
      return;
    }
    const feature: TabixRecord = {
      chr: displayChr ?? columns[0],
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
