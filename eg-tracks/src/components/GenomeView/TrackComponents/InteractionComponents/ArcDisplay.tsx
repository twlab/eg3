import React from "react";
import { scaleLinear, ScaleLinear } from "d3-scale";
import sortBy from "lodash/sortBy";
import { PlacedInteraction } from "../../../../models/getXSpan/FeaturePlacer";
import OpenInterval from "../../../../models/OpenInterval";
import { GenomeInteraction } from "../../../../getRemoteData/GenomeInteraction";
import DesignRenderer, {
  RenderTypes,
} from "../commonComponents/art/DesignRenderer";
// import HoverTooltipContext from "../commonComponents/tooltip/HoverTooltipContext";
import { sameLoci } from "../../../../models/util";
// import Tooltip from '../commonComponents/tooltip/Tooltip';
import { getRelativeCoordinates } from "../../../../models/util";

import "./ArcDisplay.css";
import HoverToolTip from "../commonComponents/HoverToolTips/HoverToolTip";

interface ArcDisplayProps {
  placedInteractions: PlacedInteraction[];
  viewWindow: OpenInterval;
  width: number;
  height: number;
  lineWidth?: number;
  opacityScale: (score: number) => number;
  color: string;
  color2?: string;
  forceSvg?: boolean;
  greedyTooltip?: boolean;
  bothAnchorsInView?: boolean;
  fetchViewWindowOnly?: boolean;
  onSetAnchors3d?: any;
  onShowTooltip?: any;
  onHideTooltip?: any;
  isThereG3dTrack?: boolean;
  clampHeight?: boolean;
  options?: any;
  legend?: any;
  windowWidth: number;
  legendWidth: number;
}

const ITEM_LIMIT = 3000;

export class ArcDisplay extends React.PureComponent<ArcDisplayProps, {}> {
  // static getHeight(props: ArcDisplayProps) {
  //     // return HEIGHT;
  //     return 0.5 * props.viewWindow.getLength();
  // }

  arcData: any[] = [];
  clampScale!: ScaleLinear<number, number>;

  renderArc = (placedInteraction: PlacedInteraction, index: number) => {
    const {
      opacityScale,
      lineWidth,
      bothAnchorsInView,
      viewWindow,
      height,
      clampHeight,
    } = this.props;
    let { color, color2 } = this.props;
    if (placedInteraction.interaction.color) {
      color = placedInteraction.interaction.color;
      color2 = placedInteraction.interaction.color;
    }
    // const arcs = [], arcHeights = [];
    // const curveYScale = scaleLinear().domain([0, viewWindow.getLength()]).range([0, HEIGHT]).clamp(true);
    const score = placedInteraction.interaction.score;
    if (!score) {
      return null;
    }

    const { xSpan1, xSpan2 } = placedInteraction;
    let xSpan1Center, xSpan2Center;
    if (xSpan1.start === xSpan2.start && xSpan1.end === xSpan2.end) {
      // inter-region arc
      xSpan1Center = xSpan1.start;
      xSpan2Center = xSpan1.end;
    } else {
      xSpan1Center = 0.5 * (xSpan1.start + xSpan1.end);
      xSpan2Center = 0.5 * (xSpan2.start + xSpan2.end);
    }
    if (bothAnchorsInView) {
      if (xSpan1.start < viewWindow.start || xSpan2.end > viewWindow.end) {
        return null;
      }
    }
    const spanCenter = 0.5 * (xSpan1Center + xSpan2Center);
    const spanLength = xSpan2Center - xSpan1Center;
    const halfLength = 0.5 * spanLength;
    if (spanLength < 1) {
      return null;
    }
    let preRadius, centerY;
    if (clampHeight) {
      // angles for all arcs will be same
      // const angle = this.clampScale(height)
      // preRadius = halfLength / Math.cos(angle)
      const scaledHeight = this.clampScale(halfLength) * height;
      if (scaledHeight === 0) {
        preRadius = 0;
      } else {
        preRadius =
          (Math.pow(scaledHeight, 2) + Math.pow(halfLength, 2)) /
          (2 * scaledHeight);
        centerY = scaledHeight - preRadius;
      }
    } else {
      preRadius = Math.SQRT2 * halfLength; // ignore height
      centerY = -halfLength;
    }
    const radius = Math.max(0, preRadius - lineWidth! * 0.5);
    this.arcData.push([
      spanCenter,
      centerY,
      radius,
      lineWidth,
      placedInteraction.interaction,
    ]);
    return (
      <path
        key={crypto.randomUUID() + index}
        // d={moveTo(xSpan1Center, 0) + quadraticCurveTo(spanCenter, curveYScale(spanLength), xSpan2Center, 0)}
        d={moveTo(xSpan1Center, 0) + arcTo(radius, xSpan2Center)}
        fill="none"
        opacity={opacityScale(Math.abs(score))}
        className={
          this.props.forceSvg ? undefined : "ArcDisplay-emphasize-on-hover"
        }
        stroke={score >= 0 ? color : color2}
        strokeWidth={lineWidth}
        // onMouseMove={event => onInteractionHovered(event, placedInteraction.interaction)} // tslint:disable-line
      />
    );
  };

