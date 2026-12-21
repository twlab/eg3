import { InteractionGenome, InteractionViews } from "../../../../lib/InteractionViews";
import React, { JSX, useContext, useLayoutEffect, useMemo, useRef } from "react";
import isEqual from "lodash/isEqual";
import { scaleLinear } from "d3-scale";
import percentile from "percentile";

import Heatmap from "./Heatmap";
import { ArcDisplay } from "./ArcDisplay";
import { CubicCurveDisplay } from "./CubicCurveDisplay";
import { SquareDisplay } from "./SquareDisplay";

// import Track, { PropsFromTrackContainer } from "../commonComponents/Track";
// import TrackLegend from "../commonComponents/TrackLegend";

import { InteractionDisplayMode } from "../../../../trackConfigs/config-menu-models.tsx/DisplayModes";
import { FeaturePlacer } from "../../../../models/getXSpan/FeaturePlacer";
import { GenomeInteraction } from "../../../../getRemoteData/GenomeInteraction";
import { ScaleChoices } from "../../../../models/ScaleChoices";
import TrackModel from "../../../../models/TrackModel";
import OpenInterval from "../../../../models/OpenInterval";
import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";
import {
  BinSize,
  NormalizationMode,
} from "../../../../getRemoteData/HicDataModes";
import TrackLegend from "../commonComponents/TrackLegend";

const TOP_PADDING = 2;

interface InteractionTrackProps {
  data: GenomeInteraction[];
  options: {
    color: string;
    color2?: string;
    backgroundColor?: string;
    displayMode: InteractionDisplayMode;
    binSize?: number;
    scoreScale?: string;
    scalePercentile?: number;
    scoreMax?: number;
    scoreMin?: number;
    height: number;
    lineWidth?: number;
    greedyTooltip?: boolean;
    fetchViewWindowOnly?: boolean;
    maxValueFilter?: number;
    minValueFilter?: number;
    bothAnchorsInView?: boolean;
    clampHeight?: boolean;
    getNumLegend?: any;
    forceSvg?: boolean;
  };
  dataIdx?: number;
  forceSvg?: boolean;
  getBeamRefs?: any;
  onSetAnchors3d?: any;
  isThereG3dTrack?: boolean;
  trackModel: TrackModel; // Track metadata
  width: number; // Width of the visualizer
  viewWindow: OpenInterval; // Visible portion of the visualizer
  visRegion: DisplayedRegionModel;
  updatedLegend: any;
  initialLoad?: boolean;
  windowWidth: number;
  legendWidth: number;
}

export const DEFAULT_OPTIONS = {
  color: "#B8008A",
  color2: "#006385",
  backgroundColor: "var(--bg-color)",
  displayMode: InteractionDisplayMode.HEATMAP,
  scoreScale: ScaleChoices.AUTO,
  scoreMax: 10,
  scalePercentile: 95,
  scoreMin: 0,
  height: 300,
  lineWidth: 1,
  greedyTooltip: false,
  fetchViewWindowOnly: false,
  bothAnchorsInView: false,
  isThereG3dTrack: false,
  clampHeight: false,
  // for hic
  binSize: BinSize.AUTO,
  normalization: NormalizationMode.NONE,
};

