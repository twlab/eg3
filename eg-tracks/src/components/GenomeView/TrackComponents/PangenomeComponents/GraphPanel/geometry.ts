/* Plain geometry of the graph panel: loops, curves, heights, colours. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */
import { BOW_MAX, BOW_MIN, CORE_MAXPX, CORE_MIN, HUMP_WIDE, LANE, LOOP_STYLE, LOG_POINTS, MAX_LEGS, MAX_SAMPLES, MIN_LEGS, SQ2, STEP, WIDE_FREE } from "./constants";
import type { Theme } from "./constants";

/** A point in px: x, and y (up from the line inside a shape, down from the top on screen). */
export type Pt = [number, number];

/** The first index with arr[i] >= x. */
export function lowerBound(arr: ArrayLike<number>, x: number, lo = 0, hi = arr.length): number {
  while (lo < hi) {
    const m = (lo + hi) >> 1;
    if (arr[m] < x) lo = m + 1;
    else hi = m;
  }
  return lo;
}

/** The half angle of a circular arc of this length over this chord (0 when the chord is as long). */
export function arcHalfAngle(chord: number, length: number): number {
  if (length <= chord) return 0;
  const ratio = chord / length;
  let lo = 0,
    hi = Math.PI;
  for (let i = 0; i < 40; i++) {
    const mid = (lo + hi) / 2;
    if (Math.sin(mid) / mid > ratio) lo = mid;
    else hi = mid;
  }
  return (lo + hi) / 2;
}

export interface LoopPts {
  xs: number[];
  hs: number[];
}

/** A loop of length L from (ax, 0) to (bx, 0), ax <= bx: a circular arc as long as L when it fits in
    [lo, hi] and under maxH; otherwise up, a half circle as wide as the room (at least MIN_LEGS px,
    at most MAX_LEGS) and down, the feet eased into the legs by a curve leaving at 45 degrees. Past
    WIDE_FREE px the room is the neighbours': a tall loop may stand over its low neighbours. Too tall:
    only the legs are shortened. */
export function loopShape(ax: number, bx: number, L: number, lo: number, hi: number, maxH = Infinity): LoopPts {
  if (LOOP_STYLE === "hump") return humpShape(ax, bx, L, lo, hi, maxH);
  const xs: number[] = [],
    hs: number[] = [],
    step = Math.max(STEP, L / MAX_SAMPLES);
  const chord = bx - ax;
  if (L <= chord + 1e-6) {
    xs.push(ax, bx);
    hs.push(0, 0);
    return { xs, hs };
  }
  const theta = arcHalfAngle(chord, L),
    r = L / (2 * theta),
    mid = (ax + bx) / 2;
  const half = theta > Math.PI / 2 ? r : chord / 2;
  const arc = (): LoopPts => {
    const n = Math.max(8, Math.ceil(L / step));
    for (let i = 0; i <= n; i++) {
      const phi = -theta + (2 * theta * i) / n;
      xs.push(mid + r * Math.sin(phi));
      hs.push(r * (Math.cos(phi) - Math.cos(theta)));
    }
    return { xs, hs };
  };
  const arcTop = r * (1 - Math.cos(theta));
  if (mid - half >= lo && mid + half <= hi && arcTop <= maxH) return arc();
  const w = Math.max(MIN_LEGS, Math.min(MAX_LEGS, Math.max(hi - lo, WIDE_FREE), 2 * half));
  const c = hi - lo >= w ? Math.min(Math.max(mid, lo + w / 2), hi - w / 2) : mid;
  const xl = c - w / 2,
    xr = c + w / 2;
  const d = Math.max(2 * Math.abs(ax - xl), 2 * Math.abs(xr - bx), 2);
  const quad = (x0: number, cx: number, cy: number, x1: number, y1: number, n: number, out: Pt[]): Pt[] => {
    for (let i = 0; i <= n; i++) {
      const t = i / n,
        u = 1 - t;
      out.push([u * u * x0 + 2 * u * t * cx + t * t * x1, 2 * u * t * cy + t * t * y1]);
    }
    return out;
  };
  const qa = quad(ax, xl, d / 2, xl, d, 48, []),
    qb = quad(bx, xr, d / 2, xr, d, 48, []);
  const plen = (p: Pt[]): number => {
    let s = 0;
    for (let i = 1; i < p.length; i++) s += Math.hypot(p[i][0] - p[i - 1][0], p[i][1] - p[i - 1][1]);
    return s;
  };
  let leg = (L - plen(qa) - plen(qb) - (Math.PI * w) / 2) / 2;
  if (leg < 0) return arc();
  if (d + leg + w / 2 > maxH) leg = Math.max(0, maxH - d - w / 2);
  const nq = Math.max(4, Math.ceil(plen(qa) / step)),
    nq2 = Math.max(4, Math.ceil(plen(qb) / step));
  for (const [x, h] of quad(ax, xl, d / 2, xl, d, nq, [])) {
    xs.push(x);
    hs.push(h);
  }
  const nl = Math.max(1, Math.ceil(leg / step));
  for (let i = 1; i <= nl; i++) {
    xs.push(xl);
    hs.push(d + (leg * i) / nl);
  }
  const nt = Math.max(8, Math.ceil((Math.PI * w) / 2 / step));
  for (let i = 1; i <= nt; i++) {
    const phi = Math.PI - (Math.PI * i) / nt;
    xs.push(c + (w / 2) * Math.cos(phi));
    hs.push(d + leg + (w / 2) * Math.sin(phi));
  }
  for (let i = nl - 1; i >= 0; i--) {
    xs.push(xr);
    hs.push(d + (leg * i) / nl);
  }
  const back = quad(bx, xr, d / 2, xr, d, nq2, []).reverse();
  for (let i = 1; i < back.length; i++) {
    xs.push(back[i][0]);
    hs.push(back[i][1]);
  }
  return { xs, hs };
}

