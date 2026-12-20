import React, { useMemo } from "react";
import memoizeOne from "memoize-one";
import { getBedPadding, getHeight } from "./dynamicBedLayout";
import FeatureArranger from "../../../../models/FeatureArranger";
import { PixiAnnotation } from "../commonComponents/annotation/PixiAnnotation";
import TrackLegend from "../commonComponents/TrackLegend";
export const DEFAULT_OPTIONS = {
  color: "blue",
  color2: "red",
  rowHeight: 10,
  maxRows: 5,
  hiddenPixels: 0.5,
  speed: [5],
  playing: true,
  dynamicColors: [],
  useDynamicColors: false,
};

interface DynamicBedTrackProps {
  data: any[];
  visRegion: any;
  viewWindow: { start: number };
  width: number;
  options: any;
  trackModel: any;
  svgHeight?: any;
  updatedLegend?: any;
  dataIdx: number;
  windowWidth?: any;
  // Precomputed per-sub-track arrangement from GroupedTrackManager.getGroupScale
  // (`{ placements: FeaturePlacementResult[], height }`). When present the track
  // renders straight from it instead of arranging here.
  placeFeature?: any;
}

const DynamicBedTrackComponents: React.FC<DynamicBedTrackProps> = ({
  data,
  visRegion,
  viewWindow,
  width,
  options,
  trackModel,
  svgHeight,
  updatedLegend,
  placeFeature,
}) => {
  const featureArranger = useMemo(() => new FeatureArranger(), []);
  featureArranger.arrange = memoizeOne(featureArranger.arrange);

  // Prefer the arrangement computed once in GroupedTrackManager (the new format,
  // shared with every other track); fall back to arranging locally when it isn't
  // supplied (e.g. the standalone/embed path).
  const arrangeResults = useMemo(
    () =>
      placeFeature?.placements
        ? placeFeature.placements
        : (data ?? []).map((d) =>
            featureArranger.arrange(
              d,
              visRegion,
              width,
              (bed: any) => getBedPadding(bed, options.rowHeight),
              options.hiddenPixels,
              undefined,
              viewWindow,
            ),
          ),
    [data, visRegion, width, options, placeFeature],
  );

  const height =
    placeFeature?.height ??
    getHeight(arrangeResults, options.rowHeight, options.maxRows);
  if (svgHeight) {
    svgHeight.current = height;
  }
  if (updatedLegend) {
    updatedLegend.current = { height, trackModel };
  }

  return (
    <PixiAnnotation
      arrangeResults={arrangeResults}
      width={width}
      height={height}
      rowHeight={options.rowHeight}
      maxRows={options.maxRows}
      viewWindow={viewWindow}
      backgroundColor={options.backgroundColor}
      color={options.color}
      color2={options.color2}
      speed={options.speed}
      playing={options.playing}
      trackModel={trackModel}
      dynamicColors={options.dynamicColors}
      useDynamicColors={options.useDynamicColors}
    />
  );
};

export default DynamicBedTrackComponents;
