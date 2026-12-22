import React from "react";
import { memberColor } from "../../../../models/dynamicTrack";
import ReactDOM from "react-dom";

import { ScaleLinear } from "d3-scale";
import { select } from "d3-selection";
import { axisLeft } from "d3-axis";
import { format } from "d3-format";
import { TranslatableG } from "../geneAnnotationTrackComponents/TranslatableG";
import TrackModel from "../../../../models/TrackModel";
import { BASE_COLORS, Sequence } from "../GenomeAlignComponents/Sequence";
import LinearDrawingModel from "../../../../models/LinearDrawingModel";
import DisplayedRegionModel from "../../../../models/DisplayedRegionModel";

import HiddenIndicator from "./HiddenIndicator";
import "./TrackLegend.css";

interface TrackLegendProps {
  trackModel: TrackModel; // Track metadata
  width?: number;
  height: number; // Legend height
  forceSvg?: boolean;
  axisScale?: ScaleLinear<number, number>; // A d3 scale function, used for drawing axes
  axisScaleReverse?: ScaleLinear<number, number>; // A d3 scale function, used for drawing axes
  style?: object;
  trackWidth?: number;
  trackViewRegion?: DisplayedRegionModel;
  hideFirstAxisLabel?: boolean;
  noShiftFirstAxisLabel?: boolean;
  selectedRegion?: DisplayedRegionModel; // the region for viewing, without expansion
  axisLegend?: any;
  label?: string;
  hiddenItems?: { count: number; xOffset: number };
  legendWidth?: number;
}

// const NUM_TICKS_SUGGESTION = 2;
const AXIS_WIDTH = 32;

/**
 * A box displaying labels, axes, and other important track info.
 *
 * @author Chanrung(Chad) Seng, Silas Hsu
 */
class TrackLegend extends React.PureComponent<
  TrackLegendProps,
  { showFull: boolean; clickX: number; clickY: number }
