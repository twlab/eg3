import flatMap from "lodash/flatMap";
import sortedLastIndex from "lodash/sortedLastIndex";
// import Straw from 'hic-straw/src/straw';
// import HicStraw from "hic-straw/dist/hic-straw";
// import HicStraw from "hic-straw/dist/hic-straw.esm.js";
import HicStraw from "hic-straw/dist/hic-straw.min.js";

import { displayChrom } from "../geneSearch/sources";
import type NavigationContext from "../models/NavigationContext";
import ChromosomeInterval from "../models/ChromosomeInterval";
import { NormalizationMode } from "./HicDataModes";
import { GenomeInteraction } from "./GenomeInteraction";
import { findClosestNumber } from "../models/util";

/**
 * First, some monkey patching for juicebox.js
 */
/**
 * The original method matches chromosome names exactly.  This function does a fuzzier search.
 *
 * @param {string} name - the chromosome name to find
 * @return {number} the index of the chromosome in the file, or `undefined` if not found.
 */
// window.hic.Dataset.prototype.getChrIndexFromName = function(name) {
//     if (!name) {
//         return;
//     }
//     let found = this.chromosomes.findIndex(chromosome => chromosome.name === name);
//     if (found !== -1) {
//         return found.index;
//     }

//     let modifiedName = name.replace("chrM", "MT");
//     modifiedName = modifiedName.replace("chr", "");
//     found = this.chromosomes.findIndex(chromosome => chromosome.name.toUpperCase() === modifiedName.toUpperCase());
//     return found !== -1 ? found : undefined;
// }

const MIN_BINS_PER_REGION = 50;

/**
 * Data source that fetches data from .hic files.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
export class HicSource {
  currentBinSize: number;
  wholeGenomeBinSize = 0;
  normOptions: any;
  metadata: any;
  straw: any;
  /**
   * Makes a new instance specialized in serving data from one URL
   *
   * @param {string} url - the URL to fetch data from
   */
  constructor(url) {
    let config;
    if (typeof url === "string") {
      config = { url };
      // if(url.includes('4dnucleome')) {
      //     config = {url, headers: {Authorization : process.env.REACT_APP_4DN_KEY}}
      // }
    } else {
      config = { blob: url };
    }
    // console.log(config)
    this.straw = new HicStraw(config);
    // this.datasetPromise = this.straw.reader.loadDataset({});
    // this.metadataPromise = null;
    // this.normVectorsPromise = null;
    this.metadata = null;
    this.normOptions = null;
    this.currentBinSize = 0;
  }

  /**
   * Loading normalization data is an expensive operation that takes a long time.  In order for `getData()` to return
   * normalized data, one must first call this method and wait for the returned promise to resolve.  The promise is
   * cached, so there is no issue in calling this method multiple times.
   *
   * @return {Promise<void>} a promise that resolves when normalization data is finished loading
   */
  // fetchNormalizationData() {
  //     if (!this.normVectorsPromise) {
  //         this.normVectorsPromise = this.straw.hicFile.readNormExpectedValuesAndNormVectorIndex();
  //     }
  //     return this.normVectorsPromise;
  // }

  /**
   * Returns the largest bin size such at least MIN_BINS_PER_REGION fit in a region of the provided length.  If no such
   * bin size exists, because the input was too small or invalid, returns the smallest bin size.
   *
   * @param {DisplayedRegionModel} region - the region
   * @returns {number} the recommended bin size for the region
   */
  getAutoBinSize(region, options) {
    // hictk conversions may list fine bins first. The reader needs the original
    // header order, so sort a copy for automatic resolution selection.
    const binSizes = [...this.metadata.resolutions].sort((a, b) => b - a);
    let regionLength = region.getWidth();

    if (options && options.fetchViewWindowOnly === true) {
      regionLength = regionLength / 3;
    }
    for (const binSize of binSizes) {
      if (MIN_BINS_PER_REGION * binSize < regionLength) {
        return binSize;
      }
    }

    return binSizes[binSizes.length - 1];
  }

  /**
   * Gets the bin size to use during data fetch
   *
   * @param {TrackOptions} options - HiC track options
   * @param {DisplayedRegionModel} region - region to fetch, to be used in case of auto bin size
   * @return {number} bin size to use during data fetch
   */
  getBinSize(options, region) {
    const numberBinSize =
      options && options.binSize ? Number(options.binSize) : 0;

    return numberBinSize <= 0
      ? this.getAutoBinSize(region, options)
      : findClosestNumber(this.metadata.resolutions, numberBinSize);
  }

  /**
   * FIXME this doesn't do well in region set view.  Errors abound from Juicebox.
   *
   * @param {ChromosomeInterval} queryLocus1
   * @param {ChromosomeInterval} queryLocus2
   * @param {number} binSize
   * @param {NormalizationMode} normalization
   * @return {GenomeInteraction[]}
   */
  async getInteractionsBetweenLoci(
    queryLocus1,
    queryLocus2,
    binSize,
    normalization = NormalizationMode.NONE,
    region,
  ) {
    if (!this.normOptions.includes(normalization)) {
      return [];
    }

    // Let request errors reach the track placeholder like the metadata reads.
    const records = await this.straw.getContactRecords(
      normalization,
      queryLocus1,
      queryLocus2,
      "BP",
      binSize,
    );

    const interactions: Array<any> = [];
    for (const record of records) {
      const recordLocus1 = new ChromosomeInterval(
        queryLocus1.chr,
        record.bin1 * binSize,
        (record.bin1 + 1) * binSize,
      );
      const recordLocus2 = new ChromosomeInterval(
        queryLocus2.chr,
        record.bin2 * binSize,
        (record.bin2 + 1) * binSize,
      );
      interactions.push(
        new GenomeInteraction(
          recordLocus1,
          recordLocus2,
          record.counts,
          "",
          "",
          recordLocus1.toString() + recordLocus2.toString(),
          region._navContext.convertGenomeIntervalToBases(recordLocus1),
          region._navContext.convertGenomeIntervalToBases(recordLocus2),
        ),
      );
    }

    return interactions;
  }

  /**
   * Gets HiC data in the view region.  Note that only a triangular portion of the contact matrix is returned.
   *
   * @param {DisplayedRegionModel} region - region for which to fetch data
   * @param {number} basesPerPixel - bases per pixel.  Higher = more zoomed out
   * @param {Object} options - rendering options
   * @return {Promise<GenomeInteraction[]>} a Promise for the data
   */
  async getData(region, basesPerPixel, options) {
    this.metadata = await this.straw.getMetaData();
    this.normOptions = await this.straw.getNormalizationOptions();
    // console.log(this.metadata, this.normOptions);
    const binSize = this.getBinSize(options, region);

    this.currentBinSize = binSize;
    const promises: Array<any> = [];
    const loci = region.getGenomeIntervals();

    for (let i = 0; i < loci.length; i++) {
      for (let j = i; j < loci.length; j++) {
        promises.push(
          this.getInteractionsBetweenLoci(
            loci[i],
            loci[j],
            binSize,
            options.normalization,
            region,
          ),
        );
      }
    }
    const dataForEachSegment = await Promise.all(promises);

    return flatMap(dataForEachSegment);
    // return ensureMaxListLength(_.flatMap(dataForEachSegment), 5000);
  }

  /**
   * Gets current HiC file meta information being used.
   *
   * @param {DisplayedRegionModel} region - region for which to fetch data
   * @param {number} basesPerPixel - bases per pixel.  Higher = more zoomed out
   * @param {Object} options - rendering options
   * @return {} a meta object
   */
  getCurrentMeta(region, basesPerPixel, options) {
    return {
      resolution: this.currentBinSize,
      normalization: options.normalization,
    };
  }

  getFileInfo = () => {
    return {
      resolutions: this.metadata.resolutions,
      normOptions: this.normOptions,
    };
  };

  /** Read only the optional, unnormalized All × All matrix. */
  async getDataAll(genome: NavigationContext): Promise<GenomeInteraction[]> {
    this.metadata ??= await this.straw.getMetaData();
    const chromosomes: FileChromosome[] = this.metadata.chromosomes;
    const all = chromosomes.find(chr => chr.name.toLowerCase() === "all");
    const matrix = all && await this.straw.hicFile.getMatrix(all.index, all.index);
    // Read the resolution from the All matrix itself. Prefer its coarsest
    // overview if the file contains several.
    const resolutions: number[] = matrix?.bpZoomData.map((data: { zoom: { binSize: number } }) => data.zoom.binSize) ?? [];
    const binSize = Math.max(0, ...resolutions);
    if (!all?.size || !Number.isSafeInteger(binSize) || binSize <= 0) {
      throw new Error("This .hic file has no whole-genome contact map.");
    }

    const sequence = chromosomes.filter(chr => chr !== all);
    // Juicer's All chromosome and its bins use kb despite the BP unit.
    // Keep bp if All already matches the sum of chromosome lengths.
    const total = sequence.reduce((sum, chr) => sum + chr.size, 0);
    this.wholeGenomeBinSize = binSize * (all.size === total ? 1 : 1000);
    const locusFor = overviewLoci(sequence, genome, this.wholeGenomeBinSize);
    const region = { chr: all.name, start: 0, end: all.size };
    const records = await this.straw.getContactRecords(
      NormalizationMode.NONE, region, region, "BP", binSize,
    );
    const interactions: GenomeInteraction[] = [];
    for (const record of records) {
      const locus1 = locusFor(record.bin1);
      const locus2 = locusFor(record.bin2);
      if (locus1 && locus2 && Number.isFinite(record.counts)) {
        interactions.push(new GenomeInteraction(locus1, locus2, record.counts));
      }
    }
    return interactions;
  }
}

