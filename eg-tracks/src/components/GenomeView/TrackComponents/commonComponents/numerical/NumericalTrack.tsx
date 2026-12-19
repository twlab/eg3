import React, { useMemo } from "react";
import { numericalAxis, numericalBounds } from "./NumericalScale";
import { RenderTypes, DesignRenderer } from "../art/DesignRenderer";
import { NumericalDisplayModes } from "../../../../../trackConfigs/config-menu-models.tsx/DisplayModes";
import { DefaultAggregators } from "../../../../../models/FeatureAggregator";
import { ScaleChoices } from "../../../../../models/ScaleChoices";
import { NumericalAggregator } from "./NumericalAggregator";

import TrackLegend from "../TrackLegend";
import HoverToolTip from "../HoverToolTips/HoverToolTip";

interface NumericalTrackProps {
  data?: Array<any>;
  unit?: string;
  options?: any;
  isLoading?: boolean;
  error?: any;
  trackModel?: any;
  groupScale?: any;
  viewWindow?: any;
  viewRegion?: any;
  width?: any;
  forceSvg?: any;

  xvaluesData?: Array<any>;
  dataIdx: number;
  initialLoad;
  updatedLegend?: any;
  windowWidth?: number;
  legendWidth: number;
}
export const DEFAULT_OPTIONS = {
  aggregateMethod: DefaultAggregators.types.MEAN,
  displayMode: NumericalDisplayModes.AUTO,
  height: 40,
  color: "blue",
  colorAboveMax: "red",
  color2: "darkorange",
  color2BelowMin: "darkgreen",
  yScale: ScaleChoices.AUTO,
  yMax: 10,
  yMin: 0,
  smooth: 0,
  ensemblStyle: false,
  backgroundColor: "var(--bg-color)",
};

const AUTO_HEATMAP_THRESHOLD = 21; // If pixel height is less than this, automatically use heatmap

/**
 * Track specialized in showing numerical data.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
const NumericalTrack: React.FC<NumericalTrackProps> = (props) => {
  const {
    data, viewRegion, width, trackModel, unit, options, forceSvg,
    updatedLegend, groupScale, xvaluesData, viewWindow, windowWidth, legendWidth,
  } = props;
  const { height, color, color2, colorAboveMax, color2BelowMin, displayMode } = options;
  const aggregator = useMemo(() => new NumericalAggregator(), []);
  const [forward = [], reverse = [], hasReverse] =
    xvaluesData ?? aggregator.xToValueMaker(data, viewRegion, width, options);
  const groupId = options.group ?? trackModel?.options?.group;
  const group = groupId && groupScale?.[groupId];
  const { min, max } = numericalBounds(forward, reverse, viewWindow, options, group);
  const axisScale = useMemo(() => numericalAxis(min, max, height), [min, max, height]);
  const isDrawingBars =
    displayMode === NumericalDisplayModes.AUTO || displayMode === "density"
      ? height >= AUTO_HEATMAP_THRESHOLD
      : displayMode === NumericalDisplayModes.BAR;

  const legendProps = {
    trackModel, height, axisScale, axisLegend: unit, label: options.label, forceSvg, legendWidth,
  };
  if (updatedLegend) updatedLegend.current = legendProps;

  return (
    <>
      {!forceSvg && (
        <div
          style={{
            display: "flex",
            position: "absolute",
            zIndex: 3,
            marginLeft: options.packageVersion ? legendWidth : undefined,
          }}
        >
          <HoverToolTip
            data={forward}
            data2={reverse}
            windowWidth={width}
            trackType="numerical"
            trackModel={trackModel}
            height={height}
            viewRegion={viewRegion}
            unit={unit}
            hasReverse={hasReverse}
            options={options}
            legendWidth={legendWidth}
          />
        </div>
      )}
      <div style={{
        display: "flex",
        ...(forceSvg && { position: "relative", overflow: "hidden", width: windowWidth }),
      }}>
        {(forceSvg || options.packageVersion) && (
          <div style={{ display: "flex" }}>
            <TrackLegend {...legendProps} />
          </div>
        )}
        <div style={forceSvg ? {
          position: "relative",
          transform: `translateX(${-viewWindow.start}px)`,
        } : undefined}>
          <ValuePlot
            forward={forward}
            reverse={hasReverse ? reverse : undefined}
            axisScale={axisScale}
            height={height}
            color={color}
            color2={color2}
            colorAboveMax={colorAboveMax}
            color2BelowMin={color2BelowMin}
            isDrawingBars={isDrawingBars}
            forceSvg={forceSvg}
            width={width}
          />
        </div>
      </div>
    </>
  );
};

// Panning can reuse the plot while the bins and domain stay unchanged.
// Use a single surface for both signs to avoid rounding two canvas heights
// independently or adding a separator pixel to the exported geometry.
const ValuePlot = React.memo(function ValuePlot({
  forward, reverse, axisScale, height, color, color2,
  colorAboveMax, color2BelowMin, isDrawingBars, forceSvg, width,
}: {
  forward: (number | null)[];
  reverse?: (number | null)[];
  axisScale: ReturnType<typeof numericalAxis>;
  height: number;
  color: string;
  color2: string;
  colorAboveMax: string;
  color2BelowMin: string;
  isDrawingBars: boolean;
  forceSvg?: boolean;
  width: number;
}) {
  const [max, min] = axisScale.domain();
  const zero = axisScale(0);
  function renderPixel(value: number | null, x: number) {
    if (!value || !Number.isFinite(value)) return null;
    const positive = value > 0;
    const fill = positive ? color : color2;
    const y = axisScale(value);
    const barHeight = Math.abs(zero - y);
    if (!barHeight) return null;
    if (!isDrawingBars) {
      const extent = Math.abs(zero - axisScale(positive ? max : min));
      return (
        <rect key={x} x={x} y={positive ? 0 : zero} width={1}
          height={positive ? zero : height - zero} fill={fill} fillOpacity={barHeight / extent} />
      );
    }
    const top = Math.min(y, zero);
    if (value > max || value < min) {
      const tip = Math.min(5, barHeight);
      return (
        <g key={x}>
          <rect x={x} y={positive ? top + tip : top} width={1} height={barHeight - tip} fill={fill} />
          <rect x={x} y={positive ? top : y - tip} width={1} height={tip}
            fill={positive ? colorAboveMax : color2BelowMin} />
        </g>
      );
    }
    return <rect key={x} x={x} y={top} width={1} height={barHeight} fill={fill} />;
  }

  if (!forward.length) return <div style={{ width, height }} />;
  return (
    <DesignRenderer
      type={forceSvg ? RenderTypes.SVG : RenderTypes.CANVAS}
      width={forward.length}
      height={height}
      forceSvg={forceSvg}
    >
      {forward.map(renderPixel)}
      {reverse?.map(renderPixel)}
      {min < 0 && max > 0 && (
        <rect x={0} y={zero - 0.5} width={forward.length} height={1} fill="gray" fillOpacity={0.3} />
      )}
    </DesignRenderer>
  );
});

export default NumericalTrack;