> {
  state = { showFull: false, clickX: 0, clickY: 0 };

  private gNode: any;
  private containerRef = React.createRef<HTMLDivElement>();
  private popupRef = React.createRef<HTMLDivElement>();
  private hoverTimeout: ReturnType<typeof setTimeout> | null = null;

  constructor(props: TrackLegendProps) {
    super(props);
    this.gNode = null;
    this.handleRef = this.handleRef.bind(this);
    this.plotATCGLegend = this.plotATCGLegend.bind(this);
  }

  componentDidMount() {
    this.drawAxis();
  }

  componentWillUnmount() {
    if (this.hoverTimeout) {
      clearTimeout(this.hoverTimeout);
    }
  }

  componentDidUpdate(nextProps: TrackLegendProps) {
    if (
      this.props.axisScale !== nextProps.axisScale ||
      this.props.trackModel.flip !== nextProps.trackModel.flip ||
      this.props.height !== nextProps.height ||
      this.props.noShiftFirstAxisLabel !== nextProps.noShiftFirstAxisLabel
    ) {
      this.drawAxis();
    }
  }

  handleRef(node: SVGGElement) {
    this.gNode = node;
  }

  drawAxis() {
    if (this.gNode && this.props.axisScale) {
      while (this.gNode.hasChildNodes()) {
        // Believe it not, there's no function that removes all child nodes.
        (this.gNode.lastChild as Element).remove();
      }

      // Reflect the tick positions, keeping the text upright and the top tick first.
      // Split methylation strands already have two symmetric axes around zero.
      const { trackModel, height, axisScale, noShiftFirstAxisLabel, hideFirstAxisLabel } = this.props;
      const flip = trackModel.flip && !noShiftFirstAxisLabel && !hideFirstAxisLabel;
      const scale = flip
        ? axisScale.copy().range(axisScale.range().map((y) => height - y))
        : axisScale;
      const axis = axisLeft(scale);
      const axisDomain = scale.domain();
      const tickValues = flip ? [...axisDomain].reverse() : axisDomain;

      if (!axisDomain.includes(NaN)) {
        if (axisDomain[0] > 1000) {
          axis.tickValues(tickValues).tickFormat(format(".3s"));
        } else {
          axis.tickValues(tickValues); //.tickFormat(format("d"));
        }
      }
      const splitAxis = this.props.axisScaleReverse || noShiftFirstAxisLabel || hideFirstAxisLabel;
      if (axisDomain[0] !== axisDomain[1]) {
        select(this.gNode).append("g").call(axis);
      }
      const labels = select(this.gNode).selectAll<SVGTextElement, number>("text");
      if (splitAxis) {
        // Shared methylation axes intentionally meet at the center of a row.
        labels.attr("dy", (_, i) => i === 0 ? "0.8em" : "0.32em");
      } else {
        // D3 uses 10px text. Keep the glyphs inside their own row without
        // moving the tick marks. Short rows retain the exact range on hover.
        labels.each(function (value, i) {
          const label = select(this);
          if (height < 12 || (i > 0 && height < 24)) {
            label.remove();
          } else {
            const baseline = i === 0 ? 10 : height - 3;
            label.attr("dy", baseline - scale(value));
          }
        });
      }
      if (this.props.hideFirstAxisLabel) {
        select(this.gNode)
          .selectAll(".tick")
          .filter((d, i) => i === 0)
          .remove();
      }
      if (this.props.axisScaleReverse) {
        const axis2 = axisLeft(this.props.axisScaleReverse);
        // axis2.ticks(NUM_TICKS_SUGGESTION);
        const axis2Domain = this.props.axisScaleReverse.domain();
        if (!axis2Domain.includes(NaN)) {
          axis2.tickValues(axis2Domain);
        }
        if (axis2Domain[0] !== axis2Domain[1]) {
          select(this.gNode)
            .append("g")
            .attr(
              "transform",
              "translate(" + 0 + "," + this.props.height * 0.5 + ")",
            )
            .call(axis2)
            .selectAll(".tick")
            .filter((d) => d === 0)
            .remove();
        }
        select(this.gNode)
          .selectAll("text")
          .filter((d, i) => i === 2)
          .attr("dy", "-0.1em");
      }
      select(this.gNode).selectAll("text").attr("class", "svg-text-bg");
      select(this.gNode).selectAll("line").attr("class", "svg-line-bg");
      select(this.gNode).selectAll("path").attr("class", "svg-line-bg");
    }
  }

  plotATCGLegend() {
    const divs = Object.entries(BASE_COLORS).map((base) => {
      return (
        <div key={base[0]} style={{ backgroundColor: base[1], color: "white" }}>
          {base[0]}
        </div>
      );
    });
    return divs;
  }

  render() {
    const { showFull } = this.state;
    const {
      trackModel,
      height,
      axisScale,
      style,
      axisScaleReverse,
      trackViewRegion,
      trackWidth,
      selectedRegion,
      label,
      hiddenItems,
      forceSvg,
    } = this.props;
    if (height <= 0) {
      return null;
    }

    const axisHeight = axisScaleReverse ? height * 0.5 : height;
    const labelText = trackModel.options?.label || label || "";
    const legendWidth = this.props.legendWidth || 120;
    const styleObj = {
      display: "flex",
      width: legendWidth,
      minWidth: legendWidth,
      height: axisHeight,

      zIndex: 10,
      //         backgroundColor: "var(--bg-color)",
      // color: "var(--font-color)",
      justifyContent: "space-between",
    };
    if (forceSvg) {
      styleObj["backgroundColor"] = "var(--bg-color)";
      styleObj["color"] = "var(--font-color)";
    }
    const divStyle = Object.assign(styleObj, style);
    // Leave one row for the count. On single-row annotations put a compact
    // count beside the name instead of covering it.
    const compact = !!hiddenItems && axisHeight < 30;
    const countWidth = compact ? Math.min(48, Math.floor(legendWidth * 0.4)) : legendWidth;
    const labelHeight = axisHeight - (hiddenItems && !compact ? 16 : 0);
    const pStyle = {
      maxHeight: labelHeight,
      marginRight: compact ? countWidth : undefined,
      WebkitLineClamp: Math.max(1, Math.floor(labelHeight / 14)),
    };

    let axis;

    if (axisScale) {
      axis = (
        <svg
          width={AXIS_WIDTH}
          height={axisHeight}
          style={{ overflow: "visible", flexShrink: 0 }}
        >
          <title>{axisScale.domain().join(" to ")}</title>
          <TranslatableG innerRef={this.handleRef} x={AXIS_WIDTH - 1} />
        </svg>
      );
    }

    let plotLegend = false;
    let chromLabel = "";
    if (trackModel.type === "ruler") {
      if (trackViewRegion) {
        const drawModel = new LinearDrawingModel(trackViewRegion!, trackWidth!);
        if (drawModel.basesToXWidth(1) > Sequence.MIN_X_WIDTH_PER_BASE) {
          plotLegend = true;
        } else {
          plotLegend = false;
        }
        // In a region set each chromosome is labeled over its own ticks.
        // A name in the legend would be a region name, not a chromosome.
        if (!trackViewRegion.getNavigationContext()._isRegionSet) {
          const segments = selectedRegion!.getFeatureSegments().filter(
            (s) => s && s.feature.getName() !== "Gap",
          );
          if (segments.length === 1) {
            chromLabel = segments[0].feature.getName();
          }
          if (segments.length > 1) {
            chromLabel += `-${segments[segments.length - 1].feature.getName()}`;
          }
        }
      }
    }
    let labelList;
    let subTrackLabels: string[] = [];

    if (
      trackModel.type in { matplot: "", dynamic: "", dynamicbed: "" } &&
      trackModel.tracks?.length
    ) {
      const labels = trackModel.tracks.map((track, i) => {
        const color = memberColor(trackModel, i);
        const trackLabel =
          track?.label || track?.options?.label || track?.name || "";
        subTrackLabels.push(trackLabel);
        return (
          <div
            key={i}
            style={{
              color,
              overflow: showFull ? "visible" : "hidden",
              textOverflow: showFull ? "clip" : "ellipsis",
              whiteSpace: showFull ? "normal" : "nowrap",
              minWidth: 0,
            }}
          >
            {trackLabel}
          </div>
        );
      });
      labelList = (
        <div
          className="TrackLegend-subLabels"
          style={{
            display: "grid",
            gridTemplateColumns: "auto",
            alignItems: "end",
            fontSize: "10px",
          }}
        >
          {labels}
        </div>
      );
    }

    return (
      <div ref={this.containerRef} style={{ ...divStyle, cursor: "pointer" }}>
        <div
          className="TrackLegend-wrap"
          title={[labelText, ...subTrackLabels].filter(Boolean).join("\n")}
        >
          <p className="TrackLegend-label" style={pStyle}>{labelText}</p>
          <div
            style={{ display: "flex", alignItems: "center", fontSize: "12px" }}
          >
            {plotLegend && this.plotATCGLegend()}
          </div>
          {labelList}

          {chromLabel ? (
            <div
              style={{ fontSize: "11px", alignSelf: "flex-end" }}
              className="TrackLegend-chrLabel"
            >
              {chromLabel}
            </div>
          ) : (
            ""
          )}
        </div>
        {axis}
        {hiddenItems && (
          <HiddenIndicator
            numHidden={hiddenItems.count}
            height={axisHeight}
            xOffset={hiddenItems.xOffset}
            width={countWidth}
            compact={compact}
          />
        )}
      </div>
    );
  }
}

export default TrackLegend;
