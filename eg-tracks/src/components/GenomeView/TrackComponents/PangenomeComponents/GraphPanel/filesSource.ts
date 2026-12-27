/* The files source: the sites of 50 bases or more and the counted smaller ones, made ready for the layout. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row), with PLAN-graph-files.md for what the files hold. */
import { FOLD_PX, KER_SUM, KR, LARGE_MIN, OWN_PX } from "./constants";
import { laneCurve, loopShape, lowerBound } from "./geometry";
import type { Pt } from "./geometry";
import { blockMaxOf } from "./plan";
import type { Del, ModelCore, Plan, RidgeSites, Shape, Trunk } from "./plan";
import type { FileSite, FileSites } from "./types";

/** A files stretch ready for the layout. Loop candidates are the listed sites that are not
    deletions (item c is site ITEM[c]); a deletion is a dashed bow or goes in the ridge. */
export interface FilesModel extends ModelCore {
  kind: "files";
  source: FileSites;
  ITEM: Int32Array;
  /** The deletions' sites, by start. */
  DELETIONS: Int32Array;
  /** Listed sites by start, for the cards. */
  SFROM: Float64Array;
}

/** A deletion: the way most haplotypes read has no bases where the reference has some. */
export const isDeletion = (s: FileSite): boolean => s.topBases === 0 && s.to > s.from;
/** How wide a lane site is: its reference span or its commonest way, the longer. */
const laneBases = (s: FileSite): number => Math.max(s.to - s.from, s.topBases);

export function makeFilesModel(src: FileSites): FilesModel {
  const sites = src.sites;
  const items: number[] = [],
    deletions: number[] = [];
  sites.forEach((s, i) => (isDeletion(s) ? deletions : items).push(i));
  const n = items.length,
    ITEM = Int32Array.from(items);
  const clo = new Float64Array(n),
    chi = new Float64Array(n),
    size = new Float64Array(n);
  let maxSpan = 0;
  for (let c = 0; c < n; c++) {
    const s = sites[ITEM[c]];
    clo[c] = s.from;
    chi[c] = s.to;
    size[c] = s.size;
    maxSpan = Math.max(maxSpan, s.to - s.from);
  }
  const DEL_LO = Float64Array.from(deletions, (i) => sites[i].from);
  let maxDel = 0;
  for (const i of deletions) maxDel = Math.max(maxDel, sites[i].to - sites[i].from);

  /* every listed site by its middle, for the ridge: a loop candidate by its item, a deletion by -1 - its number */
  const ridgeSites: RidgeSites = (() => {
    const all: [number, number, number, number][] = [];
    for (let c = 0; c < n; c++) {
      const s = sites[ITEM[c]];
      all.push([(s.from + s.to) / 2, s.size, c, s.size]);
    }
    deletions.forEach((i, d) => {
      const s = sites[i];
      all.push([(s.from + s.to) / 2, s.to - s.from, -1 - d, s.size]);
    });
    all.sort((p, q) => p[0] - q[0]);
    return {
      pos: Float64Array.from(all, (x) => x[0]),
      size: Float64Array.from(all, (x) => x[1]),
      id: Int32Array.from(all, (x) => x[2]),
      big: Float64Array.from(all, (x) => x[3]),
    };
  })();

  const m: FilesModel = {
    kind: "files",
    source: src,
    contig: src.contig,
    haplotypes: src.haplotypes,
    origin: src.from,
    n,
    clo,
    chi,
    /* a site is planned, and is a neighbour, from half a pixel of its size */
    measure: size,
    blockMax: blockMaxOf(size),
    csize: size,
    maxSpan,
    ITEM,
    DELETIONS: Int32Array.from(deletions),
    SFROM: Float64Array.from(sites, (s) => s.from),
    ridgeSites,
    sm: { k: NaN, plans: new Map(), shapes: new Map() },
    sprites: new Map(),
    /* the commonest way stands for the site: it leaves at from and comes back at to */
    trunk(c: number): Trunk {
      const s = sites[ITEM[c]];
      return { xIn: s.from, xOut: s.to, L: s.topBases, w: s.topHaplotypes };
    },
    spriteHaps: (c: number) => sites[ITEM[c]].topHaplotypes,
    skipSmall: (c: number, k: number) => size[c] < LARGE_MIN && laneBases(sites[ITEM[c]]) * k < OWN_PX,
    laneDrawn: (c: number, k: number) => laneBases(sites[ITEM[c]]) * k >= FOLD_PX - 1e-9,
    shape: (p: Plan, cap: number, k: number) => fileShape(m, p, cap, k),
    dels(lo: number, hi: number, k: number): Del[] {
      const out: Del[] = [];
      for (let d = lowerBound(DEL_LO, lo - maxDel); d < deletions.length && DEL_LO[d] <= hi; d++) {
        const s = sites[deletions[d]];
        if (s.to >= lo && (s.to - s.from) * k >= FOLD_PX - 1e-9) out.push({ a: s.from, b: s.to, site: deletions[d] });
      }
      return out;
    },
    /* small sites a base at the contig's 5th and 95th percentile, as a smoothed count at this zoom:
       sites a pixel times the kernel's sum, as the band's percentiles are of smoothed counts */
    ridgeScale: (k: number): [number, number] => [(src.ridgeLow / k) * KER_SUM, (src.ridgeHigh / k) * KER_SUM],
    /* each bin's count spread over the columns it covers */
    binsInto(raw: Float64Array, vs: number, k: number): void {
      const cols = raw.length,
        bb = src.binBases,
        counts = src.binCount;
      const x0 = vs - KR / k,
        x1 = vs + (cols - KR) / k;
      const b0 = Math.max(0, Math.floor((x0 - src.binStart) / bb)),
        b1 = Math.min(counts.length, Math.ceil((x1 - src.binStart) / bb));
      for (let i = b0; i < b1; i++) {
        const cnt = counts[i];
        if (!cnt) continue;
        const a = src.binStart + i * bb;
        const ca = (a - vs) * k + KR,
          cb = (a + bb - vs) * k + KR,
          per = cnt / (cb - ca);
        for (let c = Math.max(0, Math.floor(ca)), e = Math.min(cols, Math.ceil(cb)); c < e; c++) {
          const ov = Math.min(cb, c + 1) - Math.max(ca, c);
          if (ov > 0) raw[c] += per * ov;
        }
      }
    },
    /* one blue line over the stretch read */
    refSegments(vs: number, _ve: number, k: number, W: number): [number, number][] {
      const a = (src.from - vs) * k,
        b = (src.to - vs) * k;
      if (b < -10 || a > W + 10 || b <= a) return [];
      return [[Math.max(-10, a), Math.min(W + 10, b)]];
    },
  };
  return m;
}

