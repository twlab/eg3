/* Paints a frame of the graph panel on a canvas. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */
import {
  AURA_ALPHA,
  AURA_LEVELS,
  AURA_PX,
  BLUE,
  BOW_MAX,
  BOW_MIN,
  BOW_W,
  CORE_MAXPX,
  CORE_MIN,
  DASH,
  DOME_FOOT_ALPHA,
  DOME_TOP_ALPHA,
  DOT_R,
  GLASS,
  GLOW_ALPHA,
  GLOW_PX,
  GROUNDS,
  LABEL_FONT,
  LINK_W,
  REF_FOOT,
  REF_GLASS,
  REF_W,
  RULER_FONT,
  RULER_H,
  SHINE_ALPHA,
  STROKE,
  THEME,
} from "./constants";
import type { GroundColours } from "./constants";
import { fmt, scaleColour } from "./geometry";
import type { Pt } from "./geometry";
import type { Frame } from "./layout";

/** A label width measure for layoutFrame, from a canvas. */
export function canvasMeasure(ctx: CanvasRenderingContext2D): (text: string) => number {
  return (text: string) => {
    ctx.font = LABEL_FONT;
    return ctx.measureText(text).width;
  };
}

/** A deletion's bow from (ax, ay) to (bx, by): up over its shoulders, flat across, down. */
function traceSkipBow(p: CanvasRenderingContext2D, ax: number, ay: number, bx: number, by: number): void {
  const span = Math.abs(bx - ax),
    amp = Math.min(BOW_MAX, Math.max(BOW_MIN, span * 0.22)),
    dir = Math.sign(bx - ax) || 1;
  const peakY = Math.min(ay, by) - amp,
    shoulder = Math.min(span * 0.42, 90),
    run = Math.min(amp * 0.577, shoulder * 0.6);
  const x1 = ax + dir * shoulder,
    x2 = bx - dir * shoulder;
  p.quadraticCurveTo(ax + dir * run, peakY, x1, peakY);
  p.lineTo(x2, peakY);
  p.quadraticCurveTo(bx - dir * run, peakY, bx, by);
}

/** The ruler under the line: a tick at every minor step (3 px), a number at every step of 150 px or
    more (1, 2 or 5 times a power of ten), its tick 6 px. */
function drawRuler(ctx: CanvasRenderingContext2D, f: Frame, dpr: number, y0: number, G: GroundColours): void {
  const W = f.width,
    vs = f.view.start,
    bw = f.view.bases,
    k = f.k;
  const X = (p: number) => (p - vs) * k;
  ctx.setTransform(dpr, 0, 0, dpr, 0, y0 * dpr);
  ctx.fillStyle = G.ground;
  ctx.fillRect(0, 0, W, RULER_H);
  let step = 1;
  for (const m of [1, 2, 5])
    for (let e = 0; e < 10; e++) {
      const s = m * Math.pow(10, e);
      if (s * k >= 150 && (step === 1 || s < step)) step = s;
    }
  const minor = (step / 5) * k >= 4 ? step / 5 : step;
  ctx.fillStyle = G.tick;
  for (let p = Math.ceil(vs / minor) * minor; p <= vs + bw; p += minor) ctx.fillRect(Math.round(X(p) * 2) / 2 - 0.5, 0, 1, 3);
  ctx.font = RULER_FONT;
  ctx.textBaseline = "top";
  for (let p = Math.ceil(vs / step) * step; p <= vs + bw; p += step) {
    const x = X(p);
    ctx.fillStyle = G.tick;
    ctx.fillRect(Math.round(x * 2) / 2 - 0.5, 0, 1, 6);
    const t = fmt(p),
      tw = ctx.measureText(t).width;
    ctx.fillStyle = G.text;
    ctx.fillText(t, Math.min(W - tw - 2, Math.max(2, x - tw / 2)), 8);
  }
}

/* The ridge's colours: its thickness, 1 to 3 px, in this many shades of the scale. */
const RIDGE_SHADES = 9;
const ridgeShade = (thick: number): number => Math.round(Math.max(0, Math.min(1, (thick - CORE_MIN) / (CORE_MAXPX - CORE_MIN))) * (RIDGE_SHADES - 1));

function polyline(ctx: CanvasRenderingContext2D, pts: Pt[], dy = 0): void {
  ctx.moveTo(pts[0][0], pts[0][1] + dy);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1] + dy);
}

