import { TabixIndexedFile } from "@gmod/tabix";
import { BlobFile } from "generic-filehandle";
import { displayChrom, isRefBed } from "../geneSearch/sources";
import { chromAlias } from "../getRemoteData/fetchFunctions";

import { ensureMaxListLength } from "../models/util";
import type { IChromosomeInterval } from "../models/ChromosomeInterval";
import type { ITrackModel } from "../types/track-container";

interface TabixRecord extends IChromosomeInterval {
  n: number;
  [column: number]: string;
}

/**
 * Read a local data file and its Tabix index in either selection order.
 *
 * @author Daofeng Li based on Silas's version
 */
class LocalTabixSource {
  dataLimit: number;
  tabix: TabixIndexedFile;
  private chromNamingCache: boolean | null = null;
  private readonly searchableRefBed: boolean;
  private indexedChromosomes?: Record<string, boolean>;

  constructor(trackModel: Pick<ITrackModel, "type" | "filetype"> & { files?: File[] }, dataLimit = 100000) {
    const [first, second] = trackModel.files ?? [];
    const [data, index] = first?.name?.endsWith(".tbi")
      ? [second, first]
      : [first, second];
    if (!data?.name || index?.name !== data.name + ".tbi") {
      throw new Error("Select the local data file and its matching .tbi index.");
    }

    this.dataLimit = dataLimit;
    this.searchableRefBed = isRefBed(trackModel) && trackModel.files?.length === 3;
    this.tabix = new TabixIndexedFile({
      filehandle: new BlobFile(data),
      tbiFilehandle: new BlobFile(index),
    });
  }

  async detectChromosomeNaming(): Promise<boolean> {
    if (this.chromNamingCache === null) {
      const [firstChrom] = await this.tabix.getReferenceSequenceNames();
      this.chromNamingCache =
        !!firstChrom &&
        !chromAlias[firstChrom] &&
        Object.values(chromAlias).some((aliases) => aliases.has(firstChrom));
    }
    return this.chromNamingCache;
  }

  /**
   * Gets data for a list of chromosome intervals.
   *
   * @param {ChromosomeInterval[]} loci - locations for which to fetch data
   * @return {Promise<BedRecord[]>} Promise for the data
   */
  getData = async (
    loci: IChromosomeInterval[],
    options?: { ensemblStyle?: boolean } | null,
    fullResolution = false,
  ) => {
    try {
      // A searchable refBed can mix naming styles. Match each requested
      // chromosome against the actual index using the gene picker's aliases.
      if (this.searchableRefBed && !this.indexedChromosomes) {
        const names = await this.tabix.getReferenceSequenceNames();
        this.indexedChromosomes = Object.fromEntries(names.map(name => [name, true]));
      }
      const isEnsembl = !this.searchableRefBed &&
        (options?.ensemblStyle ?? (await this.detectChromosomeNaming()));

      const promises = loci.map((locus) => {
        if (this.indexedChromosomes) {
          const chrom = displayChrom(locus.chr, this.indexedChromosomes);
          return chrom ? this.getDataForLocus(chrom, locus.start, locus.end, locus.chr) : [];
        }
        // graph container uses this source directly w/o initial track, so options is null
        let chrom = isEnsembl ? locus.chr.replace("chr", "") : locus.chr;
        if (chrom === "M") chrom = "MT";
        return this.getDataForLocus(chrom, locus.start, locus.end, undefined, fullResolution);
      });

      const dataForEachLocus = await Promise.all(promises);

      // Return one group per locus carrying the locus chr once, instead of
      // stamping chr onto every feature. The chr is reattached when formatting.
      return loci.map((locus, index) => ({
        chr: locus.chr,
        data: dataForEachLocus[index],
      }));
    } catch {
      throw new Error(
        "Could not read the local track. Check the compressed data file and its matching .tbi index.",
      );
    }
  };

  /**
   * Gets data for a single chromosome interval.
   *
   * @param {string} chr - genome coordinates
   * @param {number} start - genome coordinates
   * @param {number} end - genome coordinates
   * @param {string} [displayChr] - assembly name when the file uses an alias
   * @return {Promise<BedRecord[]>} Promise for the data
   */
  getDataForLocus = async (
    chr: string, start: number, end: number, displayChr?: string, fullResolution = false,
  ) => {
    const rawlines: string[] = [];
    await this.tabix.getLines(chr, start, end, (line) => rawlines.push(line));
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

export default LocalTabixSource;