  renderTooltip = (relativeX: number, relativeY: number) => {
    if (this.props.greedyTooltip) {
      const arcs = this.findArcs(relativeX, relativeY);
      if (arcs.length) {
        const sortedArcs = sortBy(arcs, (arc) => arc[4].score);
        // const tops =
        //     sortedArcs.length > 2
        //         ? sortedArcs.slice(sortedArcs.length - 3, sortedArcs.length).reverse()
        //         : sortedArcs.reverse();
        const tops: any = [];
        for (
          let j = sortedArcs.length - 1;
          j >= sortedArcs.length - 6 && j >= 0;
          j--
        ) {
          if (tops.length > 2) {
            break;
          }
          if (tops.length > 0) {
            if (
              sameLoci(
                sortedArcs[j][4].locus1,
                tops[tops.length - 1][4].locus2,
              ) &&
              sameLoci(sortedArcs[j][4].locus2, tops[tops.length - 1][4].locus1)
            ) {
              continue;
            }
          }
          tops.push(sortedArcs[j]);
        }
        const divs = tops.map((arc: any, i: number) => {
          return (
            <div key={i}>
              {arc[4].name && <div>{arc[4].name}</div>}
              <div>Locus1: {arc[4].locus1.toString()}</div>
              <div>Locus2: {arc[4].locus2.toString()}</div>
              <div>Score: {arc[4].score}</div>
            </div>
          );
        });
        return (
          <div>
            <div>{arcs.length} interactions found. Showing top 3:</div>
            <div>{divs}</div>
          </div>
        );
      } else {
        return null;
      }
    } else {
      const arc = this.findArc(relativeX, relativeY);
      if (arc) {
        return (
          <div>
            {arc[4].name && <div>{arc[4].name}</div>}
            <div>Locus1: {arc[4].locus1.toString()}</div>
            <div>Locus2: {arc[4].locus2.toString()}</div>
            <div>Score: {arc[4].score}</div>
          </div>
        );
      } else {
        return null;
      }
    }
  };
  /*
    calculate the distance for mouse point to center of arc, allow half [lineWidth]px tolerance
    same logic as the findDecoritem_longrange_arc function from old browser code
    */
  findArc = (x: number, y: number): any => {
    for (const item of this.arcData) {
      if (
        Math.abs(
          Math.sqrt(Math.pow(x - item[0], 2) + Math.pow(y - item[1], 2)) -
            item[2],
        ) <=
        0.5 * item[3]
      ) {
        return item;
      }
    }
    return null;
  };

  findArcs = (x: number, y: number): any => {
    const items: Array<any> = [];
    for (const item of this.arcData) {
      if (
        Math.abs(
          Math.sqrt(Math.pow(x - item[0], 2) + Math.pow(y - item[1], 2)) -
            item[2],
        ) <=
        0.5 * item[3]
      ) {
        items.push(item);
      }
    }
    return items;
  };

