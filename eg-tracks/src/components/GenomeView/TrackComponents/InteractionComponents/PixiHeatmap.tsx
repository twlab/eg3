import React from "react";
import * as PIXI from "pixi.js";

import { colorString2number } from "../../../../models/util";
import HoverToolTip from "../commonComponents/HoverToolTips/HoverToolTip";
import { PixiTrack } from "../commonComponents/PixiTrack";

const ANGLE = Math.PI / 4;
const SIDE_SCALE = Math.sin(ANGLE);

interface PixiHeatmapProps {
  placedInteractionsArray: any;
  viewWindow: { start: number; end: number };
  opacityScale: (score: number) => number;
  height: number;
  width: number;
  backgroundColor?: string;
  color?: string;
  color2?: string;
  speed?: number[]; // playing speed, 1-10, 1 is slowest, 10 is fastest
  steps?: number; // total steps of animation
  useDynamicColors?: boolean;
  dynamicColors?: string[];
  playing?: boolean;
  viewer3dNumFrames?: { viewer3d?: any; numFrames?: number };
  trackModel?: { tracks: { label?: string }[] };
}

export class PixiHeatmap extends PixiTrack<PixiHeatmapProps> {
  private readonly hmData: any[][] = [];
  private lastFrame?: number;

  protected showFrame(index: number) {
    super.showFrame(index);
    const { viewer3d, numFrames } = this.props.viewer3dNumFrames ?? {};
    if (viewer3d && numFrames && this.lastFrame !== index) {
      viewer3d.setFrame(index % numFrames).then(() => viewer3d.render());
    }
    this.lastFrame = index;
  }

  protected drawLayers() {
    const { placedInteractionsArray, opacityScale, viewWindow, height } = this.props;
    this.hmData.length = 0;
    return placedInteractionsArray.map((placedInteractions: any, index: number) => {
      const layer = new PIXI.Container();
      this.hmData[index] = [];
      placedInteractions.forEach((placedInteraction) => {
        const score = placedInteraction.interaction.score;
        if (!score) {
          return null;
        }
        const { xSpan1, xSpan2 } = placedInteraction;
        if (xSpan1.end < viewWindow.start && xSpan2.start > viewWindow.end) {
          return null;
        }
        const gapCenter = (xSpan1.end + xSpan2.start) / 2;
        const gapLength = xSpan2.start - xSpan1.end;
        const topX = gapCenter;
        const topY = 0.5 * gapLength;
        const halfSpan1 = Math.max(0.5 * xSpan1.getLength(), 1);
        const halfSpan2 = Math.max(0.5 * xSpan2.getLength(), 1);
        const tintColor = colorString2number(this.frameColor(index, score < 0));
        const bottomY = topY + halfSpan1 + halfSpan2;
        const points = [
          // Going counterclockwise
          [topX, topY], // Top
          [topX - halfSpan1, topY + halfSpan1], // Left
          [topX - halfSpan1 + halfSpan2, bottomY], // Bottom = left + halfSpan2
          [topX + halfSpan2, topY + halfSpan2], // Right
        ];

        const s = new PIXI.Sprite(PIXI.Texture.WHITE);
        s.tint = tintColor;
        s.position.set(topX, topY);
        s.scale.set(
          SIDE_SCALE * xSpan2.getLength(),
          SIDE_SCALE * xSpan1.getLength()
        );
        s.pivot.set(0);
        s.rotation = ANGLE;
        // Magnitude drives opacity, sign drives the color (color2 above) —
        // without the abs, a negative score clamps to alpha 0 and the cell
        // never shows.
        s.alpha = opacityScale(Math.abs(score));
        layer.addChild(s);

        // only push the points in screen
        if (
          topX + halfSpan2 > viewWindow.start &&
          topX - halfSpan1 < viewWindow.end &&
          topY < height
        ) {
          this.hmData[index].push({
            label: this.props.trackModel?.tracks[index]?.label,
            points,
            interaction: placedInteraction.interaction,
          });
        }
      });

      return layer;
    });
  }

  render() {
    const { height, width } = this.props;
    return (
      <React.Fragment>
        <div style={{ position: "absolute", zIndex: 3 }}>
          <HoverToolTip
            data={this.hmData}
            windowWidth={width}
            viewWindow={this.props.viewWindow}
            trackType={"dynamichic"}
            height={height}
          />
        </div>
        {super.render()}
      </React.Fragment>
    );
  }
}