/** "rgb(r, g, b)" at an alpha. */
const faint = (rgb: string, alpha: number): string => rgb.replace("rgb(", "rgba(").replace(")", ", " + alpha + ")");

/** A stroke as glass: a soft glow round it, the stroke, and a thin light line along its top. */
function glassStroke(ctx: CanvasRenderingContext2D, pts: Pt[], colour: string, w: number): void {
  if (GLASS) {
    ctx.strokeStyle = faint(colour, GLOW_ALPHA);
    ctx.lineWidth = w + GLOW_PX;
    ctx.beginPath();
    polyline(ctx, pts);
    ctx.stroke();
  }
  ctx.strokeStyle = colour;
  ctx.lineWidth = w;
  ctx.beginPath();
  polyline(ctx, pts);
  ctx.stroke();
  if (GLASS) {
    ctx.strokeStyle = "rgba(255, 255, 255, " + SHINE_ALPHA + ")";
    ctx.lineWidth = Math.max(0.5, w * 0.3);
    ctx.beginPath();
    polyline(ctx, pts, -w * 0.25);
    ctx.stroke();
  }
}

/** A hill's see-through fill: under its curve down to the line, stronger at its top. */
function glassDome(ctx: CanvasRenderingContext2D, pts: Pt[], colour: string, base: number): void {
  let top = base;
  for (const p of pts) if (p[1] < top) top = p[1];
  if (base - top < 2) return;
  const shade = ctx.createLinearGradient(0, top, 0, base);
  shade.addColorStop(0, faint(colour, DOME_TOP_ALPHA));
  shade.addColorStop(1, faint(colour, DOME_FOOT_ALPHA));
  ctx.fillStyle = shade;
  ctx.beginPath();
  polyline(ctx, pts);
  ctx.closePath();
  ctx.fill();
}

/** A ring round a stroke under the pointer: the ring's colour, the ground, the stroke 1.6 times as thick. */
function paintRing(ctx: CanvasRenderingContext2D, pts: Pt[], col: string, G: GroundColours): void {
  ctx.beginPath();
  ctx.moveTo(pts[0][0], pts[0][1]);
  if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1]);
  for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
  ctx.strokeStyle = G.ring;
  ctx.lineWidth = STROKE * 1.6 + 3;
  ctx.stroke();
  ctx.strokeStyle = G.ground;
  ctx.lineWidth = STROKE * 1.6 + 1;
  ctx.stroke();
  ctx.strokeStyle = col;
  ctx.lineWidth = STROKE * 1.6;
  ctx.stroke();
}

/** Paint the frame. The caller sizes the canvas to round(width * dpr) x round(frame.height * dpr).
    Order: ground, ruler, then inside the panel's clip the hills' fills, grey links, dashed bows, the
    reference, the ridge, loops under their true size, strokes at true size, the ring; then labels
    and the note. */
