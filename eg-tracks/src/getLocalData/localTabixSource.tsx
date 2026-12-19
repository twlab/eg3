import { TabixIndexedFile } from "@gmod/tabix";
import { BlobFile } from "generic-filehandle";
import { chromAlias } from "../getRemoteData/fetchFunctions";

import { ensureMaxListLength } from "../models/util";

/**
 * Read a local data file and its Tabix index in either selection order.
 *
 * @author Daofeng Li based on Silas's version
 */
class LocalTabixSource {
  dataLimit: number;
  tabix: TabixIndexedFile;
  private chromNamingCache: boolean | null = null;

  constructor(trackModel, dataLimit = 100000) {
    const [first, second] = trackModel.files ?? [];
    const [data, index] = first?.name?.endsWith(".tbi")
      ? [second, first]
      : [first, second];
    if (!data?.name || index?.name !== data.name + ".tbi") {
      throw new Error("Select the local data file and its matching .tbi index.");
    }

    this.dataLimit = dataLimit;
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
  getData = async (loci, options) => {
    try {
      const isEnsembl =
        options?.ensemblStyle ?? (await this.detectChromosomeNaming());

      const promises = loci.map((locus) => {
        // graph container uses this source directly w/o initial track, so options is null
        let chrom = isEnsembl ? locus.chr.replace("chr", "") : locus.chr;
        if (chrom === "M") chrom = "MT";
        return this.getDataForLocus(chrom, locus.start, locus.end);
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
   * @param {stnumberring} end - genome coordinates
   * @return {Promise<BedRecord[]>} Promise for the data
   */
  getDataForLocus = async (chr, start, end) => {
    // const { chr, start, end } = locus;
    const rawlines: Array<any> = [];
    await this.tabix.getLines(chr, start, end, (line) => rawlines.push(line));
    let lines;
    if (rawlines.length > this.dataLimit) {
      lines = ensureMaxListLength(rawlines, this.dataLimit);
    } else {
      lines = rawlines;
    }
    return lines.map(this._parseLine);
  };

  /**
   * @param {string} line - raw string the bed-like file
   */
  _parseLine = (line) => {
    const columns = line.split("\t");
    if (columns.length < 3) {
      return;
    }
    let feature = {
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

export default LocalTabixSource;
