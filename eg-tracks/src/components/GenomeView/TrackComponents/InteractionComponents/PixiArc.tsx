import * as PIXI from "pixi.js";
import { colorString2number } from "../../../../models/util";
import TrackModel from "../../../../models/TrackModel";
import { PixiTrack } from "../commonComponents/PixiTrack";

const ITEM_LIMIT = 1000;
interface PixiArcProps {
  placedInteractionsArray: any;
  viewWindow: { start: number; end: number };
  opacityScale: (value: number) => number;
  height: number;
  width: number;
  backgroundColor?: string;
  color?: string;
  color2?: string;
  speed?: number[];
  steps?: number;
  lineWidth?: number;
  dynamicColors?: string[];
  useDynamicColors?: boolean;
  playing?: boolean;
  trackModel: TrackModel;
}

class PixiArc extends PixiTrack<PixiArcProps> {
  protected drawLayers() {
    const { placedInteractionsArray, opacityScale, lineWidth = 1 } = this.props;
    return placedInteractionsArray.map((placedInteractions: any, index: number) => {
      const g = new PIXI.Graphics();
      const sortedInteractions = placedInteractions
        .slice()
        .sort((a, b) => b.interaction.score - a.interaction.score);
      const slicedInteractions = sortedInteractions.slice(0, ITEM_LIMIT); // Only render ITEM_LIMIT highest scores

      slicedInteractions.forEach((placedInteraction) => {
        const score = placedInteraction.interaction.score;
        if (!score) {
          return;
        }
        const { xSpan1, xSpan2 } = placedInteraction;
        let xSpan1Center, xSpan2Center;
        if (xSpan1.start === xSpan2.start && xSpan1.end === xSpan2.end) {
          xSpan1Center = xSpan1.start;
          xSpan2Center = xSpan1.end;
        } else {
          xSpan1Center = 0.5 * (xSpan1.start + xSpan1.end);
          xSpan2Center = 0.5 * (xSpan2.start + xSpan2.end);
        }
        const spanCenter = 0.5 * (xSpan1Center + xSpan2Center);
        const spanLength = xSpan2Center - xSpan1Center;
        const halfLength = 0.5 * spanLength;
        if (spanLength < 1) {
          return;
        }
        const radius = Math.max(0, Math.SQRT2 * halfLength - lineWidth * 0.5);
        const tintColor = colorString2number(this.frameColor(index, score < 0));
        g.moveTo(xSpan2Center, 0);
        g.arc(
          spanCenter,
          -halfLength,
          radius,
          Math.SQRT1_2,
          Math.PI - Math.SQRT1_2
        );
        // pixi v8 only rasterizes a path on an explicit stroke()/fill(); the
        // v7 `lineStyle()` this replaces set a style and drew implicitly, so
        // the arcs were being built and never rendered.
        g.stroke({
          width: lineWidth,
          color: tintColor,
          alpha: opacityScale(Math.abs(score)),
        });
      });
      return g;
    });
  }
}

export default PixiArc;
