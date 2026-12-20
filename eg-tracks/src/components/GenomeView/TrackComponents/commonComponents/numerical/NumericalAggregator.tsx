import memoizeOne from "memoize-one";
import Smooth from "array-smooth";
import {
  DefaultAggregators,
  FeatureAggregator,
} from "../../../../../models/FeatureAggregator";
import type Feature from "../../../../../models/Feature";
import type DisplayedRegionModel from "../../../../../models/DisplayedRegionModel";
import { ScaleChoices } from "../../../../../models/ScaleChoices";
import { DEFAULT_OPTIONS } from "./NumericalTrack";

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

    return [
      xToFeaturesForward.map(DefaultAggregators.fromId(newAggregatorId)),
      xToFeaturesReverse.map(DefaultAggregators.fromId(newAggregatorId)),
    ];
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
    return smooth ? Smooth(values, smooth) : values;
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

      xToValue =
        smoothNumber === 0
          ? xToValueBeforeSmooth
          : Smooth(xToValueBeforeSmooth, smoothNumber);
      xToValue2 =
        smoothNumber === 0
          ? xToValue2BeforeSmooth
          : Smooth(xToValue2BeforeSmooth, smoothNumber);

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
