import React from "react";
import { MovieFramesContext } from "../../../../lib/MovieFrames";
import { framePaletteColor } from "../../../../models/dynamicTrack";
import * as PIXI from "pixi.js";
import { colorString2number } from "../../../../models/util";

export interface FrameTrack {
  id?: string | number;
  tracks?: { label?: string; name?: string }[];
}

interface FrameOptions {
  width: number;
  height: number;
  backgroundColor?: string;
  viewWindow?: { start: number };
  playing?: boolean;
  speed?: number[];
  steps?: number;
  dynamicLabels?: string[];
  trackModel?: FrameTrack;
  color?: string;
  color2?: string;
  useDynamicColors?: boolean;
  dynamicColors?: string[];
}

// Keep one canvas and one caption per track. The first frame must be drawn
// even when a saved session opens paused or a frame has no features.
export abstract class PixiTrack<P extends FrameOptions> extends React.PureComponent<P> {
  static contextType = MovieFramesContext;
  declare context: React.ContextType<typeof MovieFramesContext>;

  private unregister?: () => void;
  private readonly host = React.createRef<HTMLDivElement>();
  private app?: PIXI.Application;
  private generation = 0;
  private caption?: PIXI.Text;
  private position = 0;
  private playing = true;
  private count = 0;
  private layers: PIXI.Container[] = [];

  protected abstract drawLayers(): PIXI.Container[];

  protected getFrameCount() {
    return this.props.trackModel?.tracks?.length || this.layers.length;
  }

  protected showFrame(index: number) {
    this.layers.forEach((layer, i) => { layer.visible = i === index; });
  }

  // Only live playback should advance linked panels such as the 3D viewer.
  protected onPlaybackFrame?(index: number): void;

  protected frameColor(index: number, secondary = false) {
    const { dynamicColors, useDynamicColors, color, color2 } = this.props;
    return framePaletteColor(index, useDynamicColors, dynamicColors)
      || (secondary && color2) || color || "blue";
  }

  async componentDidMount() {
    const generation = ++this.generation;
    const app = new PIXI.Application();
    await app.init({
      width: this.props.width,
      height: this.props.height,
      autoDensity: true,
      resolution: window.devicePixelRatio,
      autoStart: false,
    });
    // A mode change or closing a track can race asynchronous WebGL setup.
    if (!this.host.current || generation !== this.generation) {
      app.destroy(true, { children: true });
      return;
    }
    this.app = app;
    this.host.current.appendChild(app.canvas);
    app.stage.eventMode = "static";
    app.stage.hitArea = app.screen;
    app.stage.on("pointerdown", this.onPointerDown);
    this.playing = this.props.playing !== false;
    this.redraw();
  }

  private invalidateMovie() {
    this.generation++;
    this.unregister?.();
    this.unregister = undefined;
  }

  componentWillUnmount() {
    this.invalidateMovie();
    PIXI.Ticker.shared.remove(this.tick);
    this.app?.destroy(true, { children: true });
    this.app = undefined;
    this.layers = [];
    this.caption = undefined;
  }

  componentDidUpdate(prev: P) {
    if (prev.playing !== this.props.playing) this.playing = this.props.playing !== false;
    if (this.app) this.redraw();
  }

  private redraw() {
    this.invalidateMovie();
    const app = this.app!;
    const { width, height, backgroundColor } = this.props;
    if (app.screen.width !== width || app.screen.height !== height) {
      app.renderer.resize(width, height);
    }
    const background = backgroundColor === "var(--bg-color)"
      ? getComputedStyle(this.host.current!).getPropertyValue("--bg-color").trim()
      : backgroundColor;
    app.renderer.background.color = colorString2number(background || "white");

    app.stage.removeChildren().forEach(layer => layer.destroy({ children: true }));
    this.layers = this.drawLayers();
    this.layers.forEach(layer => app.stage.addChild(layer));
    const fontSize = Math.min(15, Math.max(9, height - 3));
    this.caption = new PIXI.Text({
      text: "",
      style: { fontFamily: "Arial", fontSize, fill: 0x172536, stroke: { color: 0xffffff, width: 3 } },
    });
    this.caption.position.set((this.props.viewWindow?.start ?? 0) + 5, Math.max(0, height - fontSize - 7));
    app.stage.addChild(this.caption);
    this.count = this.getFrameCount();
    if (this.position >= this.count) this.position = 0;
    this.display();
    this.syncPlayback();
    this.registerMovie();
  }

  private frameLabel(index: number) {
    const member = this.props.trackModel?.tracks?.[index];
    return this.props.dynamicLabels?.[index] ?? member?.label ?? member?.name ?? "";
  }

  private get framesPerSecond() {
    return (this.props.speed?.[0] || 5) * 3 / 10;
  }

  private registerMovie() {
    const id = this.props.trackModel?.id;
    if (!this.context || id == null || id === "" || !Number.isSafeInteger(this.count) || this.count < 1) return;
    const app = this.app!;
    const caption = this.caption!;
    const generation = this.generation;
    const check = (index: number) => {
      // Never mix newly loaded loci or track settings into an earlier export.
      if (generation !== this.generation) throw new Error("The track changed. Start the export again.");
      if (!Number.isInteger(index) || index < 0 || index >= this.count) {
        throw new RangeError("Frame outside the track sequence.");
      }
    };
    this.unregister = this.context({
      id: String(id),
      canvas: app.canvas,
      count: this.count,
      fps: this.framesPerSecond,
      label: index => {
        check(index);
        return this.frameLabel(index);
      },
      draw: (index, context, ...rect) => {
        check(index);
        const current = Math.floor(this.position);
        const visible = caption.visible;
        // Render and copy in one turn, before WebGL can discard the buffer.
        // Neither the ticker nor the playback cursor needs to be changed.
        try {
          caption.visible = false;
          if (current !== index) this.showFrame(index);
          app.render();
          context.drawImage(app.canvas, ...rect);
        } finally {
          caption.visible = visible;
          if (current !== index) this.showFrame(current);
          app.render();
        }
      },
    });
  }

  private display() {
    const app = this.app!;
    const index = Math.floor(this.position);
    this.showFrame(index);
    this.onPlaybackFrame?.(index);
    const label = this.frameLabel(index);
    this.caption!.text = label;
    this.caption!.visible = !!label;
    if (label) app.canvas.setAttribute("aria-label", label);
    else app.canvas.removeAttribute("aria-label");
    app.render();
  }

  private onPointerDown = (event: PIXI.FederatedPointerEvent) => {
    if (event.button === 1) {
      this.playing = !this.playing;
      this.syncPlayback();
    }
  };

  private syncPlayback() {
    PIXI.Ticker.shared.remove(this.tick);
    if (this.playing && this.count > 1) PIXI.Ticker.shared.add(this.tick);
  }

  // Preserve the speed slider's rate at 60 Hz, give every frame equal
  // duration, and avoid rendering (or updating React) between frame changes.
  private tick = (ticker: PIXI.Ticker) => {
    const previous = Math.floor(this.position);
    this.position = (this.position + this.framesPerSecond * ticker.deltaTime / 60) % this.count;
    if (Math.floor(this.position) !== previous) this.display();
  };

  render() {
    const { width, height } = this.props;
    return <div ref={this.host} style={{ width, height }} />;
  }
}
