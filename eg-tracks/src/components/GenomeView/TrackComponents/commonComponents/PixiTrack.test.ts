import { afterEach, expect, it, vi } from "vitest";
import * as PIXI from "pixi.js";
import { PixiAnnotation } from "./annotation/PixiAnnotation";
import { PixiScene } from "./numerical/PixiScene";

// Keep Pixi's real layers, sprites and text. Only the browser's WebGL
// renderer and animation clock need substitutes in the Node test suite.
function setup() {
  const frames = new Set<(ticker: PIXI.Ticker) => void>();
  vi.stubGlobal("window", { devicePixelRatio: 1 });
  const ticker = PIXI.Ticker.shared;
  vi.spyOn(ticker, "add").mockImplementation(fn => { frames.add(fn); return ticker; });
  vi.spyOn(ticker, "remove").mockImplementation(fn => { frames.delete(fn); return ticker; });
  const stage = new PIXI.Container();
  const canvas = { setAttribute: vi.fn(), removeAttribute: vi.fn() };
  const destroy = vi.spyOn(PIXI.Application.prototype, "destroy").mockImplementation(() => {});
  vi.spyOn(PIXI.Application.prototype, "init").mockImplementation(async function (this: PIXI.Application) {
    this.stage = stage;
    Object.defineProperty(this, "canvas", { value: canvas });
    Object.defineProperty(this, "screen", { value: { width: 2, height: 20 } });
    Object.defineProperty(this, "renderer", { value: { background: {} } });
  });
  vi.spyOn(PIXI.Application.prototype, "render").mockImplementation(() => {});
  const tick = () => frames.forEach(fn => fn({ deltaTime: 40 } as PIXI.Ticker));
  return { frames, stage, destroy, tick };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

it("draws a single paused frame and cycles through empty BED layers without overlaying labels", async () => {
  const { frames, stage, tick } = setup();
  const track = new PixiAnnotation({
    width: 2, height: 20, playing: false, speed: [5], backgroundColor: "white",
    viewWindow: { start: 0 }, maxRows: 3,
    arrangeResults: [{ placements: [] }, { placements: [] }],
    trackModel: { tracks: [{ label: "A" }, { label: "B" }] },
  });
  Object.assign(track["host"], { current: { appendChild: vi.fn() } });
  await track.componentDidMount();
  const visible = () => stage.children.map(layer => layer.visible);
  expect(visible()).toEqual([true, false, true]);
  expect(stage.children[2]).toMatchObject({ text: "A" });
  expect(frames.size).toEqual(0);
  const play = (playing: boolean) => {
    const prev = { ...track.props };
    Object.assign(track.props, { playing });
    track.componentDidUpdate(prev);
  };
  play(true);
  tick();
  expect(visible()).toEqual([false, true, true]);
  expect(stage.children[2]).toMatchObject({ text: "B" });
  play(false);
  tick();
  expect(stage.children[2]).toMatchObject({ text: "B" });
  play(true);
  tick();
  expect(stage.children[2]).toMatchObject({ text: "A" });
  track.componentWillUnmount();
  expect(frames.size).toBe(0);
});

it("draws signed bars, hides missing pixels and changes the active source with the data", async () => {
  const { stage, tick } = setup();
  const scene = new PixiScene({
    width: 2, height: 20, speed: [5], xToValue: [[-3, 2], [null, 4]],
    scales: { min: -3, valueToY: value => 10 - value },
    dynamicLabels: ["first", "second"], dynamicColors: ["red", "blue"], useDynamicColors: true,
  });
  Object.assign(scene["host"], { current: { appendChild: vi.fn() } });
  await scene.componentDidMount();
  const [bars, label] = stage.children;
  expect(label).toMatchObject({ text: "first" });
  expect(bars.children[0]).toMatchObject({ scale: { y: 3 }, tint: 0xff0000 });
  expect(bars.children[1].visible).toBe(false);
  tick();
  expect(label).toMatchObject({ text: "second" });
  expect(bars.children[0]).toMatchObject({ scale: { y: -2 }, tint: 0x0000ff });
  expect(bars.children[1].visible).toBe(true);
  scene.componentWillUnmount();
});

it("disposes of a renderer closed while WebGL initializes", async () => {
  const { destroy, frames } = setup();
  const scene = new PixiScene({
    width: 2, height: 20, xToValue: [], scales: { min: 0, valueToY: value => value },
  });
  const host = { appendChild: vi.fn() };
  Object.assign(scene["host"], { current: host });
  const pending = scene.componentDidMount();
  scene.componentWillUnmount();
  await pending;
  expect(host.appendChild).not.toHaveBeenCalled();
  expect(destroy).toHaveBeenCalledOnce();
  expect(frames.size).toBe(0);
});
