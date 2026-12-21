import max from "lodash/max";
import maxBy from "lodash/maxBy";
import mean from "lodash/mean";
import meanBy from "lodash/meanBy";
import minBy from "lodash/minBy";
import sumBy from "lodash/sumBy";
import { Feature, getFeatureValue } from "./Feature";
import DisplayedRegionModel from "./DisplayedRegionModel";
import { FeaturePlacer, PlacementMode } from "./getXSpan/FeaturePlacer";
/**
 * Available aggregators.  Note: SUM, MEAN, MIN, and MAX requires each record to have a `value` prop.
 */
export const AggregatorTypes = {
  MEAN: "MEAN", // Computes averages of records
  SUM: "SUM", // Sums values of records
  COUNT: "COUNT", // Counts records
  MIN: "MIN", // Computes value of min record
  MAX: "MAX", // Computes value of max record
  // IMAGECOUNT: "IMAGECOUNT", // for image track count
};

const aggregateFunctions = {};
aggregateFunctions[AggregatorTypes.COUNT] = (records: any[]) => records.length;
// Read the value through getFeatureValue so both formatted Features (`value`)
// and raw records (`score`) aggregate identically.
aggregateFunctions[AggregatorTypes.SUM] = (records: any[]) =>
  records.length > 0 ? sumBy(records, getFeatureValue) : null;
// For mean, min, and max; if passed an empty array, returns null
aggregateFunctions[AggregatorTypes.MEAN] = (records: any[]) =>
  records.length > 0 ? meanBy(records, getFeatureValue) : null;
aggregateFunctions[AggregatorTypes.MIN] = (records: any[]) =>
  records.length > 0
    ? getFeatureValue(minBy(records, getFeatureValue))
    : null;
aggregateFunctions[AggregatorTypes.MAX] = (records: any[]) =>
  records.length > 0
    ? getFeatureValue(maxBy(records, getFeatureValue))
    : null;

// aggregateFunctions[AggregatorTypes.IMAGECOUNT] = (records: any[]) =>
//   _.sum(records.map((x) => x.images.length));

/**
 * aggregator utils for array data
 */
const VALUES_PROP_NAME = "values";

export const ArrayAggregatorTypes = {
  MEAN: "MEAN", //computers average of each element in the array from multiple arrays
};

const arrayAggregateFunctions = {};
arrayAggregateFunctions[ArrayAggregatorTypes.MEAN] = (records: any[]) =>
  calMeanOfArrays(records, VALUES_PROP_NAME) || [null];
/**
 * calculate mean value of each array elements and save to a new array
 * [
 *  [1,2,3],
 *  [4,5,6]
 * ]
 * to
 * [2.5, 3.5, 4.5]
 * missing number is any position is filled with 0 in original array
 *
 * @param records array of value objest, data stored in values property
 * @param dataKeyName default to `values`
 */
export function calMeanOfArrays(records: any[], dataKeyName: string) {
  const valuesArray = records.map((record) => record[dataKeyName]);
  const maxLen = max(valuesArray.map((v) => v.length));
  let i, j, tmp;
  const results = Array(maxLen).fill(null);
  for (i = 0; i < maxLen; i++) {
    tmp = [];
    for (j = 0; j < valuesArray.length; j++) {
      if (i < valuesArray[j].length) {
        tmp.push(valuesArray[j][i]);
      } else {
        tmp.push(0);
      }
    }
    results[i] = tmp.slice();
  }
  return results.map((v) => mean(v));
}

export const DefaultAggregators = {
  types: AggregatorTypes,
  fromId(id: string) {
    const aggregator = aggregateFunctions[id];
    if (!aggregator) {
      throw new Error(`Unknown aggregator id "${id}"`);
    }
    return aggregator;
  },
};

export const DefaultArrayAggregators = {
  types: ArrayAggregatorTypes,
  fromId(id: string) {
    const aggregator = arrayAggregateFunctions[id];
    if (!aggregator) {
      throw new Error(`Unknown aggregator id "${id}"`);
    }
    return aggregator;
  },
};

/**
 * Aggregator of features.  Includes methods to construct x-to-data maps.
 *
 * @author  Silas Hsu, Chanrung(Chad) Seng
 */
export class FeatureAggregator {
  /**
   * Constructs a mapping from x coordinate to all Features overlapping that location.  The mapping will be limited
   * to the range [0, width).
   *
   * @param {Feature[]} features - features to use
   * @param {DisplayedRegionModel} viewRegion - used to compute drawing coordinates
   * @param {number} width - width of the visualization
   * @return {Feature[][]} mapping from x coordinate to all Features overlapping that location
   */

  /**
   * Aggregates features in a single pass, separating forward and reverse values based on feature.value.
   * Also handles deduplication based on locus coordinates in one loop.
   *
   * @param {Feature[]} features - features to aggregate (may contain duplicates)
   * @param {DisplayedRegionModel} viewRegion - used to compute drawing coordinates
   * @param {number} width - width of the visualization
   * @param {Function} aggregateFunc - aggregation function to apply to features at each x position
   * @param {boolean} useCenter - whether to use center positioning
   * @param {object} viewWindow - optional window defining center region {start, end} for deduplication
   * @return {[any[], any[]]} tuple of [forwardAggregated, reverseAggregated]
   */
  makeXMap<T extends Feature>(
    features: T[],
    viewRegion: DisplayedRegionModel,
    width: number,
    useCenter: boolean = false,
  ): { xToFeaturesForward: T[][]; xToFeaturesReverse: T[][] } {
    width = Math.round(width); // Sometimes it's juuust a little bit off from being an int

    const xToFeaturesForward: T[][] = Array(width);
    const xToFeaturesReverse: T[][] = Array(width);
    for (let x = 0; x < width; x++) {
      // Fill the array with empty arrays
      xToFeaturesForward[x] = [];
      xToFeaturesReverse[x] = [];
    }

    const placer = new FeaturePlacer();
    placer.placeFeatures({
      features,
      viewRegion,
      width,
      useCenter,
      mode: PlacementMode.NUMERICAL,
      xToFeaturesForward,
      xToFeaturesReverse,
    });

    return { xToFeaturesForward, xToFeaturesReverse };
  }

  makeXWindowMap(
    features: Feature[],
    viewRegion: DisplayedRegionModel,
    width: number,
    useCenter: boolean = false,
    windowSize: number,
  ): { [x: number]: Feature[] } {
    width = Math.round(width); // Sometimes it's juuust a little bit off from being an int

    // NUMERICAL mode writes each feature into every pixel bucket its span covers,
    // so it needs a dense per-pixel array (sortPlacedFeatureIntoXMap pushes
    // without a key-existence check).
    const xToFeaturesForward = Array(width).fill(null);
    for (let x = 0; x < width; x++) {
      xToFeaturesForward[x] = [];
    }

    const placer = new FeaturePlacer();
    placer.placeFeatures({
      features,
      viewRegion,
      width,
      useCenter: true,
      mode: PlacementMode.NUMERICAL,
      xToFeaturesForward,
    });

    // Keep only the window-start buckets. xToFeaturesForward[w] already holds the
    // features covering pixel w, which is exactly this window's bucket.
    const map: { [x: number]: Feature[] } = {};
    for (let x = 0; x < width; x += windowSize) {
      map[x] = xToFeaturesForward[x];
    }
    return map;
  }
}
