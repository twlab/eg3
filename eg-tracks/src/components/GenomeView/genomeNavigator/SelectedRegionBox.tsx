import React from "react";
import PropTypes from "prop-types";

import { TranslatableG } from "../TrackComponents/geneAnnotationTrackComponents/TranslatableG";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import LinearDrawingModel from "../../../models/LinearDrawingModel";

const BOX_HEIGHT = 40;
const GOTO_BUTTON_WIDTH = 36;
const GOTO_BUTTON_HEIGHT = 38;
const GOTO_LABEL_HEIGHT = 11;

const GOTO_BUTTON_Y = BOX_HEIGHT / 2 - GOTO_BUTTON_HEIGHT / 2;
const LABEL_Y = GOTO_BUTTON_Y + GOTO_BUTTON_HEIGHT / 2 + 3;
const LABEL_X_PADDING = 15;

const BOX_STYLE = {
  stroke: "#090",
  fill: "#0f0",
  fillOpacity: 0.25,
};

const TEXT_STYLE = {
  fontSize: GOTO_LABEL_HEIGHT,
  fontStyle: "italic",
};

/**
 * A box that shows the currently selected region, or a GOTO button if the currently selected region is out of view.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */

interface SelectedRegionBoxProps {
  setHeight?: number;
  viewRegion: DisplayedRegionModel; // Entire region being visualized
  width: number; // Draw width of the view region
  selectedRegion: DisplayedRegionModel; // Region that is selected
  /**
   * Called when the user presses the "GOTO" button to quickly scroll the view to the selected track region.
   * @param newStart - the nav context coordinate of the start of the interval to scroll to
   * @param newEnd - the nav context coordinate of the end of the interval to scroll to
   */
  onNewViewRequested: (newStart: number, newEnd: number) => void; // Function that takes arguments [number, number]
  x?: any;
  y?: any;
}
class SelectedRegionBox extends React.Component<SelectedRegionBoxProps> {
  static propTypes = {
    viewRegion: PropTypes.instanceOf(DisplayedRegionModel).isRequired, // Entire region being visualized
    width: PropTypes.number.isRequired, // Draw width of the view region
    selectedRegion: PropTypes.instanceOf(DisplayedRegionModel).isRequired, // Region that is selected

    /**
     * Called when the user presses the "GOTO" button to quicky scroll the view to the selected track region.
     *     (newStart: number, newEnd: number): void
     *         `newStart`: the nav context coordinate of the start of the interval to scroll to
     *         `newEnd`: the nav context coordinate of the end of the interval to scroll to
     */
    onNewViewRequested: PropTypes.func.isRequired, // Function that takes arguments [number, number]
  };

  constructor(props) {
    super(props);
    this.gotoPressed = this.gotoPressed.bind(this);
  }

  /**
   * Handle a press of the GOTO button.  Calculates a new view and propagates it to this component's parent.
   *
   * @param {React.SyntheticEvent} event - event fired from the GOTO button
   */
  gotoPressed(event) {
    let selectedRegion = this.props.selectedRegion.getContextCoordinates();
    let halfWidth = 0;
    if (
      this.props.selectedRegion.getWidth() < this.props.viewRegion.getWidth()
    ) {
      halfWidth = this.props.viewRegion.getWidth() * 0.5;
    } else {
      halfWidth = this.props.selectedRegion.getWidth() * 3;
    }
    let regionCenter = (selectedRegion.end + selectedRegion.start) * 0.5;
    this.props.onNewViewRequested(
      regionCenter - halfWidth,
      regionCenter + halfWidth
    );
  }

  /**
   * Moves the box and GOTO button to where it needs to go and shows/hides the GOTO button as needed.
   *
   * @override
   */
  render() {
    const { viewRegion, selectedRegion, setHeight, x, y } = this.props;
    const drawModel = new LinearDrawingModel(viewRegion, this.props.width);
    let drawWidth = drawModel.getDrawWidth();
    let region = selectedRegion.getContextCoordinates();

    // We limit the box's start and end X because SVGs don't like to be billions of pixels wide.
    let xStart = Math.max(-10, drawModel.baseToX(region.start));
    let xEnd = Math.min(drawWidth + 10, drawModel.baseToX(region.end));
    let width = Math.max(0, xEnd - xStart);
    const box = setHeight && xStart <= 0 && xEnd >= drawWidth ? null : (
      <rect
        x={xStart}
        y={0}
        width={width}
        height={setHeight ?? BOX_HEIGHT}
        pointerEvents="none"
        style={setHeight ? { stroke: "var(--panel-accent, #1668a8)", fill: "var(--panel-accent, #1668a8)", fillOpacity: 0.14 } : BOX_STYLE}
      />
    );

    let gotoButton;
    let gotoText;
    if (xEnd <= 0) {
      // Arrow pointing left
      const points: any = [
        [0, GOTO_BUTTON_Y + GOTO_BUTTON_HEIGHT / 2],
        [GOTO_BUTTON_WIDTH, GOTO_BUTTON_Y],
        [GOTO_BUTTON_WIDTH, GOTO_BUTTON_Y + GOTO_BUTTON_HEIGHT],
      ];
      gotoButton = (
        <polygon points={points} style={BOX_STYLE} onClick={this.gotoPressed} />
      );
      gotoText = (
        <text
          x={LABEL_X_PADDING}
          y={LABEL_Y}
          style={{ ...TEXT_STYLE, textAnchor: "start" }}
          onClick={this.gotoPressed}
          onMouseDown={(e) => e.stopPropagation()}
        >
          GOTO
        </text>
      );
    } else if (xStart >= drawWidth) {
      // Arrow pointing right
      const points: any = [
        [drawWidth, GOTO_BUTTON_Y + GOTO_BUTTON_HEIGHT / 2],
        [drawWidth - GOTO_BUTTON_WIDTH, GOTO_BUTTON_Y],
        [drawWidth - GOTO_BUTTON_WIDTH, GOTO_BUTTON_Y + GOTO_BUTTON_HEIGHT],
      ];
      gotoButton = (
        <polygon points={points} style={BOX_STYLE} onClick={this.gotoPressed} />
      );
      gotoText = (
        <text
          x={drawWidth - LABEL_X_PADDING}
          y={LABEL_Y}
          style={{ ...TEXT_STYLE, textAnchor: "end" }}
          onClick={this.gotoPressed}
          onMouseDown={(e) => e.stopPropagation()}
        >
          GOTO
        </text>
      );
    }
    return (
      <TranslatableG x={x} y={y} style={{ cursor: "pointer" }}>
        {box}
        {gotoButton}
        {gotoText}
      </TranslatableG>
    );
  }
}

export default SelectedRegionBox;
