import * as PIXI from "pixi.js";
import { colorString2number } from "../../../../../models/util";
import {
  getFeatureName,
  getFeatureIsReverseStrand,
} from "../../../../../models/Feature";
import { PixiTrack } from "../PixiTrack";

export const TOP_PADDING = 2;
export const ROW_VERTICAL_PADDING = 2;

interface PixiAnnotationProps {
  arrangeResults: Array<any>;
  viewWindow: { start: number };
  height: number;
  width: number;
  backgroundColor?: string;
  color?: string;
  color2?: string;
  speed?: number[];
  useDynamicColors?: boolean;
  dynamicColors?: string[];
  playing?: boolean;
  trackModel?: {
    tracks: { label: string }[];
  };
  rowHeight?: number;
  maxRows: number;
}

export class PixiAnnotation extends PixiTrack<PixiAnnotationProps> {
  protected drawLayers() {
    const { arrangeResults, rowHeight = 10 } = this.props;
    return arrangeResults.map((placementGroup, index) => {
      const layer = new PIXI.Container();
      const color = this.frameColor(index);
      placementGroup.placements.forEach((placement: any) => {
        const { xSpan, row, feature } = placement;
        const colorToUse = this.frameColor(index, getFeatureIsReverseStrand(feature));
        const itemWidth = Math.max(2, xSpan.end - xSpan.start);
        const s = new PIXI.Sprite(PIXI.Texture.WHITE);
        s.tint = colorString2number(colorToUse);
        const itemY = row * (rowHeight + ROW_VERTICAL_PADDING) + TOP_PADDING;
        s.position.set(xSpan.start, itemY);
        s.scale.set(itemWidth, rowHeight);
        layer.addChild(s);
        const st = new PIXI.Text({
          text: getFeatureName(feature),
          style: { fontFamily: "Arial", fontSize: rowHeight, fill: color },
        });
        st.position.set(xSpan.end + 2, itemY - TOP_PADDING);
        layer.addChild(st);
      });
      return layer;
    });
  }
}
