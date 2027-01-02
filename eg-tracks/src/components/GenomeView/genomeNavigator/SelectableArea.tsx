import React from "react";
import { DragAcrossDiv } from "./DragAcrossDiv";
import OpenInterval from "../../../models/OpenInterval";
import { MouseButton, getRelativeCoordinates } from "../../../models/util";

import "./SelectableArea.css";

// Ignore small finger movements during a tap, especially at chromosome scale.
const TOUCH_SLOP_PX = 5;

interface SelectableAreaProps {
  mouseButton?: MouseButton; // Mouse button used for drag-selecting
  y?: number | string; // Relative Y of the top of the selection box; how far from the top of this container
  height?: number | string; // Height of the selection box
  dragLimits?: OpenInterval; // Drawing limits of the selection box
  children?: React.ReactNode;
  /**
   * Callback for getting an element to display inside the box, if desired.
   *
   * @param {OpenInterval} xSpan - the current x span of the selection box
   * @return {JSX.Element} element to display inside the selection box
   */
  getInnerElement?(xSpan: OpenInterval, touch: boolean): React.ReactNode;

  /**
   * Callback for whether the selectable area is a valid area.  If not, the component should display feedback.
   *
   * @param {OpenInterval} xSpan - the current x span of the selection box
   * @return {boolean} whether the current area is selectable
   */
  getIsAreaValid?(xSpan: OpenInterval): boolean;

  /**
   * Callback when the user lets go of the mouse, selecting the area.  Does not fire if getIsAreaSelectable returns
   * false.
   *
   * @param {OpenInterval} xSpan - the x span of the selected area
   */
  onAreaSelected?(xSpan: OpenInterval): void;
}

interface SelectableAreaState {
  isDragging: boolean;
  touch: boolean;
  dragStartX: number;
  currentDragX: number;
}

/**
 * Creates and manages the boxes that the user can drag across the screen to select a new region.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
export class SelectableArea extends React.PureComponent<
  SelectableAreaProps,
  SelectableAreaState
> {
  static defaultProps: SelectableAreaProps = {
    mouseButton: MouseButton.LEFT,
    y: "0px",
    height: "100%",
    dragLimits: new OpenInterval(-Infinity, Infinity),
    getInnerElement: () => null,
    getIsAreaValid: () => true,
    onAreaSelected: () => undefined,
  };

  constructor(props: SelectableAreaProps) {
    super(props);
    this.state = {
      isDragging: false,
      touch: false,
      dragStartX: 0,
      currentDragX: 0,
    };
    this.dragStart = this.dragStart.bind(this);
    this.drag = this.drag.bind(this);
    this.dragEnd = this.dragEnd.bind(this);
  }

  /**
   * @param {number} x - x relative to the left side of the container
   * @return {boolean} whether selection is allowed at the x coordinate
   */
  isInDragLimits(x: number): boolean {
    return this.props.dragLimits!.start < x && x < this.props.dragLimits!.end;
  }

  // Pointer capture keeps the drag active outside the surface. Clip both
  // the preview and the final release to the plot, excluding the legend.
  getSelectedSpan(x = this.state.currentDragX): OpenInterval | undefined {
    const { dragStartX, touch, isDragging } = this.state;
    if (!isDragging) return;
    const { start, end } = this.props.dragLimits!;
    const last = Math.max(start, Math.min(x, end));
    if (touch && Math.abs(last - dragStartX) < TOUCH_SLOP_PX) return;
    return new OpenInterval(
      Math.floor(Math.min(dragStartX, last)),
      Math.floor(Math.max(dragStartX, last)),
    );
  }

  /**
   * Initializes the selection box.
   *
   * @param {React.MouseEvent} event - the event signaling a drag start
   */
  dragStart(event: React.PointerEvent) {
    event.preventDefault();
    const x = getRelativeCoordinates(event).x;
    if (this.isInDragLimits(x)) {
      this.setState({
        isDragging: true,
        touch: event.pointerType === "touch",
        dragStartX: x,
        currentDragX: x,
      });
    }
  }

  /**
   * Called when the mouse changes position while dragging the selection box.
   *
   * @param {React.MouseEvent} event - the mouse event
   */
  drag(event: React.MouseEvent) {
    if (this.state.isDragging) {
      this.setState({ currentDragX: getRelativeCoordinates(event).x });
    }
  }

  /**
   * Called when the user lets go of the mouse after dragging the selection box.
   */
  dragEnd(event: React.PointerEvent) {
    const selectedSpan = this.getSelectedSpan(getRelativeCoordinates(event).x);
    if (selectedSpan && this.props.getIsAreaValid!(selectedSpan)) {
      this.props.onAreaSelected!(selectedSpan);
    }
    this.setState({ isDragging: false });
  }

  cancel = () => this.setState({ isDragging: false });

  /**
   * @inheritdoc
   */
  render(): React.JSX.Element {
    const {
      mouseButton,
      height,
      y,
      getInnerElement,
      getIsAreaValid,
      children,
    } = this.props;
    let theBox;
    const selectedSpan = this.getSelectedSpan();
    if (selectedSpan) {
      let className = "SelectableArea-box";
      if (!getIsAreaValid!(selectedSpan)) {
        className += " SelectableArea-box-invalid";
      }
      const style = {
        left: selectedSpan.start + "px",
        top: y,
        width: selectedSpan.getLength() + "px",
        height,
      };
      theBox = (
        <div className={className} style={style}>
          {getInnerElement!(selectedSpan, this.state.touch)}
        </div>
      );
    }

    return (
      <DragAcrossDiv
        mouseButton={mouseButton}
        onDragStart={this.dragStart}
        onDrag={this.drag}
        onDragEnd={this.dragEnd}
        onDragCancel={this.cancel}
        style={{ position: "relative", touchAction: "pan-y pinch-zoom" }}
      >
        {theBox}
        {children}
      </DragAcrossDiv>
    );
  }
}
