import React from "react";
import { OmeroSvgVisualizer } from "./OmeroSvgVisualizer";
import OmeroHtmlVisualizer from "./OmeroHtmlVisualizer";

import { AnnotationDisplayModes } from "../../../../trackConfigs/config-menu-models.tsx/DisplayModes";
import OpenInterval from "../../../../models/OpenInterval";

export { MAX_NUMBER_THUMBNAILS, THUMBNAIL_PADDING } from "./OmeroSvgVisualizer";
export const DEFAULT_OPTIONS = {
  imageHeight: [73],
  backgroundColor: "var(--bg-color)",
  fetchViewWindowOnly: true,
  imageAspectRatio: 1.315,
  displayMode: AnnotationDisplayModes.FULL,
  height: 40,
};

interface OmeroTrackProps {
  data: { images: any[] }[];
  options: typeof DEFAULT_OPTIONS;
  viewWindow: { start: number; end: number };
  trackModel: any;
  forceSvg: boolean;
  width: number;
  layoutModel: any;
  isThereG3dTrack: boolean;
  onSetImageInfo: any;
  heightObj: any;
}

class OmeroTrackComponents extends React.PureComponent<OmeroTrackProps> {
  constructor(props: OmeroTrackProps) {
    super(props);
  }

  render() {
    const {
      trackModel,
      data,
      forceSvg,
      options,
      viewWindow,
      width,
      layoutModel,
      isThereG3dTrack,
      onSetImageInfo,
      heightObj,
    } = this.props;

    // Density tracks are handled by the numerical renderer before this component.
    return forceSvg ? (
      <OmeroSvgVisualizer
        data={data}
        viewWindow={new OpenInterval(viewWindow.start, viewWindow.end)}
        width={width}
        thumbnailHeight={options.imageHeight[0]}
        height={heightObj.trackHeight}
        trackModel={trackModel}
        imageAspectRatio={options.imageAspectRatio}
      />
    ) : (
      <OmeroHtmlVisualizer
        data={data}
        viewWindow={new OpenInterval(viewWindow.start, viewWindow.end)}
        thumbnailHeight={options.imageHeight[0]}
        height={heightObj.trackHeight}
        trackModel={trackModel}
        imageAspectRatio={options.imageAspectRatio}
        layoutModel={layoutModel}
        isThereG3dTrack={isThereG3dTrack}
        onSetImageInfo={onSetImageInfo}
      />
    );
  }
}

export default OmeroTrackComponents;
