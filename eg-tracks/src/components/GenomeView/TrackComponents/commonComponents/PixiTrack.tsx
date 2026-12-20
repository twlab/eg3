import React from "react";
import { framePaletteColor } from "../../../../models/dynamicTrack";
import * as PIXI from "pixi.js";
import { colorString2number } from "../../../../models/util";

interface FrameOptions {
  width: number;
  height: number;
  backgroundColor?: string;
  viewWindow?: { start: number };
  playing?: boolean;
  speed?: number[];
  steps?: number;
  dynamicLabels?: string[];
  trackModel?: { tracks?: { label?: string; name?: string }[] };
  color?: string;
  color2?: string;
  useDynamicColors?: boolean;
  dynamicColors?: string[];
}

// Keep one canvas and one caption per track. The first frame must be drawn
// even when a saved session opens paused or a frame has no features.
export abstract class PixiTrack<P extends FrameOptions> extends React.PureComponent<P> {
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

  componentWillUnmount() {
    this.generation++;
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
  }

  private display() {
    const app = this.app!;
    const index = Math.floor(this.position);
    this.showFrame(index);
    const member = this.props.trackModel?.tracks?.[index];
    const label = this.props.dynamicLabels?.[index] ?? member?.label ?? member?.name ?? "";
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
    const speed = this.props.speed?.[0] || 5;
    this.position = (this.position + 0.005 * speed * ticker.deltaTime) % this.count;
    if (Math.floor(this.position) !== previous) this.display();
  };

  render() {
    const { width, height } = this.props;
    return <div ref={this.host} style={{ width, height }} />;
  }
}
