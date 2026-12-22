import React from "react";
import PropTypes from "prop-types";

import Chromosomes from "./Chromosomes";
import Ruler from "./Ruler";
import RegionSetOverview from "./RegionSetOverview";
import SelectedRegionBox from "./SelectedRegionBox";

import { SelectableGenomeArea } from "./SelectableGenomeArea";
import { RegionPanTracker } from "./RegionPanTracker";

import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import { MouseButton } from "../../../models/util";
import OpenInterval from "../../../models/OpenInterval";

import "./MainPane.css";

const WHEEL_ZOOM_SPEED = 0.2;
const RULER_Y = 30;
// Keep the name below the coordinate labels, including when a tick lands
// over the middle of a chromosome. Leave room for descenders at the bottom.
const CHROMOSOME_LABEL_Y = RULER_Y + 28;
const SVG_HEIGHT = CHROMOSOME_LABEL_Y + 4;

interface GenomeViewerProps {
  containerWidth: number;
  viewRegion: DisplayedRegionModel;
  selectedRegion: DisplayedRegionModel;
  onNewViewRequested: any;
  onRegionSelected: any;
  onZoom: any;
  genomeConfig: any;
}
// const PrimaryGenomeChromosomes = withCurrentGenome(Chromosomes);

/**
 * The main pane of the genome navigator.  Manages child components and listens for events that modify the view region.
 *
 * @author Silas Hsu
 */
class MainPane extends React.Component<GenomeViewerProps> {
  static propTypes = {
    containerWidth: PropTypes.number.isRequired, // The width of the pane
    viewRegion: PropTypes.instanceOf(DisplayedRegionModel).isRequired, // The current view
    /**
     * The region that the tracks are displaying
     */
    selectedRegion: PropTypes.instanceOf(DisplayedRegionModel).isRequired,

    /**
     * Called when the user selects a new region to display.  Has the signature
     *     (newStart: number, newEnd: number): void
     *         `newStart`: the nav context coordinate of the start of the selected interval
     *         `newEnd`: the nav context coordinate of the end of the selected interval
     */
    onRegionSelected: PropTypes.func,

    /**
     * Called when the user wants to view a new region.
     *     (newStart: number, newEnd: number): void
     *         `newStart`: the nav context coordinate of the start of the interval for the pane to display next
     *         `newEnd`: the nav context coordinate of the end of the interval for the pane to display next
     */
    onNewViewRequested: PropTypes.func,

    /**
     * Called when the view should be zoomed.  Has the signature
     *     (amount: number, focusPoint: number)
     *         `amount`: amount to zoom
     *          `focusPoint`: focal point of the zoom, which is where the mouse was as % of the width of the SVG.
     */
    onZoom: PropTypes.func.isRequired,
  };

  static defaultProps = {
    onRegionSelected: () => undefined,
    onNewView: () => undefined,
  };

  constructor(props) {
    super(props);
    this.mousewheel = this.mousewheel.bind(this);
  }

  componentRef: any = React.createRef();

  componentDidMount() {
    if (this.componentRef.current) {
      this.componentRef.current.addEventListener("wheel", this.mousewheel);
    }
  }

  componentWillUnmount() {
    if (this.componentRef.current) {
      this.componentRef.current.removeEventListener("wheel", this.mousewheel);
    }
  }

  /**
   * Zooms the view depending on the user's mousewheel action
   *
   * @param {React.SyntheticEvent} event - a wheel event fired from within this pane
   */
  mousewheel(event) {
    event.preventDefault();
    let paneWidth =
      event.currentTarget.clientWidth ||
      event.currentTarget.parentNode.clientWidth;
    const focusPoint = (event.clientX - event.currentTarget.getBoundingClientRect().left) / paneWidth;
    if (event.deltaY > 0) {
      // Mouse wheel turned towards user, or spun downwards -- zoom out
      this.props.onZoom(1 + WHEEL_ZOOM_SPEED, focusPoint);
    } else if (event.deltaY < 0) {
      // Zoom in
      this.props.onZoom(1 - WHEEL_ZOOM_SPEED, focusPoint);
    }
  }

  /**
   * Places a <svg> and children that draw things.
   *
   * @override
   */
  render() {
    const {
      containerWidth,
      viewRegion,
      selectedRegion,
      onNewViewRequested,
      onRegionSelected,
      genomeConfig,
    } = this.props;
    if (containerWidth === 0) {
      if (process.env.NODE_ENV !== "test") {
        console.warn("Cannot render with a width of 0");
      }
      return null;
    }

    const isSet = viewRegion.getNavigationContext()._isRegionSet;
    const height = isSet ? 48 : SVG_HEIGHT;
    // Order of components matters; components listed later will be drawn IN FRONT of ones listed before
    return (
      <RegionPanTracker
        className={isSet ? "MainPane eg-set-overview" : "MainPane MainPane-opaque"}
        mouseButton={MouseButton.RIGHT}
        onViewDrag={onNewViewRequested}
        panRegion={viewRegion}
      >
        <SelectableGenomeArea
          selectableRegion={viewRegion}
          dragLimits={new OpenInterval(0, containerWidth)}
          y={0}
          height={height}
          onRegionSelected={onRegionSelected}
        >
          <svg
            width={containerWidth}
            height={height}
            onContextMenu={(event) => event.preventDefault()}
            style={isSet ? undefined : { outline: "1px solid black" }}
            ref={this.componentRef}
          >
            {isSet ? (
              <RegionSetOverview viewRegion={viewRegion} width={containerWidth} height={height} />
            ) : (
              <>
                <Chromosomes
                  genomeConfig={genomeConfig}
                  viewRegion={viewRegion}
                  width={containerWidth}
                  y={0}
                  labelOffset={CHROMOSOME_LABEL_Y}
                  x={0}
                />
                <Ruler viewRegion={viewRegion} width={containerWidth} y={RULER_Y} x={0} />
              </>
            )}
            <SelectedRegionBox
              setHeight={isSet ? height : undefined}
              width={containerWidth}
              viewRegion={viewRegion}
              selectedRegion={selectedRegion}
              onNewViewRequested={onNewViewRequested}
              y={0}
              x={0}
            />
          </svg>
        </SelectableGenomeArea>
      </RegionPanTracker>
    );
  }
}

export default MainPane;