/** A hump for a site of length L from (ax, 0) to (bx, 0), ax <= bx: a smooth rise that leaves the
    line level and comes back level (half a cosine wave up, half down). Its height is half of what
    the site is longer than its stretch, at most maxH. Its width is the stretch, and at least
    HUMP_WIDE times its height where the room [lo, hi] lets it (never under MIN_LEGS px); it is
    centred on the stretch, moved only to stay in its room. */
export function humpShape(ax: number, bx: number, L: number, lo: number, hi: number, maxH = Infinity): LoopPts {
  const chord = bx - ax;
  if (L <= chord + 1e-6) return { xs: [ax, bx], hs: [0, 0] };
  const h = Math.min(maxH, (L - chord) / 2);
  const w = Math.max(chord, Math.min(Math.max(HUMP_WIDE * h, MIN_LEGS), Math.max(hi - lo, MIN_LEGS)));
  const mid = (ax + bx) / 2,
    c = hi - lo >= w ? Math.min(Math.max(mid, lo + w / 2), hi - w / 2) : mid;
  const n = Math.max(16, Math.min(MAX_SAMPLES, Math.ceil((w + 2 * h) / STEP))),
    xs: number[] = [],
    hs: number[] = [];
  for (let i = 0; i <= n; i++) {
    xs.push(c - w / 2 + (w * i) / n);
    hs.push((h * (1 - Math.cos((2 * Math.PI * i) / n))) / 2);
  }
  return { xs, hs };
}

/** A lane site's curve: len px long at the lane's height, centred over [lo, hi], with eased grey
    links from lo up to it and from it down to hi. Both sources use it. */
export function laneCurve(lo: number, hi: number, len: number, laneNo: number): { X1: Float64Array; Y1: Float64Array; links: Pt[][] } {
  const h = LANE * laneNo,
    sc = (lo + hi) / 2,
    s0 = sc - len / 2,
    s1 = sc + len / 2;
  const n = Math.max(1, Math.ceil((s1 - s0) / STEP)),
    X1 = new Float64Array(n + 1),
    Y1 = new Float64Array(n + 1).fill(h);
  for (let i = 0; i <= n; i++) X1[i] = s0 + ((s1 - s0) * i) / n;
  const links: Pt[][] = [];
  const ends: [number, number, boolean][] = [
    [lo, s0, true],
    [s1, hi, false],
  ];
  for (const [xa, xb, up] of ends) {
    const pts: Pt[] = [];
    for (let i = 0; i <= 10; i++) {
      const t = i / 10,
        e = t * t * (3 - 2 * t);
      pts.push([xa + (xb - xa) * t, h * (up ? e : 1 - e)]);
    }
    links.push(pts);
  }
  return { X1, Y1, links };
}

