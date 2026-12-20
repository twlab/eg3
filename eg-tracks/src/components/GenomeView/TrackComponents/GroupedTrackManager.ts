import { ScaleChoices } from "../../../models/ScaleChoices";
import { visibleBounds, type GroupScale } from "./commonComponents/numerical/NumericalScale";

import { NumericalAggregator } from "./commonComponents/numerical/NumericalAggregator";
import OpenInterval from "../../../models/OpenInterval";
import {
  DefaultArrayAggregators,
  FeatureAggregator,
} from "../../../models/FeatureAggregator";
import MethylCRecord from "../../../models/MethylCRecord";
import FeatureArranger, {
  FeaturePlacementResult,
} from "../../../models/FeatureArranger";
import { SortItemsOptions } from "../../../models/SortItemsOptions";
import { trackOptionMap } from "./defaultOptionsMap";
import {
  FeaturePlacer,
  PlacedFeature,
  PlacementMode,
} from "../../../models/getXSpan/FeaturePlacer";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import { Fiber } from "../../../models/Feature";
import {
  FIBER_DENSITY_CUTOFF_LENGTH,
  formatCombinedData,
} from "./displayModeComponentMap";
import { makeVcfColorScale } from "./VcfComponents/VcfColorScale";
import {
  getBedPadding,
  getHeight as getDynamicBedHeight,
} from "./bedComponents/dynamicBedLayout";
import { FiberDisplayModes } from "../../../trackConfigs/config-menu-models.tsx/DisplayModes";
import * as d3 from "d3";
import { groupTracksArrMatPlot } from "./CommonTrackStateChangeFunctions.tsx/cacheFetchedData";

const featureArrange = new FeatureArranger();
const sortType = SortItemsOptions.NOSORT;
const TOP_PADDING = 2;
export const numericalTracks = {
  bigwig: "",
  bedgraph: "",
  methylc: "",
  boxplot: "",
  qbed: "",
  dynseq: "",
  matplot: "",
  dbedgraph: "",
  dynamic: "",
  dynamichic: "",
};
export const possibleNumericalTracks = {
  bigbed: "",
  rgbpeak: "",
  pairwise: "",
  snv: "",
  snv2: "",
  omero4dn: "",
  geneannotation: "",
  vcf: "",
  modbed: "",
  refbed: "",
  biggenepred: "",
  bed: "",
  hammock: "",
  repeatmasker: "",
  omeroidr: "",
  bam: "",
  snp: "",
};
export const numericalTracksGroup = { bigwig: "", bedgraph: "" };
const computeBoxStats = (features: any[]) => {
  const data = features.map((f) => f.value);
  if (!data || !data.length) {
    return null;
  }
  const data_sorted = data.sort(d3.ascending);
  const q1 = d3.quantile(data_sorted, 0.25);
  const median = d3.quantile(data_sorted, 0.5);
  const q3 = d3.quantile(data_sorted, 0.75);
  const interQuantileRange = q3! - q1!;
  const min = q1! - 1.5 * interQuantileRange;
  const max = q1! + 1.5 * interQuantileRange;
  return { q1, q3, median, min, max, count: data.length };
};
function getHeight(numRows: number, trackModel, configOptions): number {
  let rowHeight = trackOptionMap[`${trackModel.type}`]?.ROW_HEIGHT
    ? trackOptionMap[`${trackModel.type}`]?.ROW_HEIGHT
    : trackOptionMap[`${trackModel.type}`]?.rowHeight
      ? trackOptionMap[`${trackModel.type}`]?.rowHeight
      : 20;

  let options = configOptions;

  if (configOptions.rowHeight) {
    // A padded row must use the same step as the full-mode renderer.
    rowHeight = configOptions.rowHeight;
    if (trackOptionMap[trackModel.type]?.rowPadding) {
      rowHeight += trackOptionMap[trackModel.type].rowPadding;
    }
  } else if (configOptions.ROW_HEIGHT) {
    rowHeight = configOptions.ROW_HEIGHT;
  }

  let rowsToDraw = Math.min(numRows, options.maxRows);
  if (options.hideMinimalItems) {
    rowsToDraw -= 1;
  }
  if (rowsToDraw < 1) {
    rowsToDraw = 1;
  }

  return trackModel.type === "modbed" || trackModel.type === "vcf"
    ? (rowsToDraw + 1) * rowHeight + 2
    : rowsToDraw * rowHeight + TOP_PADDING;
}
export class GroupedTrackManager {
  /**
   * @returns list of groups found in the track list, their data, and their original indicies
   */
  public aggregator: NumericalAggregator;
  // dynseqAggregator: (
  //   data: any[],
  //   viewRegion: any,
  //   width: number,
  //   aggregatorId: string
  // ) => any;
  aggregateRecords: (data: any[], viewRegion: any, width: number) => any;
  aggregateFibers: (
    data: Fiber[],
    viewRegion: DisplayedRegionModel,
    width: number,
  ) => {
    xToFibers: Array<{ on: number; off: number; count: number }>;
    placements: FeaturePlacementResult["placements"];
  };
  // aggregateFeaturesMatplot: (
  //   data: any,
  //   viewRegion: any,
  //   width: any,
  //   aggregatorId: any
  // ) => any;

