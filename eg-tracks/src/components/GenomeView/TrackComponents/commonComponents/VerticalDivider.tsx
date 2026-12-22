import React from "react";
import LinearDrawingModel from "../../../../models/LinearDrawingModel";
import type DisplayedRegionModel from "../../../../models/DisplayedRegionModel";

interface VerticalDividerProps {
  visData: {
    visRegion: DisplayedRegionModel;
    viewWindowRegion: DisplayedRegionModel;
    viewWindow: { getLength: () => number };
  };
}

const VerticalDivider: React.FC<VerticalDividerProps> = ({ visData }) => {
  const { visRegion, viewWindowRegion, viewWindow } = visData;
  if (!visRegion?.getFeatureSegments) return null;
  const model = new LinearDrawingModel(viewWindowRegion, viewWindow.getLength());
  let positions: number[];
  try {
    positions = model.regionDividers(visRegion);
  } catch {
    return null;
  }
  return <>
    {positions.map(x => (
      <div key={x} style={{
        borderRight: "1px solid gray", position: "absolute", top: 0,
        left: x, height: "100%", pointerEvents: "none",
      }} />
    ))}
  </>;
};

export default VerticalDivider;