const InteractionTrackComponent: React.FC<InteractionTrackProps> = (props) => {
  const currentViewDataIdx = useRef(0);

  const currentScale: any = useRef(null);
  const currentViewWindow = useRef({ start: 0, end: 1 });
  const currentVisualizer = useRef(null);
  const currentViewOptions = useRef<any>({});

  const featurePlacer = useMemo(() => new FeaturePlacer(), []);

  const placeInteractions = useMemo(() => {
    return (
      interactions: GenomeInteraction[],
      region: DisplayedRegionModel,
      width: number,
    ) => {
      return featurePlacer.placeInteractions(interactions, region, width);
    };
  }, [featurePlacer]);

  const computeScale = useMemo(() => {
    return (data: GenomeInteraction[], options: any, magnitude: boolean) => {
      const { scoreScale, scoreMin, scoreMax, height, scalePercentile } =
        options;
      // Safety check: handle null, undefined, or empty data
      const safeData = data || [];
      if (scoreScale === ScaleChoices.AUTO) {
        const value = (item: GenomeInteraction) => magnitude ? Math.abs(item.score) : item.score;
        const item = percentile(scalePercentile!, safeData, value);
        const maxScore = safeData.length > 0 ? value(item as GenomeInteraction) : 10;
        return {
          opacityScale: scaleLinear()
            .domain([0, maxScore])
            .range([0, 1])
            .clamp(true),
          heightScale: scaleLinear()
            .domain([0, maxScore])
            .range([0, height - TOP_PADDING])
            .clamp(true),
          min: 0,
          max: maxScore,
        };
      } else {
        if (scoreMin! >= scoreMax!) {
          return {
            opacityScale: scaleLinear()
              .domain([scoreMax! - 1, scoreMax!])
              .range([0, 1])
              .clamp(true),
            heightScale: scaleLinear()
              .domain([scoreMax! - 1, scoreMax!])
              .range([0, height - TOP_PADDING])
              .clamp(true),
            min: scoreMax! - 1,
            max: scoreMax,
          };
        }
        return {
          opacityScale: scaleLinear()
            .domain([scoreMin!, scoreMax!])
            .range([0, 1])
            .clamp(true),
          heightScale: scaleLinear()
            .domain([scoreMin!, scoreMax!])
            .range([0, height - TOP_PADDING])
            .clamp(true),
          min: scoreMin,
          max: scoreMax,
        };
      }
    };
  }, []);

  //   showTooltip(event: React.MouseEvent, interaction: GenomeInteraction) {
  //     const tooltip = (
  //       <Tooltip pageX={event.pageX} pageY={event.pageY} ignoreMouse={true}>
  //         <div>
  //           <div>Locus1: {interaction.locus1.toString()}</div>
  //           <div>Locus2: {interaction.locus2.toString()}</div>
  //           <div>Score: {interaction.score}</div>
  //         </div>
  //       </Tooltip>
  //     );
  //     this.props.onShowTooltip(tooltip);
  //   }

  //   hideTooltip() {
  //     this.props.onHideTooltip();
  //   }

  const filterData = useMemo(() => {
    return (data: GenomeInteraction[], options: any): GenomeInteraction[] => {
      if (!data) {
        return [];
      }
      const { minValueFilter, maxValueFilter } = options;
      let filteredData: GenomeInteraction[] = [];
      if (maxValueFilter && !isNaN(maxValueFilter)) {
        filteredData = data.filter((d) => d.score <= maxValueFilter);
      } else {
        filteredData = data;
      }
      if (minValueFilter && !isNaN(minValueFilter)) {
        filteredData = filteredData.filter((d) => d.score >= minValueFilter);
      }
      return filteredData;
    };
  }, []);

  const {
    data,
    trackModel,
    visRegion,
    width,
    viewWindow,
    options,
    forceSvg,
    getBeamRefs,
    onSetAnchors3d,
    isThereG3dTrack,
    updatedLegend,
    dataIdx,
    initialLoad,
    legendWidth,
  } = props;

  const filteredData = useMemo(() => filterData(data, options), [filterData, data, options]);
  const views = useContext(InteractionViews);
  const genome = useContext(InteractionGenome);
  useLayoutEffect(() => {
    if (!genome || !views || forceSvg || options.forceSvg) return;
    return views.register({
      id: String(trackModel.id), model: trackModel, genome, data: filteredData,
      region: visRegion, width, window: viewWindow,
    });
  }, [views, genome, forceSvg, options.forceSvg, trackModel, filteredData, visRegion, width, viewWindow]);
  // A colored row can carry negative scores. Scale their magnitudes but
  // keep signs for filtering, tooltips, fallback colors and the views.
  const magnitude = trackModel.type === "longrangecolor";
  const scales = computeScale(filteredData, options, magnitude);

  let interactionData = placeInteractions(filteredData, visRegion, width);

  let visualizer;

  if (
    initialLoad ||
    options.forceSvg ||
    !isEqual(viewWindow, currentViewWindow.current) ||
    !isEqual(options, currentViewOptions.current) ||
    dataIdx !== currentViewDataIdx.current
  ) {
    const visualizerProps = {
      placedInteractions: interactionData,
      viewWindow,
      options,
      width,
      height: options.height,
      opacityScale: magnitude ? (score: number) => scales.opacityScale(Math.abs(score)) : scales.opacityScale,
      heightScale: magnitude ? (score: number) => scales.heightScale(Math.abs(score)) : scales.heightScale,
      color: options.color,
      color2: options.color2,
      lineWidth: options.lineWidth,
      binSize: options.binSize,
      onSetAnchors3d,
      forceSvg,
      greedyTooltip: options.greedyTooltip,
      bothAnchorsInView: options.bothAnchorsInView,
      fetchViewWindowOnly: options.fetchViewWindowOnly,
      isThereG3dTrack,
      clampHeight: options.clampHeight,
      legendWidth: legendWidth,
      windowWidth: props.windowWidth,
    };

    const legendProps = {
      trackModel,
      height: options.height,
      axisScale:
        options.displayMode === InteractionDisplayMode.FLATARC
          ? scales.heightScale
          : undefined,
      forceSvg,
      legendWidth: legendWidth,
    };

    if (updatedLegend) {
      updatedLegend.current = legendProps;
    }

    const legend = forceSvg ? <TrackLegend {...legendProps} /> : null;

    switch (options.displayMode) {
      case InteractionDisplayMode.HEATMAP:
        visualizer = (
          <Heatmap
            {...visualizerProps}
            getBeamRefs={getBeamRefs}
            legend={legend}
          />
        );
        break;
      case InteractionDisplayMode.FLATARC:
        visualizer = <CubicCurveDisplay {...visualizerProps} legend={legend} />;
        break;
      case InteractionDisplayMode.ARC:
        visualizer = <ArcDisplay {...visualizerProps} legend={legend} />;
        break;
      case InteractionDisplayMode.SQUARE:
        visualizer = <SquareDisplay {...visualizerProps} legend={legend} />;
        break;
      default:
        visualizer = <ArcDisplay {...visualizerProps} legend={legend} />;
    }
    currentVisualizer.current = visualizer;
    currentViewWindow.current = viewWindow;

    currentScale.current = scales;
    currentViewOptions.current = { ...options };
  } else {
    visualizer = currentVisualizer.current;
  }

  return visualizer;
};

export default InteractionTrackComponent;
