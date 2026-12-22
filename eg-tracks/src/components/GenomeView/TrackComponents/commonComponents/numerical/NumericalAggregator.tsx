import memoizeOne from "memoize-one";
import Smooth from "array-smooth";
import {
  DefaultAggregators,
  FeatureAggregator,
} from "../../../../../models/FeatureAggregator";
import type Feature from "../../../../../models/Feature";
import type DisplayedRegionModel from "../../../../../models/DisplayedRegionModel";
import { numericalPixelWindows } from "../../../../../models/getXSpan/FeaturePlacer";
import { DEFAULT_OPTIONS } from "./NumericalTrack";

// Use the same pixel edges as aggregation. Smoothing across a join would
// reintroduce signal from an unrelated locus.
function smoothRegions(
  values: (number | null)[],
  radius: number,
  viewRegion: DisplayedRegionModel,
) {
  if (!radius) return values;
  const windows = numericalPixelWindows(viewRegion, values.length);
  if (windows.size <= 1) return Smooth(values, radius);
  return Array.from(windows.values()).flatMap(({ start, end }) =>
    Smooth(values.slice(start, end), radius),
  );
}

export class NumericalAggregator {
  constructor() {
    this.xToValueMaker = memoizeOne(this.xToValueMaker);
  }

  aggregateFeatures(data, viewRegion, width, aggregatorId) {
    const aggregator = new FeatureAggregator();
    let newAggregatorId = aggregatorId;
    if (aggregatorId === "IMAGECOUNT" || !aggregatorId) {
      newAggregatorId = "MEAN";
    } else {
      newAggregatorId = aggregatorId;
    }
    const { xToFeaturesForward, xToFeaturesReverse } = aggregator.makeXMap(
      data,
      viewRegion,
      width,
    );

    const aggregate: (records: Feature[]) => number | null = DefaultAggregators.fromId(newAggregatorId);
    return [xToFeaturesForward.map(aggregate), xToFeaturesReverse.map(aggregate)];
  }

  // Dynamic frames draw one signed value per pixel. Combine the records before
  // aggregating so a pixel with values on both sides of zero has one mean.
  dynamicValues(
    data: Feature[],
    viewRegion: DisplayedRegionModel,
    width: number,
    options: { aggregateMethod?: string; smooth?: number | string },
  ) {
    const { xToFeaturesForward, xToFeaturesReverse } =
      new FeatureAggregator().makeXMap(data, viewRegion, width);
    const aggregate = DefaultAggregators.fromId(options.aggregateMethod || DefaultAggregators.types.MEAN);
    const values = xToFeaturesForward.map((positive, x) => {
      const negative = xToFeaturesReverse[x];
      return aggregate(negative.length ? positive.concat(negative) : positive);
    });
    const smooth = Number.parseInt(String(options.smooth), 10) || 0;
    return smoothRegions(values, smooth, viewRegion);
  }

  xToValueMaker(data, viewRegion, width, options) {
    const withDefaultOptions = Object.assign({}, DEFAULT_OPTIONS, options);
    const { aggregateMethod, smooth } = withDefaultOptions;

    let xToValue,
      xToValue2,
      hasReverse = false,
      hasForward = false;
    if (data) {
      const [xToValueBeforeSmooth, xToValue2BeforeSmooth] =
        this.aggregateFeatures(data, viewRegion, width, aggregateMethod);

      const smoothNumber = Number.parseInt(smooth) || 0;

      xToValue = smoothRegions(xToValueBeforeSmooth, smoothNumber, viewRegion);
      xToValue2 = smoothRegions(xToValue2BeforeSmooth, smoothNumber, viewRegion);

      for (let i = 0; i < xToValue.length; i++) {
        if (!hasForward && xToValue[i]) {
          hasForward = true;
        }
        if (
          !hasReverse &&
          xToValue2[i]
          // &&
          // (yScale === ScaleChoices.AUTO ||
          //   (yScale === ScaleChoices.FIXED && yMin < 0))
        ) {
          hasReverse = true;
        }

        if (hasForward && hasReverse) {
          break;
        }
      }
    }
    return [xToValue, xToValue2, hasReverse, hasForward];
  }
}