interface FileChromosome {
  index: number;
  name: string;
  size: number;
}

function overviewLoci(chromosomes: FileChromosome[], genome: NavigationContext, binSize: number) {
  const lengths = Object.fromEntries(genome.getFeatures().map(f => [f.getName(), f.getLength()]));
  // Concatenate in file order, including contigs missing from the browser.
  // Using browser order here shifts all later contacts on many assemblies.
  let offset = 0;
  const spans = chromosomes.map(({ name, size }) => {
    const start = offset;
    offset += size;
    return { start, end: offset, chr: displayChrom(name, lengths) };
  });
  const starts = spans.map(span => span.start);
  const loci = new Map<number, ChromosomeInterval | undefined>();
  return (bin: number) => {
    if (!Number.isSafeInteger(bin) || bin < 0) return;
    if (loci.has(bin)) return loci.get(bin);
    const left = bin * binSize;
    const right = left + binSize;
    let longest = 0;
    let locus: ChromosomeInterval | undefined;
    // An overview bin can straddle a chromosome boundary. Represent each
    // count once, clipped to the chromosome with the largest overlap.
    for (let i = sortedLastIndex(starts, left) - 1; i >= 0 && i < spans.length; i++) {
      const { chr, start, end } = spans[i];
      if (start >= right) break;
      const from = Math.max(left, start) - start;
      const to = Math.min(right, end) - start;
      if (to - from <= longest) continue;
      longest = to - from;
      locus = chr && from < lengths[chr]
        ? new ChromosomeInterval(chr, from, Math.min(to, lengths[chr]))
        : undefined;
    }
    loci.set(bin, locus);
    return locus;
  };
}