/** A listed site at its true size: one stroke, the loop of its commonest way in its room (under the
    cap), or a lane at its height with eased grey links to the line. */
function fileShape(m: FilesModel, p: Plan, cap: number, k: number): Shape {
  const s = m.source.sites[m.ITEM[p.c]];
  const ax = (s.from - m.origin) * k,
    bx = (s.to - m.origin) * k,
    len = s.topBases * k;
  const out: Shape = { nodes: [], links: [], top: 0, trunkTop: 0 };
  let X1: Float64Array, Y1: Float64Array;
  if (p.kind === "loop") {
    const sh = loopShape(ax, bx, len, p.roomLo, p.roomHi, cap);
    X1 = Float64Array.from(sh.xs);
    Y1 = Float64Array.from(sh.hs);
  } else {
    const lane = laneCurve(ax, bx, len, p.lane);
    X1 = lane.X1;
    Y1 = lane.Y1;
    out.links.push(...lane.links);
  }
  const pts: Pt[] = Array.from(X1, (x, i) => [x, Y1[i]] as Pt);
  if (p.kind === "loop") out.trunk = pts;
  out.nodes.push({ seg: -1, pts, haps: s.topHaplotypes });
  for (const q of pts) if (q[1] > out.top) out.top = q[1];
  for (const l of out.links) for (const q of l) if (q[1] > out.top) out.top = q[1];
  for (let i = 0; i < Y1.length; i++) out.trunkTop = Math.max(out.trunkTop, Y1[i]);
  return out;
}
