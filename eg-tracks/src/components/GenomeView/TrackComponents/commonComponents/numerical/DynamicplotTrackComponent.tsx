import React, { useMemo } from "react";
import _ from "lodash";
import { numericalAxis, visibleBounds } from "./NumericalScale";
import { DefaultAggregators } from "../../../../../models/FeatureAggregator";
import { ScaleChoices } from "../../../../../models/ScaleChoices";
import { PixiScene } from "./PixiScene";

export const DEFAULT_OPTIONS = {
  aggregateMethod: DefaultAggregators.types.MEAN,
  height: 80,
  yScale: ScaleChoices.AUTO,
  yMax: 10,
  yMin: 0,
  smooth: 0,
  color: "blue",
  backgroundColor: "white",
  playing: true,
  speed: [10],
  dynamicColors: [],
  useDynamicColors: false,
  dynamicLabels: [],
};

import TrackModel from "../../../../../models/TrackModel";
import HoverToolTip from "../HoverToolTips/HoverToolTip";
import { NumericalAggregator } from "./NumericalAggregator";

interface Options {
  aggregateMethod: string;
  height: number;
  yScale: string;
  yMax: number;
  yMin: number;
  smooth: number;
  color: string;
  backgroundColor: string;
  playing: boolean;
  speed: number[];
  steps?: number;
  dynamicColors: string[];
  useDynamicColors: boolean;
  dynamicLabels: string[];
}

interface ViewRegion {
  // Replace with actual structure
}

interface DynamicplotTrackProps {
  data: any[]; // Replace 'any' with the actual type if known
  unit?: string;
  options: Options;
  isLoading?: boolean;
  error?: any;
  viewRegion: any;
  viewWindow: any;
  trackModel: TrackModel;
  width: number;
  updatedLegend: any;
  xvaluesData?: Array<Array<number | null>>;
  dataIdx: number;
  initialLoad?: any;
  windowWidth?: number;
  legendWidth?: number;
}

const DynamicplotTrackComponent: React.FC<DynamicplotTrackProps> = (props) => {
  const {
    data,
    viewRegion,
    width,
    trackModel,
    unit,
    options,
    viewWindow,
    updatedLegend,
    xvaluesData,
    legendWidth,
  } = props;

  const {
    height,
    color,
    backgroundColor,
    playing,
    speed,
    steps,
    dynamicLabels,
    dynamicColors,
    useDynamicColors,
  } = options;

  const aggregator = useMemo(() => new NumericalAggregator(), []);

  const xToValue = xvaluesData ?? data.map((frame) =>
    aggregator.dynamicValues(frame, viewRegion, width, options),
  );
  const xToValueZipped = useMemo(() => _.zip<number | null>(...xToValue), [xToValue]);
  const labels = useMemo(() => dynamicLabels?.length
    ? dynamicLabels
    : trackModel.tracks?.map((member) => member.options?.label || member.label || member.name),
    [dynamicLabels, trackModel.tracks],
  );

  // Use one axis for the whole animation. Cached regions on either side of the
  // viewport should neither move the labels nor change the visible range.
  const scales = useMemo(() => {
    let min = 0;
    let max = 0;
    const { yMin, yMax, yScale } = options;
    if (yScale === ScaleChoices.FIXED && Number.isFinite(yMin) && Number.isFinite(yMax) && yMin < yMax) {
      min = yMin;
      max = yMax;
    } else {
      for (const frame of xToValue) {
        const bounds = visibleBounds(frame, frame, viewWindow);
        min = Math.min(min, bounds.min);
        max = Math.max(max, bounds.max);
      }
      if (min === max) max = 1;
    }
    return { min, max, valueToY: numericalAxis(min, max, height) };
  }, [xToValue, viewWindow.start, viewWindow.end, height, options.yScale, options.yMin, options.yMax]);

  if (updatedLegend) {
    updatedLegend.current = {
      trackModel,
      height,
      axisScale: scales.valueToY as any,
      axisLegend: unit,
      legendWidth,
    };
  }

  return (
    <React.Fragment>
      <div
        style={{
          display: "flex",
          flexDirection: "row",
          position: "absolute",
          zIndex: 3,
        }}
      >
        <HoverToolTip
          data={xToValue}
          windowWidth={width}
          trackType={"dynamic"}
          trackModel={trackModel}
          height={height}
          viewRegion={viewRegion}
          unit={unit}
          hasReverse={true}
          options={options}
        />
      </div>
      <PixiScene
        xToValue={xToValueZipped}
        scales={scales}
        width={width}
        height={height}
        steps={steps}
        color={color}
        backgroundColor={backgroundColor}
        playing={playing}
        speed={speed}
        dynamicLabels={labels}
        viewWindow={viewWindow}
        dynamicColors={dynamicColors}
        useDynamicColors={useDynamicColors}
      />
    </React.Fragment>
  );
};

export default DynamicplotTrackComponent;
