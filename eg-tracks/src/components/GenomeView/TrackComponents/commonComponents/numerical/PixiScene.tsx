import * as PIXI from "pixi.js";
import { colorString2number } from "../../../../../models/util";
import { PixiTrack, type FrameTrack } from "../PixiTrack";

interface PixiSceneProps {
  xToValue: Array<ArrayLike<unknown>>;
  scales: { valueToY: (value: number) => number; min: number };
  height: number;
  width: number;
  backgroundColor?: string;
  color?: string;
  speed?: number[];
  steps?: number;
  useDynamicColors?: boolean;
  dynamicColors?: string[];
  playing?: boolean;
  viewWindow?: { start: number };
  dynamicLabels?: string[];
  trackModel?: FrameTrack;
}

export class PixiScene extends PixiTrack<PixiSceneProps> {
  private sprites: PIXI.Sprite[] = [];

  protected getFrameCount() {
    return this.props.steps || this.props.xToValue.reduce(
      (count, values) => Math.max(count, values.length), 0,
    );
  }

  // Numerical tracks reuse the same bars across frames. A dbedgraph pixel
  // can have fewer data points than its neighbors and repeats independently.
  protected drawLayers() {
    const bars = new PIXI.Container();
    this.sprites = this.props.xToValue.map(() => bars.addChild(new PIXI.Sprite(PIXI.Texture.WHITE)));
    const { width, scales } = this.props;
    if (scales.min < 0) {
      const baseline = bars.addChild(new PIXI.Sprite(PIXI.Texture.WHITE));
      baseline.tint = 0x000000;
      baseline.position.set(0, scales.valueToY(0));
      baseline.scale.set(width, 0.5);
    }
    return [bars];
  }

  protected showFrame(index: number) {
    const { scales, xToValue } = this.props;
    const y = scales.valueToY(0);
    const color = colorString2number(this.frameColor(index));
    this.sprites.forEach((sprite, x) => {
      const values = xToValue[x];
      const value = values.length ? values[index % values.length] : null;
      if (typeof value !== "number" || !Number.isFinite(value)) {
        sprite.visible = false;
        return;
      }
      sprite.visible = true;
      sprite.tint = color;
      sprite.position.set(x, y);
      sprite.scale.set(1, scales.valueToY(value) - y);
    });
  }
}
