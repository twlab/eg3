import React from "react";
import type DisplayedRegionModel from "../../../../../models/DisplayedRegionModel";
import type { IOpenInterval } from "../../../../../models/OpenInterval";
import LinearDrawingModel from "../../../../../models/LinearDrawingModel";

const MINOR_TICKS = 10;
const LABEL_GAP = 16;
const EDGE_GAP = 6;
// For default display colors, sizes, etc. scroll down to RulerElementFactory.

/**
 * Designs a ruler that displays feature coordinates.  Note that feature coordinates are not necessarily genomic
 * coordinates.
 *
 * @author Silas Hsu
 */
export class RulerDesigner {
  _tickSeparationHint: number;
  _elementFactory: RulerElementFactory;
  /**
   * Configures a new instance.  What elements the design() method returns depends on the passed
   * RulerElementFactory.  There is a default RulerElementFactory implementation; see those docs to find out what
   * it returns.
   *
   * @param {number} [tickSeparationHint] - requested X separation of major ticks
   * @param {RulerElementFactory} [rulerElementFactory] - element generator
   */
  constructor(
    tickSeparationHint = 60,
    rulerElementFactory = new RulerElementFactory()
  ) {
    this._tickSeparationHint = tickSeparationHint;
    this._elementFactory = rulerElementFactory;
  }

  /**
   * @typedef {Object} Ruler~Unit
   * @property {number} size - the number of base pairs in this unit
   * @property {number} digits - the number of digits after the decimal point to display
   * @property {string} name - a string that represents this unit
   */

  /**
   * Gets the unit for the major tick labels, depending on the number of bases between ticks.  Chooses between unit
   * base, kilobase, and megabase.
   *
   * @param {number} log10BasesPerTick - log10() of the number of bases between ticks
   * @return {Ruler~Unit} the unit for tick labels
   */
  _getMajorUnit(log10BasesPerTick) {
    if (log10BasesPerTick >= 6) {
      // 10K (Daofeng updated to 6 from 5)
      return {
        size: 1000000,
        digits: 1,
        name: "M",
      };
    } else if (log10BasesPerTick > 3) {
      // 100 (Daofeng updated to 3 from 2)
      return {
        size: 1000,
        digits: 0,
        name: "K",
      };
    } else {
      return {
        size: 1,
        digits: 0,
        name: "",
      };
    }
  }