export function drawFrame(ctx: CanvasRenderingContext2D, frame: Frame, dpr: number): void {
  const f = frame,
    W = f.width,
    base = f.base;
  const theme = THEME[f.ground],
    G = GROUNDS[f.ground];
  ctx.save();
  /* the defaults the drawing counts on */
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
  ctx.setLineDash([]);
  ctx.lineDashOffset = 0;
  ctx.shadowBlur = 0;
  ctx.shadowColor = "rgba(0, 0, 0, 0)";
  ctx.textAlign = "start";
  ctx.textBaseline = "alphabetic";

  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.fillStyle = G.ground;
  ctx.fillRect(0, 0, W, f.height);
  if (f.ruler) {
    drawRuler(ctx, f, dpr, base + REF_FOOT, G);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  ctx.save();
  ctx.beginPath();
  ctx.rect(0, 0, W, base + REF_FOOT);
  ctx.clip();
  /* the hills' see-through fills, under everything */
  if (GLASS) for (const d of f.domes) glassDome(ctx, d.pts, d.colour, base);
  /* grey links under the strokes */
  ctx.strokeStyle = theme.linkStrong;
  ctx.lineWidth = LINK_W;
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const l of f.links) polyline(ctx, l);
  ctx.stroke();
  /* deletions: dashed bows */
  ctx.setLineDash(DASH);
  ctx.lineWidth = BOW_W;
  ctx.beginPath();
  for (const b of f.bows) {
    if (b.bx < -40 || b.ax > W + 40) continue;
    ctx.moveTo(b.ax, base);
    traceSkipBow(ctx, b.ax, base, b.bx, base);
  }
  ctx.stroke();
  ctx.setLineDash([]);
  /* the ridge's aura, under the line: where more sites are, a taller and stronger haze in the
     scale's colour, fading upward; a level at a time */
  if (GLASS) {
    const top = base - REF_W / 2,
      level = new Int8Array(W).fill(-1);
    for (let x = 0; x < W; x++) {
      const thick = f.ridge[x];
      if (thick > 0) level[x] = Math.round(Math.max(0, Math.min(1, (thick - CORE_MIN) / (CORE_MAXPX - CORE_MIN))) * (AURA_LEVELS - 1));
    }
    for (let l = 0; l < AURA_LEVELS; l++) {
      const t = l / (AURA_LEVELS - 1),
        tall = AURA_PX[0] + (AURA_PX[1] - AURA_PX[0]) * Math.pow(t, 1.5),
        alpha = AURA_ALPHA[0] + (AURA_ALPHA[1] - AURA_ALPHA[0]) * t;
      let any = false;
      ctx.beginPath();
      for (let x = 0; x < W; x++) {
        if (level[x] !== l) continue;
        ctx.rect(x, top - tall, 1, tall);
        any = true;
      }
      if (!any) continue;
      const colour = scaleColour(theme, t),
        haze = ctx.createLinearGradient(0, top - tall, 0, top);
      haze.addColorStop(0, faint(colour, 0));
      haze.addColorStop(0.55, faint(colour, alpha * 0.25));
      haze.addColorStop(1, faint(colour, alpha));
      ctx.fillStyle = haze;
      ctx.fill();
    }
  }
  /* the reference: as glass, a glow, then light to dark across its width */
  const refPath = () => {
    ctx.beginPath();
    for (const [a, b] of f.refSegs) {
      ctx.moveTo(a, base);
      ctx.lineTo(b, base);
    }
  };
  ctx.lineCap = "round";
  if (GLASS) {
    ctx.strokeStyle = "rgba(7, 98, 229, " + GLOW_ALPHA + ")";
    ctx.lineWidth = REF_W + GLOW_PX;
    refPath();
    ctx.stroke();
    const across = ctx.createLinearGradient(0, base - REF_W / 2, 0, base + REF_W / 2);
    across.addColorStop(0, REF_GLASS[0]);
    across.addColorStop(0.5, REF_GLASS[1]);
    across.addColorStop(1, REF_GLASS[2]);
    ctx.strokeStyle = across;
  } else ctx.strokeStyle = BLUE;
  ctx.lineWidth = REF_W;
  refPath();
  ctx.stroke();
  /* the ridge: a band lying on the line, thicker and further along the scale where more sites
     are; drawn a shade at a time */
  const lineTop = base - REF_W / 2;
  for (let s = 0; s < RIDGE_SHADES; s++) {
    let any = false;
    ctx.beginPath();
    for (let x = 0; x < W; x++) {
      const thick = f.ridge[x];
      if (!(thick > 0) || ridgeShade(thick) !== s) continue;
      ctx.rect(x, lineTop - thick + 0.5, 1, thick);
      any = true;
    }
    if (!any) continue;
    ctx.fillStyle = scaleColour(theme, s / (RIDGE_SHADES - 1));
    ctx.fill();
  }
  /* loops under their true size: one stroke each */
  ctx.lineJoin = "round";
  ctx.lineCap = "round";
  for (const s of f.sprites) glassStroke(ctx, s.pts, s.colour, STROKE);
  /* strokes at true size; one too short is a dot */
  for (const s of f.strands) {
    if (s.dot) {
      ctx.fillStyle = s.colour;
      ctx.beginPath();
      ctx.arc(s.pts[0][0], s.pts[0][1], DOT_R, 0, 2 * Math.PI);
      ctx.fill();
      continue;
    }
    glassStroke(ctx, s.pts, s.colour, STROKE);
  }
  for (const r of f.rings) paintRing(ctx, r.pts, r.colour, G);
  ctx.restore();
  /* labels */
  ctx.font = LABEL_FONT;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillStyle = theme.note;
  for (const l of f.labels) ctx.fillText(l.text, l.x, l.y);
  if (f.note) {
    ctx.font = LABEL_FONT;
    ctx.textAlign = "right";
    ctx.fillStyle = theme.note;
    ctx.fillText(f.note, W - 8, 12);
  }
  ctx.restore();
}
