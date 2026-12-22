import React from "react";
// import Track from "./commonComponents/Track";
// import HoverTooltipContext from "./commonComponents/tooltip/HoverTooltipContext";
import Chromosomes from "../../genomeNavigator/Chromosomes";
import Ruler from "./Ruler";
import GenomicCoordinates from "../commonComponents/numerical/GenomicCoordinates";
// import TrackLegend from "./commonComponents/TrackLegend";

import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";
import LinearDrawingModel from "../../../../models/LinearDrawingModel";
import type { IOpenInterval } from "../../../../models/OpenInterval";
import TrackModel from "../../../../models/TrackModel";
import TrackLegend from "../commonComponents/TrackLegend";
import HoverToolTip from "../commonComponents/HoverToolTips/HoverToolTip";

// The track has 40 px, less than the genome navigator. Move the 15 px
// chromosome strip from y=5…20 to y=1…16, above the ticks at y=17…23.
const BAND_OFFSET = -4;
const RULER_Y = 23;
const HEIGHT = 40;

// The navigator names the regions. The ruler identifies the chromosome
// and displayed direction of each run of coordinates, even in an SVG.
function regionLabels({ viewRegion, width, viewWindow }: RulerVisualizerProps) {
  const context = viewRegion.getNavigationContext();
  if (!context._isRegionSet) return undefined;
  const model = new LinearDrawingModel(viewRegion, width);
  return viewRegion.getFeatureSegments(false).map(segment => {
    const span = context.convertFeatureSegmentToContextCoordinates(segment);
    const left = Math.max(viewWindow.start, model.baseToX(span.start));
    const right = Math.min(viewWindow.end, model.baseToX(span.end));
    const direction = segment.feature.getIsReverseStrand() ? "←" : "→";
    const label = segment.getLocus().chr + " " + direction;
    // Reserve a full em per character. Never shorten a chromosome ID.
    if (right - left < label.length * 11 + 8) return null;
    return (
      <text key={span.start} x={(left + right) / 2} y={16}
        className="svg-text-bg" textAnchor="middle" fontSize={11}>
        {label}
      </text>
    );
  });
}

/**
 * A ruler display.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */

interface RulerVisualizerProps {
  viewRegion: DisplayedRegionModel; // Region to visualize
  width: number; // The width of the ruler
  x?: number; // Optional x coordinate
  y?: number; // Optional y coordinate'
  genomeConfig?: any;
  viewWindow: IOpenInterval;
}
class RulerVisualizer extends React.PureComponent<RulerVisualizerProps> {
  constructor(props) {
    super(props);
    this.getTooltipContents = this.getTooltipContents.bind(this);
  }

  getTooltipContents(relativeX) {
    const { viewRegion, width } = this.props;
    return (
      <GenomicCoordinates viewRegion={viewRegion} width={width} x={relativeX} />
    );
  }

  render() {
    const { viewRegion, width } = this.props;
    const genomeConfig = this.props.genomeConfig;

    return (
      <svg width={width} height={HEIGHT} style={{ display: "block" }}>
        <Chromosomes
          genomeConfig={genomeConfig}
          viewRegion={viewRegion}
          width={width}
          y={BAND_OFFSET}
          hideChromName={true}
          bandLabels={regionLabels(this.props)}
        />
        <Ruler
          viewRegion={viewRegion}
          viewWindow={this.props.viewWindow}
          width={width}
          y={RULER_Y}
        />
      </svg>
    );
  }
}

// const Visualizer = withCurrentGenome(RulerVisualizer);
interface RulerComponentProps {
  viewRegion: DisplayedRegionModel; // Region to visualize
  width: number; // The width of the ruler
  x?: number; // Optional x coordinate
  y?: number; // Optional y coordinate'
  genomeConfig?: any;
  trackModel: TrackModel;
  selectedRegion: DisplayedRegionModel;
  updatedLegend: any;
  options: any;
  viewWindow: IOpenInterval;
  windowWidth: number;
  legendWidth: number;
}
class RulerComponent extends React.Component<RulerComponentProps> {
  render() {
    const legendProps = {
      height: HEIGHT,
      trackModel: this.props.trackModel,
      trackViewRegion: this.props.viewRegion,
      selectedRegion: this.props.selectedRegion,
      trackWidth: this.props.width,
      forceSvg: this.props.options.forceSvg,
      legendWidth: this.props.legendWidth,
    };
    if (this.props.updatedLegend) {
      this.props.updatedLegend.current = legendProps;
    }
    const legend =
      this.props.options.forceSvg || this.props.options.packageVersion ? (
        <TrackLegend {...legendProps} />
      ) : null;
    const forceSvg = this.props.options.forceSvg;

    let curParentStyle: any = forceSvg
      ? {
          position: "relative",

          overflow: "hidden",
          width: this.props.windowWidth,
        }
      : {};
    let curEleStyle: any = forceSvg
      ? {
          position: "relative",
          transform: `translateX(${-this.props.viewWindow.start}px)`,
        }
      : {};

    let hoverStyle: any = this.props.options.packageVersion
      ? { marginLeft: 120 }
      : {};

    return (
      <React.Fragment>
        {!forceSvg ? (
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              position: "absolute",
              zIndex: 3,
              ...hoverStyle,
            }}
          >
            <HoverToolTip
              data={new Array()}
              windowWidth={this.props.width}
              trackType={"ruler"}
              height={HEIGHT}
              viewRegion={this.props.viewRegion}
            />
          </div>
        ) : (
          ""
        )}
        <div style={{ display: "flex", ...curParentStyle }}>
          {forceSvg || this.props.options.packageVersion ? legend : ""}
          <div
            style={{
              ...curEleStyle,
            }}
          >
            <RulerVisualizer
              genomeConfig={this.props.genomeConfig}
              viewRegion={this.props.viewRegion}
              viewWindow={this.props.viewWindow}
              width={this.props.width}
            />
          </div>
        </div>
      </React.Fragment>
    );
  }
}
export default RulerComponent;