  constructor() {
    this.aggregator = new NumericalAggregator();

    this.aggregateRecords = (data: any[], viewRegion: any, width: number) => {
      const aggregator = new FeatureAggregator();
      const result = aggregator.makeXMap(data, viewRegion, width);
      const xToRecords: Array<any> = result["xToFeaturesForward"]
        ? result["xToFeaturesForward"]
        : [];

      return xToRecords.map(MethylCRecord.aggregateByStrand);
    };

    this.aggregateFibers = (
      data: Fiber[],
      viewRegion: DisplayedRegionModel,
      width: number,
    ) => {
      width = Math.round(width); // Sometimes it's juuust a little bit off from being an int
      const xToFibers = Array(width).fill(null);
      for (let x = 0; x < width; x++) {
        // Fill the array with empty arrays
        xToFibers[x] = { on: 0, off: 0, count: 0 };
      }
      const placer = new FeaturePlacer();
      const result: FeaturePlacementResult = placer.placeFeatures({
        features: data,
        viewRegion,
        width,
        mode: PlacementMode.PLACEMENT,
      }) as FeaturePlacementResult;

      const placements = result?.placements ?? [];
      if (result && placements) {
        for (const placedFeature of placements) {
          const { feature, xSpan, visiblePart } =
            placedFeature as PlacedFeature;
          const { relativeStart, relativeEnd } = visiblePart;
          const segmentWidth = relativeEnd - relativeStart;
          const startX = Math.max(0, Math.floor(xSpan.start));
          const endX = Math.min(width - 1, Math.ceil(xSpan.end));
          for (let x = startX; x <= endX; x++) {
            xToFibers[x].count += 1;
          }
          // ons/offs can be absent on a malformed or partial fiber record
          // (e.g. one with no methylation calls), so guard rather than assert.
          (feature as Fiber).ons?.forEach((rbs) => {
            const bs = Math.abs(rbs);
            if (bs >= relativeStart && bs < relativeEnd) {
              const x =
                startX +
                Math.floor(
                  ((bs - relativeStart) / segmentWidth) * (endX - startX),
                );
              xToFibers[x].on += 1;
            }
          });
          (feature as Fiber).offs?.forEach((rbs) => {
            const bs = Math.abs(rbs);
            if (bs >= relativeStart && bs < relativeEnd) {
              const x =
                startX +
                Math.floor(
                  ((bs - relativeStart) / segmentWidth) * (endX - startX),
                );
              xToFibers[x].off += 1;
            }
          });
        }
      }
      return { xToFibers, placements };
    };
  }