  /**
   * Designs the ruler.  Returns an array of anything, depending on the RulerElementFactory configured when this
   * object was created.
   *
   * @param {DisplayedRegionModel} viewRegion - the region to visualize
   * @param {number} width - X width of the ruler
   * @param viewWindow - visible pixel range within the padded drawing
   * @return {any[]} ruler design
   */
  design(
    viewRegion: DisplayedRegionModel,
    width: number,
    viewWindow: IOpenInterval = { start: 0, end: width }
  ) {
    if (width <= 0 || viewRegion.getWidth() <= 0) return [];
    const navContext = viewRegion.getNavigationContext();
    const regionSet = navContext._isRegionSet;
    const drawModel = new LinearDrawingModel(viewRegion, width);
    const numMajorTicks = drawModel.getDrawWidth() / this._tickSeparationHint;
    // A fractional tick would round multiple labels to the same base.
    const log10BasesPerMajorTick = Math.max(
      0, Math.ceil(Math.log10(viewRegion.getWidth() / numMajorTicks))
    );
    const basesPerMajorTick = Math.pow(10, log10BasesPerMajorTick); // Ensures each major tick is a power of 10.
    const basesPerMinorTick = basesPerMajorTick / MINOR_TICKS;
    const pixelsPerMajorTick = drawModel.basesToXWidth(basesPerMajorTick);
    const pixelsPerMinorTick = pixelsPerMajorTick / MINOR_TICKS;
    const unit = this._getMajorUnit(log10BasesPerMajorTick);

    const elementFactory = this._elementFactory;
    const format = (base: number) => (base / unit.size).toFixed(unit.digits) + unit.name;
    let lastLabelEnd = -Infinity;
    const elements: Array<any> = [];
    // The horizontal line spanning the width of the ruler
    elements.push(elementFactory.mainLine(drawModel.getDrawWidth()));

    const segments = viewRegion.getFeatureSegments(false);
    let lastDenseTick = -Infinity;
    for (const segment of segments) {
      const segmentLocus = segment.getLocus();
      const segmentContextSpan =
        navContext.convertFeatureSegmentToContextCoordinates(segment);
      if (regionSet && drawModel.basesToXWidth(segment.getLength()) < LinearDrawingModel.MIN_REGION_PIXELS) {
        const x = drawModel.baseToX(segmentContextSpan.start);
        if (x - lastDenseTick >= LinearDrawingModel.MIN_REGION_PIXELS) {
          elements.push(elementFactory.minorTick(x));
          lastDenseTick = x;
        }
        continue;
      }
      addTicks(
        segmentLocus,
        segmentContextSpan,
        true,
        segment.feature.getIsReverseStrand()
      ); // Major
      if (basesPerMinorTick >= 1) {
        addTicks(
          segmentLocus,
          segmentContextSpan,
          false,
          segment.feature.getIsReverseStrand()
        ); // Minor
      }
    }

    return elements;

    function addTicks(
      locus: IOpenInterval,
      contextSpan: IOpenInterval,
      isMajor = true,
      isReverse = false
    ) {
      const xPerTick = isMajor ? pixelsPerMajorTick : pixelsPerMinorTick;
      let basesPerTick = isMajor ? basesPerMajorTick : basesPerMinorTick;
      // Thin labels on the genomic grid, independent of the leftmost tick
      // after a pan. Keep every tick mark at its original coordinate.
      const stride = Math.ceil(
        (elementFactory.labelWidth(format(locus.end)) + LABEL_GAP) / pixelsPerMajorTick
      );
      const labelInterval = stride * basesPerMajorTick;

      let startBase, basesRounded;
      if (isReverse) {
        startBase = roundDown(locus.end, basesPerTick);
        basesRounded = locus.end - startBase;
        basesPerTick *= -1;
      } else {
        startBase = roundUp(locus.start, basesPerTick);
        basesRounded = startBase - locus.start;
      }

      const xStart = drawModel.baseToX(contextSpan.start + basesRounded);
      const xEnd = drawModel.baseToX(contextSpan.end);
      const segment = regionSet ? { start: drawModel.baseToX(contextSpan.start), end: xEnd } : undefined;
      if (segment && isMajor && basesRounded > 0) {
        // Keep an explicit tick when a region begins between grid lines.
        // Use the exact boundary rather than rounding to the grid's K/M unit.
        elements.push(elementFactory.majorTick(segment.start));
        addLabel(segment.start, String(isReverse ? locus.end : locus.start), segment);
      }
      let x = xStart;
      let base = startBase;
      // On a shared boundary, compare bases to avoid a subpixel rounding
      // error adding a second coordinate from the previous region.
      while (segment ? (isReverse ? base > locus.start : base < locus.end) : x < xEnd) {
        if (isMajor) {
          elements.push(elementFactory.majorTick(x));
          // Retain the navigator's 0.0M origin.
          if ((base > 0 || unit.name === "M") && base % labelInterval === 0) {
            addLabel(x, format(base), segment);
          }
        } else {
          elements.push(elementFactory.minorTick(x));
          if (base > 0) elements.push(elementFactory.minorTickText(x, format(base)));
        }

        x += xPerTick;
        base += basesPerTick;
      }
    }

    function addLabel(x: number, text: string, segment?: IOpenInterval) {
      const size = elementFactory.labelWidth(text);
      const half = size / 2;
      const { start, end } = viewWindow;
      // The track keeps extra drawing on both sides for dragging. Keep
      // offscreen labels, but never show part of a number at a clip edge.
      const visible = x >= start && x < end;
      let anchor: "start" | "middle" | "end" = "middle";
      if (segment) {
        // Dividers run through the full row. A centered label there would
        // straddle two unrelated loci and be crossed by the divider.
        const min = Math.max(segment.start, visible ? start : 0) + EDGE_GAP;
        const max = Math.min(segment.end, visible ? end : width) - EDGE_GAP;
        if (size > max - min) return;
        if (x - half < min) {
          anchor = "start";
          x = Math.max(x, min);
          if (x + size > max) return;
        } else if (x + half > max) {
          anchor = "end";
          x = Math.min(x, max);
          if (x - size < min) return;
        }
      } else if (visible && x - half < start) anchor = "start";
      else if (visible && x + half > end) anchor = "end";
      const left = anchor === "start" ? x : anchor === "end" ? x - size : x - half;
      const right = left + size;
      if (visible) {
        if (left < start || right > end) return;
        if (start > 0 && left < start + EDGE_GAP) return;
        if (end < width && right > end - EDGE_GAP) return;
      } else if (right > start - EDGE_GAP && left < end + EDGE_GAP) {
        return;
      }
      // Neighboring segments can have different strands and tick origins.
      if (left < lastLabelEnd + LABEL_GAP) return;
      elements.push(elementFactory.majorTickText(x, text, anchor));
      lastLabelEnd = right;
    }

    function roundUp(n, precision) {
      return Math.ceil(n / precision) * precision;
    }

    function roundDown(n, precision) {
      return Math.floor(n / precision) * precision;
    }
  }
}

