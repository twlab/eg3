export type MovieFormat = "mp4" | "gif";

interface MovieOptions {
  format: MovieFormat;
  canvas: HTMLCanvasElement;
  count: number;
  fps: number;
  signal: AbortSignal;
  draw: (index: number) => void;
  progress: (done: number) => void;
}

// Advance by source frame, independently of the display refresh rate. Give
// the browser time to paint progress and handle Cancel during CPU encoding.
async function writeFrames(
  { count, draw, progress, signal }: MovieOptions,
  write: (index: number) => void | Promise<void>,
) {
  let lastPaint = performance.now();
  for (let i = 0; i < count; i++) {
    signal.throwIfAborted();
    draw(i);
    await write(i);
    signal.throwIfAborted();
    progress(i + 1);
    if (performance.now() - lastPaint >= 16) {
      await new Promise(resolve => setTimeout(resolve, 0));
      lastPaint = performance.now();
    }
  }
  signal.throwIfAborted();
}

async function encodeGif(options: MovieOptions) {
  const { canvas, fps } = options;
  const { width, height } = canvas;
  const context = canvas.getContext("2d");
  if (!context) throw new Error("Unable to read the movie canvas.");
  const { GIFEncoder, applyPalette, quantize } = await import("gifenc");
  const gif = GIFEncoder();
  // Round frame boundaries in GIF centiseconds, not each frame's duration.
  const tick = (i: number) => Math.round(i * 100 / fps);
  await writeFrames(options, i => {
    const { data } = context.getImageData(0, 0, width, height);
    // The first frame's palette may lack the colors of later track samples.
    const palette = quantize(data, 256);
    gif.writeFrame(applyPalette(data, palette), width, height, {
      palette, repeat: 0, delay: 10 * (tick(i + 1) - tick(i)),
    });
  });
  gif.finish();
  return new Blob([gif.bytesView()], { type: "image/gif" });
}

async function encodeMp4(options: MovieOptions) {
  const { canvas, fps, signal } = options;
  const { width, height } = canvas;
  const { BufferTarget, CanvasSource, Mp4OutputFormat, Output, QUALITY_VERY_HIGH, canEncodeVideo } =
    await import("mediabunny");
  const settings = { quality: QUALITY_VERY_HIGH, contentHint: "detail" };
  if (!await canEncodeVideo("avc", { width, height, frameRate: fps, ...settings })) {
    throw new Error("This browser cannot encode MP4 at this size. Choose GIF or try a smaller view.");
  }
  signal.throwIfAborted();
  const target = new BufferTarget();
  const output = new Output({ format: new Mp4OutputFormat(), target });
  const video = new CanvasSource(canvas, { codec: "avc", ...settings });
  output.addVideoTrack(video, { frameRate: fps });
  try {
    await output.start();
    await writeFrames(options, i => video.add(i / fps, 1 / fps));
    await output.finalize();
    signal.throwIfAborted();
    if (!target.buffer?.byteLength) throw new Error("MP4 encoding failed. Try GIF instead.");
    return new Blob([target.buffer], { type: "video/mp4" });
  } finally {
    if (output.state !== "finalized") await output.cancel();
  }
}

export async function encodeMovie(options: MovieOptions): Promise<Blob> {
  options.signal.throwIfAborted();
  if (!Number.isSafeInteger(options.count) || options.count < 1 ||
      !Number.isFinite(options.fps) || options.fps <= 0) {
    throw new Error("Choose a positive frame count and playback speed.");
  }
  return options.format === "mp4" ? encodeMp4(options) : encodeGif(options);
}