  // clickTooltip = (event: React.MouseEvent) => {
  //     if (this.props.isThereG3dTrack) {
  //         const { x, y } = getRelativeCoordinates(event);
  //         const arc = this.findArc(x, y);
  //         if (arc) {
  //             const tooltip = (
  //                 <Tooltip pageX={event.pageX} pageY={event.pageY} onClose={this.props.onHideTooltip}>
  //                     <div>
  //                         <button className="btn btn-sm btn-primary" onClick={() => this.set3dAnchors([arc[4].locus1, arc[4].locus2])}>Show in 3D</button>
  //                     </div>
  //                     {/* <div>
  //                     <button className="btn btn-sm btn-secondary" onClick={this.clear3dAnchors} >Clear in 3D</button>
  //                 </div> */}
  //                 </Tooltip>
  //             );
  //             this.props.onShowTooltip(tooltip);
  //         }
  //     }
  // }

  render() {
    this.arcData = [];
    const {
      placedInteractions,
      width,
      forceSvg,
      height,
      viewWindow,
      fetchViewWindowOnly,
      bothAnchorsInView,
      options,
      legend,
      windowWidth,
      legendWidth,
    } = this.props;
    const heightStandard =
      fetchViewWindowOnly || bothAnchorsInView
        ? 0.5 * windowWidth
        : 0.5 * width;
    this.clampScale = scaleLinear()
      .domain([0, heightStandard])
      .range([0, 1])
      .clamp(false);

    const sortedInteractions = placedInteractions
      .slice()
      .sort((a, b) => b.interaction.score - a.interaction.score);

    const slicedInteractions = sortedInteractions.slice(0, ITEM_LIMIT); // Only render ITEM_LIMIT highest scores

    let curParentStyle: any = forceSvg
      ? {
          position: "relative",

          overflow: "hidden",
          width: windowWidth,
        }
      : {};
    let curEleStyle: any = forceSvg
      ? {
          position: "relative",
          transform: `translateX(${-viewWindow.start}px)`,
        }
      : {};
    let hoverStyle: any = options.packageVersion
      ? { marginLeft: legendWidth ? legendWidth : 120 }
      : {};
    return (
      <React.Fragment>
        {!forceSvg ? (
          <div
            style={{
              display: "flex",
              flexDirection: "row",
              position: "absolute",
              ...hoverStyle,
              zIndex: 3,
            }}
          >
            <HoverToolTip
              data={this.arcData}
              windowWidth={width}
              viewWindow={viewWindow}
              trackType={"interactionArc"}
              height={height}
              hasReverse={true}
              options={options}
              legendWidth={legendWidth}
            />
          </div>
        ) : (
          ""
        )}

        {placedInteractions.length === 0 ? (
          <div
            style={{
              display: "flex",
              ...curParentStyle,
              width: width,
              height: height,
            }}
          >
            {forceSvg || options.packageVersion ? legend : ""}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                ...curEleStyle,
              }}
            ></div>
          </div>
        ) : (
          <div style={{ display: "flex", ...curParentStyle }}>
            {(forceSvg || options.packageVersion) && legend ? legend : ""}
            <div
              style={{
                display: "flex",
                flexDirection: "column",
                ...curEleStyle,
              }}
            >
              <DesignRenderer
                type={forceSvg ? RenderTypes.SVG : RenderTypes.CANVAS}
                width={width}
                height={height}
              >
                {slicedInteractions.map(this.renderArc)}
              </DesignRenderer>{" "}
            </div>
          </div>
        )}
      </React.Fragment>
    );
  }
}

export function moveTo(x: number, y: number) {
  return `M ${x} ${y} `;
}

// export function quadraticCurveTo(controlX: number, controlY: number, x: number, y: number) {
//     return `Q ${controlX} ${controlY}, ${x} ${y} `;
// }

function arcTo(radius: number, x: number) {
  return `A ${radius} ${radius} 1 0 0 ${x} 0 `;
}

export function cubicCurveTo(
  controlX1: number,
  controlY1: number,
  controlX2: number,
  controlY2: number,
  x: number,
  y: number,
) {
  return `C ${controlX1} ${controlY1}, ${controlX2} ${controlY2}, ${x} ${y} `;
}