const COLOR = "#bbb";
const MAJOR_TICK_HEIGHT = 10; // Minor tick height is half this
const FONT_SIZE = 12;

/**
 * A generator of elements for a Ruler design.  Allows customization of RulerDesigners.  The default implementation
 * returns React elements that are valid <svg> elements.
 *
 * @author Silas Hsu
 */
export class RulerElementFactory {
  color: string;
  majorTickHeight: number;
  fontSize: number;
  /**
   * Configures a new instance that returns React elements that are valid <svg> elements.
   *
   * @param {string} color - color of the elements
   * @param {number} majorTickHeight - height of major ticks.  Minor ticks will be half this height.
   */
  constructor(
    color = COLOR,
    majorTickHeight = MAJOR_TICK_HEIGHT,
    fontSize = FONT_SIZE
  ) {
    this.color = color;
    this.majorTickHeight = majorTickHeight;
    this.fontSize = fontSize;
  }

  /**
   * Creates a element that represents a line that spans the entire width of the ruler.
   *
   * @param {number} width - width of the ruler
   * @return {JSX.Element}
   */
  mainLine(width) {
    return (
      <line
        key="mainLine"
        x1={0}
        y1={0}
        x2={width}
        y2={0}
        stroke={this.color}
        strokeWidth={1}
        className="svg-line-bg"
      />
    );
  }

  /**
   * Creates a element that represents a major tick of the ruler.
   *
   * @param {number} x - x coordinate of the tick
   * @return {JSX.Element}
   */
  majorTick(x) {
    const key = "major" + x;
    return (
      <line
        key={key}
        x1={x}
        y1={-this.majorTickHeight}
        x2={x}
        y2={0}
        stroke={this.color}
        strokeWidth={2}
        className="svg-line-bg"
      />
    );
  }

  // Conservative advance for digits and unit suffixes in both the site
  // and exported SVG. No DOM measurement needed during pan or resize.
  labelWidth(text: string) {
    return text.length * this.fontSize * 0.7;
  }

  /**
   * Creates a element that labels a major tick of the ruler.
   *
   * @param {number} x - x coordinate of the tick
   * @param {string} text - label for the tick
   * @return {JSX.Element}
   */
  majorTickText(x: number, text: string, textAnchor: "start" | "middle" | "end") {
    return (
      <text
        key={"text" + x}
        x={x}
        y={this.fontSize + 2}
        style={{ textAnchor, fontSize: this.fontSize }}
        className="svg-text-bg"
      >
        {text}
      </text>
    );
  }

  /**
   * Creates a element that represents minor tick of the ruler.
   *
   * @param {number} x - x coordinate of the tick
   * @return {JSX.Element}
   */
  minorTick(x) {
    const key = "minor" + x;
    const y1 = -this.majorTickHeight / 2;
    return (
      <line
        key={key}
        x1={x}
        y1={y1}
        x2={x}
        y2={0}
        stroke={this.color}
        strokeWidth={1}
        className="svg-line-bg"
      />
    );
  }

  /**
   * Creates a element that labels a minor tick of the ruler.
   *
   * @param {number} x - x coordinate of the tick
   * @param {string} text - label for the tick
   * @return {JSX.Element}
   */
  minorTickText(x, text) {
    return null;
  }
}

export default RulerDesigner;