/** A dense polyline in px, y up; sign +1 when the outer side is to the left of the way it runs. */
export interface Curve {
  x: Float64Array;
  y: Float64Array;
  cum: Float64Array;
  len: number;
  sign: number;
  /** Never offset toward the reference line. */
  noDown?: boolean;
}
export function mkCurve(xs: Float64Array, ys: Float64Array, sign: number): Curve {
  const n = xs.length,
    cum = new Float64Array(n);
  for (let i = 1; i < n; i++) cum[i] = cum[i - 1] + Math.hypot(xs[i] - xs[i - 1], ys[i] - ys[i - 1]);
  return { x: xs, y: ys, cum, len: cum[n - 1] || 0, sign };
}
/** The point s px along (beyond the ends: straight on), with the outer side's unit normal. */
export function at(cv: Curve, s: number): [number, number, number, number] {
  const n = cv.x.length;
  if (n === 1) return [cv.x[0], cv.y[0], 0, cv.sign];
  let i = lowerBound(cv.cum, s, 0, n) - 1;
  i = Math.max(0, Math.min(n - 2, i));
  const dx = cv.x[i + 1] - cv.x[i],
    dy = cv.y[i + 1] - cv.y[i],
    l = Math.hypot(dx, dy) || 1;
  const t = (s - cv.cum[i]) / l;
  /* the normal from a wider stretch, so offsets do not kink at the samples */
  const a = Math.max(0, i - 2),
    b = Math.min(n - 1, i + 3);
  const ex = cv.x[b] - cv.x[a],
    ey = cv.y[b] - cv.y[a],
    el = Math.hypot(ex, ey) || 1;
  let nx = (-ey / el) * cv.sign,
    ny = (ex / el) * cv.sign;
  if (cv.noDown && ny < 0) {
    ny = 0;
    nx = nx < 0 ? -1 : 1;
  }
  return [cv.x[i] + dx * t, cv.y[i] + dy * t, nx, ny];
}
/** The curve's points from s0 to s1 px along it. */
export function slice(cv: Curve, s0: number, s1: number): Pt[] {
  const p0 = at(cv, s0),
    pts: Pt[] = [[p0[0], p0[1]]];
  for (let i = lowerBound(cv.cum, s0 + 1e-9, 0, cv.x.length); i < cv.x.length && cv.cum[i] < s1; i++) pts.push([cv.x[i], cv.y[i]]);
  const p1 = at(cv, s1);
  pts.push([p1[0], p1[1]]);
  return pts;
}

/** A site's smallest height for its size, before SIZE_UP: 8 at 50 bases, 14 at 300, 20 at 1 kb, 30 at 10 kb, 40 from 100 kb. */
export function logH(n: number): number {
  const l = Math.log10(Math.max(1, n)),
    P = LOG_POINTS;
  if (l <= P[0][0]) return P[0][1];
  for (let i = 1; i < P.length; i++)
    if (l <= P[i][0]) {
      const [a, ha] = P[i - 1],
        [b, hb] = P[i];
      return ha + ((hb - ha) * (l - a)) / (b - a);
    }
  return P[P.length - 1][1];
}

/** The theme's scale at t, 0 (few) to 1 (many): straight between its steps. */
export function scaleColour(theme: Theme, t: number): string {
  const S = theme.scale,
    at = Math.max(0, Math.min(1, t)) * (S.length - 1),
    i = Math.min(S.length - 2, Math.floor(at)),
    u = at - i;
  return "rgb(" + S[i].map((l, c) => Math.round(l + (S[i + 1][c] - l) * u)).join(", ") + ")";
}
/** Along the scale as more of the haplotypes go that way. */
export function heat(theme: Theme, haps: number, total: number): string {
  return scaleColour(theme, haps / total);
}

/** The ridge's thickness from a smoothed count: none under 0.5; 1 px at the 5th percentile, 3 px at
    the 95th, straight between; where the two are equal or the 95th is 1 or less, 1 px for one site. */
export function coreThick(v: number, p5: number, p95: number): number {
  if (v < 0.5) return 0;
  if (p95 > 1 && p95 > p5) return CORE_MIN + (CORE_MAXPX - CORE_MIN) * Math.min(1, Math.max(0, (v - p5) / (p95 - p5)));
  if (v <= 1) return CORE_MIN;
  return Math.min(CORE_MAXPX, CORE_MIN + ((CORE_MAXPX - CORE_MIN) * (v - 1)) / (Math.max(p95, 1.5) - 1));
}

/** The zoom level: the scale rounded down to a power of the square root of 2. */
export function levelOf(k: number): number {
  return Math.floor(Math.log(k) / Math.log(SQ2) + 1e-9);
}

/** A deletion's bow height over the line. */
export const bowTop = (a: number, b: number, k: number): number => Math.min(BOW_MAX, Math.max(BOW_MIN, (b - a) * k * 0.22)) + 1;

/** "2.0 kb", "37 bp". */
export function sizeText(n: number): string {
  if (n >= 1000) return (n / 1000).toFixed(n >= 10000 ? 0 : 1) + " kb";
  return n + " bp";
}
/** 36,314,369 */
export const fmt = (n: number): string => Math.round(n).toLocaleString("en-US");
