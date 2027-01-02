import React from "react";
import { SelectableArea } from "./SelectableArea";
export const MIN_VIEW_REGION_SIZE = 5;

import OpenInterval from "../../../models/OpenInterval";
import DisplayedRegionModel from "../../../models/DisplayedRegionModel";
import LinearDrawingModel from "../../../models/LinearDrawingModel";
import { niceBpCount } from "../../../models/util";
import "./SelectableArea.css";

interface SelectableGenomeAreaProps {
  selectableRegion: DisplayedRegionModel; // The region to undergo selection
  dragLimits: OpenInterval; // Drawing limits of the selection box
  y?: number | string; // Relative Y of the top of the selection box; how far from the top of this container
  height?: number | string; // Height of the selection box
  xOffset?: number; // Horizontal shift of the panned view in pixels
  children?: React.ReactNode;
  /**
   * Callback for when a region is selected.
   *
   * @param {number} start - context coordinate of the start of the new region
   * @param {number} end - context coordinate of the end of the new region
   */
  onRegionSelected?(
    start: number,
    end: number,
    selectedTool: number | string,
  ): void;
  selectedTool?: any;
}

/**
 * A SelectableArea, but also displays the selected length in base pairs, and puts a limit on the selected size.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
export class SelectableGenomeArea extends React.PureComponent<SelectableGenomeAreaProps> {
  constructor(props: SelectableGenomeAreaProps) {
    super(props);

    this.getBoxCaption = this.getBoxCaption.bind(this);
    this.getIsAreaValid = this.getIsAreaValid.bind(this);
    this.handleAreaSelect = this.handleAreaSelect.bind(this);
  }

  getSelectedBases(xSpan: OpenInterval): OpenInterval {
    const { selectableRegion, dragLimits, xOffset } = this.props;

    const navContext = selectableRegion.getNavigationContext();
    const drawModel = new LinearDrawingModel(
      selectableRegion,
      dragLimits.getLength(),
    );
    if (!xOffset) {
      return new OpenInterval(xToBase(xSpan.start), xToBase(xSpan.end));
    } else {
      return new OpenInterval(
        xToBase(xSpan.start + xOffset),
        xToBase(xSpan.end + xOffset),
      );
    }
    function xToBase(x: number) {
      x -= dragLimits.start;
      const rawBase = drawModel.xToBase(x);

      // A pan can leave blank pixels beyond the first or last feature.
      const boundary = Math.max(0, Math.min(navContext.getTotalBases(), Math.round(rawBase)));
      return navContext.toGaplessCoordinate(boundary);
    }
  }
  getIsBaseSpanValid(baseSpan: OpenInterval): boolean {
    return baseSpan.getLength() >= MIN_VIEW_REGION_SIZE;
  }

  getIsAreaValid(xSpan: OpenInterval): boolean {
    return this.getIsBaseSpanValid(this.getSelectedBases(xSpan));
  }

  getBoxCaption(xSpan: OpenInterval, touch: boolean) {
    const baseSpan = this.getSelectedBases(xSpan);
    const valid = this.getIsBaseSpanValid(baseSpan);
    return (
      <div className="SelectableArea-box-text-container">
        <h4 style={{ margin: 0 }}>{niceBpCount(baseSpan.getLength())}</h4>
        {(!touch || !valid) && (
          <p className="SelectableArea-box-secondary-text">
            {valid ? "Esc to cancel" : "Too small"}
          </p>
        )}
      </div>
    );
  }

  handleAreaSelect(xSpan: OpenInterval) {
    const baseSpan = this.getSelectedBases(xSpan);

    if (this.getIsBaseSpanValid(baseSpan)) {
      this.props.onRegionSelected!(
        baseSpan.start,
        baseSpan.end,
        this.props.selectedTool ? this.props.selectedTool.title : "isJump",
      );
    }
  }

  render() {
    const { dragLimits, y, height, children } = this.props;

    return (
      <SelectableArea
        y={y}
        height={height}
        dragLimits={dragLimits}
        getInnerElement={this.getBoxCaption}
        getIsAreaValid={this.getIsAreaValid}
        onAreaSelected={this.handleAreaSelect}
      >
        {children}
      </SelectableArea>
    );
  }
}