  getGroupScale(
    trackData: any,
    width: number,
    viewWindow: OpenInterval,
    dataIdx: number,
    trackManagerState: any,
    useCurRegionAggData: boolean = false,
  ): Record<string, GroupScale> {
    if (trackData) {
      const grouping: Record<string, GroupScale> = Object.create(null);
      for (let i = 0; i < trackData.length; i++) {
        const track = trackData[i];

        // Raw cache data is formatted into model objects here, lazily and only
        // for the track/view being aggregated (memoized by raw array). Raw
        // numerical tracks pass through unformatted.
        const data = formatCombinedData(track.data, track.trackModel?.type);

        if (
          track.configOptions.group &&
          track.trackModel.type in numericalTracksGroup
        ) {
          const g = track.configOptions.group;
          const tid = track.id;
          // A fixed member overrides only its own group. Still aggregate every
          // member so cached redraws and switching back to auto use fresh bins.
          const cache = (trackManagerState.current.caches[tid][dataIdx] ??= {});
          if (track.data && (!useCurRegionAggData || !cache.xvalues)) {
            cache.xvalues = this.aggregator.xToValueMaker(
              data,
              track.visRegion,
              width,
              track.configOptions,
            );
          }
          if (grouping[g]?.scale === ScaleChoices.FIXED) continue;
          const { yScale, yMin, yMax } = track.configOptions;
          if (
            yScale === ScaleChoices.FIXED &&
            Number.isFinite(Number(yMin)) &&
            Number.isFinite(Number(yMax)) &&
            Number(yMin) < Number(yMax)
          ) {
            grouping[g] = {
              scale: ScaleChoices.FIXED,
              min: { [tid]: Number(yMin) },
              max: { [tid]: Number(yMax) },
            };
          } else if (track.data && cache.xvalues) {
            const [forward, reverse] = cache.xvalues;
            const { min, max } = visibleBounds(forward, reverse, viewWindow);
            const group = (grouping[g] ??= { scale: ScaleChoices.AUTO, min: {}, max: {} });
            group.min[tid] = min;
            group.max[tid] = max;
          }
        } else if (
          track.trackModel.type in numericalTracks ||
          track?.trackModel?.options?.displayMode === "density"
        ) {
          const tid = track.id;

          if (track.data) {
            let xvalues;
            if (
              trackManagerState.current.caches[tid][dataIdx]["xvalues"] &&
              useCurRegionAggData
            ) {
              continue;
            }

            // else {
            else if (track.trackModel.type === "dynseq") {
              xvalues = this.aggregator.xToValueMaker(
                data,
                track.visRegion,
                width,
                track.configOptions,
              );
            } else if (track.trackModel.type === "methylc") {
              xvalues = this.aggregateRecords(data, track.visRegion, width);
            } else if (track.trackModel.type === "qbed") {
              const aggregator = new FeatureAggregator();
              xvalues = aggregator.makeXMap(data, track.visRegion, width, true);
            } else if (track.trackModel.type === "boxplot") {
              const aggregator = new FeatureAggregator();
              const xToFeatures = aggregator.makeXWindowMap(
                data,
                track.visRegion,
                width,
                false,
                track.configOptions.windowSize,
              );

              const hash = {};
              Object.keys(xToFeatures).forEach((x) => {
                hash[x] = computeBoxStats(xToFeatures[x]);
              });

              xvalues = hash;
            } else if (track.trackModel.type === "dynamic") {
              xvalues = groupTracksArrMatPlot(data).map((frame) =>
                this.aggregator.dynamicValues(frame, track.visRegion, width, track.configOptions),
              );
            } else if (track.trackModel.type === "matplot") {
              const combinedData = groupTracksArrMatPlot(data);
              xvalues = combinedData.map(
                (d) =>
                  this.aggregator.xToValueMaker(
                    d,
                    track.visRegion,
                    width,
                    track.configOptions,
                  )[0],
              );
            } else if (track.trackModel.type === "dbedgraph") {
              const aggregator = new FeatureAggregator();

              let newAggregatorId = "MEAN";

              const { xToFeaturesForward } = aggregator.makeXMap(
                data,
                track.visRegion,
                width,
              );
              xvalues = xToFeaturesForward.map(
                DefaultArrayAggregators.fromId(newAggregatorId),
              );
            } else {
              xvalues = this.aggregator.xToValueMaker(
                data,
                track.visRegion,
                width,
                track.configOptions,
              );
            }

            if (!trackManagerState.current.caches[tid][dataIdx]) {
              trackManagerState.current.caches[tid][dataIdx] = {};
            }
            trackManagerState.current.caches[tid][dataIdx]["xvalues"] = xvalues;
          }
          // }
        } else if (track?.trackModel?.options?.displayMode !== "density") {
          const tid = track.id;

          const curTrackModel = track.trackModel;
          const configOptions = trackOptionMap[curTrackModel.type]
            ? {
                ...trackOptionMap[`${curTrackModel.type}`].defaultOptions,
                ...curTrackModel.options,
              }
            : { ...trackOptionMap["error"].defaultOptions };

          if (track) {
            if (
              (track.trackModel.type === "modbed" &&
                track.visRegion.getWidth() > FIBER_DENSITY_CUTOFF_LENGTH &&
                configOptions.displayMode === FiberDisplayModes.AUTO) ||
              configOptions.displayMode === FiberDisplayModes.SUMMARY
            ) {
              if (
                trackManagerState.current.caches[tid][dataIdx]["xvalues"] &&
                useCurRegionAggData
              ) {
                continue;
              }
              const xvalues = this.aggregateFibers(
                data,
                track.visRegion,
                width,
              );

              if (!trackManagerState.current.caches[tid][dataIdx]) {
                trackManagerState.current.caches[tid][dataIdx] = {};
              }
              trackManagerState.current.caches[tid][dataIdx]["xvalues"] =
                xvalues;
            } else if (
              (track.trackModel.type === "vcf" &&
                (track.visRegion.getWidth() *
                  (viewWindow.end - viewWindow.start)) /
                  width >
                  100000 &&
                configOptions.displayMode === "auto") ||
              configOptions.displayMode === "density"
            ) {
              if (
                trackManagerState.current.caches[tid][dataIdx]["xvalues"] &&
                useCurRegionAggData
              ) {
                continue;
              }
              const xvalues = this.aggregator.xToValueMaker(
                data,
                track.visRegion,
                width,
                configOptions,
              );

              if (!trackManagerState.current.caches[tid][dataIdx]) {
                trackManagerState.current.caches[tid][dataIdx] = {};
              }
              trackManagerState.current.caches[tid][dataIdx]["xvalues"] =
                xvalues;
            } else if (curTrackModel.type === "dynamicbed") {
              if (
                trackManagerState.current.caches[tid][dataIdx][
                  "placeFeature"
                ] &&
                useCurRegionAggData
              ) {
                continue;
              }
              // Multi-file annotation track: arrange each sub-track (frame)
              // separately from its raw grouped records, then cache the whole
              // set as placeFeature so the component just renders it — the same
              // "arrange in the group manager" flow every other track uses.
              const combinedData = groupTracksArrMatPlot(data);

              const arrangeResults = combinedData.map((subTrack) =>
                featureArrange.arrange(
                  subTrack,
                  track.visRegion,
                  width,
                  (bed: any) => getBedPadding(bed, configOptions.rowHeight),
                  configOptions.hiddenPixels,
                  sortType,
                  viewWindow,
                ),
              );
              const height = getDynamicBedHeight(
                arrangeResults,
                configOptions.rowHeight,
                configOptions.maxRows,
              );
              if (!trackManagerState.current.caches[tid][dataIdx]) {
                trackManagerState.current.caches[tid][dataIdx] = {};
              }
              trackManagerState.current.caches[tid][dataIdx]["placeFeature"] = {
                placements: arrangeResults,
                height,
                numHidden: 0,
              };
            } else {
              if (
                trackManagerState.current.caches[tid][dataIdx][
                  "placeFeature"
                ] &&
                useCurRegionAggData
              ) {
                continue;
              }
              // hammock barplot draws every item on one baseline, at least
              // 1px wide: no rows to pad, and hiding sub-pixel items would
              // drop peaks (and shift the y scale) when zoomed out.
              const isHammockBarplot =
                curTrackModel.type === "hammock" &&
                configOptions?.displayMode === "barplot";
              const genePadding = trackOptionMap[`${curTrackModel.type}`]
                ? trackOptionMap[`${curTrackModel.type}`].getGenePadding
                : trackOptionMap["error"].getGenePadding;
              const placeFeatureData = featureArrange.arrange(
                data,
                track.visRegion,
                width,
                isHammockBarplot
                  ? 0
                  : typeof genePadding === "function"
                    ? // padding can depend on the track's options (label drawing)
                      (feature: any, xSpan: any) =>
                        genePadding(feature, xSpan, configOptions)
                    : genePadding,
                isHammockBarplot ? 0 : configOptions.hiddenPixels,
                configOptions.sortItems ? configOptions.sortItems : sortType,
                viewWindow,
              );

              const height =
                curTrackModel.type === "repeatmasker" ||
                curTrackModel.type === "rmskv2" ||
                curTrackModel.type === "bigbedcolor" ||
                curTrackModel.type === "rgbpeak" ||
                // ...so the track is as tall as its `height` option, not its
                // row count
                isHammockBarplot
                  ? configOptions?.height
                  : placeFeatureData.numRowsAssigned
                    ? getHeight(
                        placeFeatureData.numRowsAssigned,
                        curTrackModel,
                        configOptions,
                      )
                    : 40;

              if (!trackManagerState.current.caches[tid][dataIdx]) {
                trackManagerState.current.caches[tid][dataIdx] = {};
              }

              const scales = curTrackModel.type === "vcf"
                ? makeVcfColorScale(placeFeatureData.placements, configOptions)
                : undefined;

              trackManagerState.current.caches[tid][dataIdx]["placeFeature"] = {
                placements: placeFeatureData,
                height,
                numHidden: placeFeatureData.numHidden,
                scales,
              };
            }
          }
        }
      }
      return grouping;
    }
    return {};
  }
}
