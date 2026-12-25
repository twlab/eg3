/* What is under the pointer in a frame of the graph panel, with what its card needs. Source page: claude-memory/diagrams/graph-view-play/index.html (the Combined row). */
import { FOLD_PX, HIT, LARGE_MIN } from "./constants";
import { lowerBound } from "./geometry";
import type { Frame, Hit, PlacedLoop, SiteFacts, Strand } from "./layout";
import type { BandModel } from "./bandSource";
import type { FilesModel } from "./filesSource";

/** The node whose stroke passes within HIT px of the pointer, or null. */
function nearestSeg(strands: Strand[], mx: number, my: number): number | null {
  let best: number | null = null,
    bd = HIT;
  for (const s of strands) {
    const p = s.pts;
    for (let i = 0; i < Math.max(1, p.length - 1); i++) {
      const a = p[i],
        b = p[Math.min(i + 1, p.length - 1)];
      const dx = b[0] - a[0],
        dy = b[1] - a[1],
        l2 = dx * dx + dy * dy;
      const t = l2 ? Math.max(0, Math.min(1, ((mx - a[0]) * dx + (my - a[1]) * dy) / l2)) : 0;
      const d = Math.hypot(mx - a[0] - t * dx, my - a[1] - t * dy);
      if (d < bd) {
        bd = d;
        best = s.seg;
      }
    }
  }
  return best;
}

/** In order: a node stroke (the band), a loop (the band: drawn under its true size; the files: any; the
    lowest box wins), the ridge, the reference node under the pointer (the band). */
export function hitTest(frame: Frame, mx: number, my: number): Hit | null {
  const f = frame,
    m = f.model,
    base = f.base,
    W = f.width;
  const seg = m.kind === "band" ? nearestSeg(f.strands, mx, my) : null;
  if (seg !== null) return nodeHit(m as BandModel, seg);
  let best: PlacedLoop | null = null;
  for (const d of f.placed)
    if ((m.kind === "files" || !d.full) && mx >= d.x0 - 2 && mx <= d.x1 + 2 && my >= base - d.top - 4 && my <= base - 2 && (!best || d.top < best.top)) best = d;
  if (best) return m.kind === "band" ? bandLoop(f, m, best) : filesLoop(f, m, best);
  if (Math.abs(my - base) <= HIT && f.ridge[Math.max(0, Math.min(W - 1, Math.floor(mx)))] > 0) {
    const r = ridgeHit(f, mx);
    if (r) return r;
  }
  if (m.kind === "band" && Math.abs(my - base) <= HIT) {
    const x = f.view.start + mx / f.k,
      i = lowerBound(m.RX, x + 1e-9) - 1;
    if (i >= 0 && i < m.R) return nodeHit(m, i);
  }
  return null;
}

function nodeHit(m: BandModel, seg: number): Hit {
  if (seg < m.R) return { kind: "refNode", seg, id: m.SID[seg], bases: m.SLEN[seg], contig: m.contig, from: m.RX[seg], to: m.RX[seg + 1] };
  return { kind: "node", seg, id: m.SID[seg], bases: m.SLEN[seg], haplotypes: m.HAPS[seg], of: m.haplotypes };
}

/** The band's loop: its largest listed site, and the other sites starting under its box. */
function bandLoop(f: Frame, m: BandModel, d: PlacedLoop): Hit {
  const i = m.REP[d.key];
  if (i < 0) return { kind: "loop", key: d.key, contig: m.contig, site: null, from: m.clo[d.key], to: m.chi[d.key], basesOff: m.CBASES[d.key], smaller: 0, of: m.haplotypes };
  const src = m.source,
    ways: [number, number][] = [];
  for (let q = src.siteWay0[i]; q < src.siteWay0[i + 1]; q++) ways.push([src.wayBases[q], src.wayHaps[q]]);
  const site: SiteFacts = { from: m.FROM[i], to: m.FROM[i] + m.REF[i], refBases: m.REF[i], size: m.SIZE[i], ways, waysAll: ways.length, straight: src.siteStraight[i] };
  const a = f.view.start + d.x0 / f.k,
    b = f.view.start + d.x1 / f.k;
  const inStretch = lowerBound(m.FROM, b) - lowerBound(m.FROM, a);
  return { kind: "loop", key: d.key, contig: m.contig, site, from: site.from, to: site.to, basesOff: null, smaller: Math.max(0, inStretch - 1), of: m.haplotypes };
}

/** The bins' counts over [a, b), each bin by the share of it inside. */
function binsIn(m: FilesModel, a: number, b: number): number {
  const src = m.source,
    bb = src.binBases;
  let n = 0;
  for (let i = Math.max(0, Math.floor((a - src.binStart) / bb)); i < src.binCount.length && src.binStart + i * bb < b; i++) {
    const x0 = src.binStart + i * bb,
      ov = Math.min(b, x0 + bb) - Math.max(a, x0);
    if (ov > 0) n += (src.binCount[i] * ov) / bb;
  }
  return n;
}

/** The files' loop: its row, and the smaller sites under its box (listed ones and the counted ones). */
function filesLoop(f: Frame, m: FilesModel, d: PlacedLoop): Hit {
  const s = m.source.sites[d.site];
  const site: SiteFacts = {
    from: s.from,
    to: s.to,
    refBases: s.to - s.from,
    size: s.size,
    ways: [[s.topBases, s.topHaplotypes]],
    waysAll: s.ways,
    straight: s.straight,
    off: s.off,
    present: s.present,
    deleted: s.deleted,
  };
  const a = f.view.start + d.x0 / f.k,
    b = f.view.start + d.x1 / f.k;
  const listed = lowerBound(m.SFROM, b) - lowerBound(m.SFROM, a);
  const smaller = Math.max(0, listed - 1) + Math.round(binsIn(m, a, b));
  return { kind: "loop", key: d.key, contig: m.contig, site, from: s.from, to: s.to, basesOff: null, smaller, of: m.haplotypes };
}

/** The sites in the ridge within 15 px of the pointer: how many, and the largest. */
function ridgeHit(f: Frame, mx: number): Hit | null {
  const m = f.model,
    k = f.k,
    R = m.ridgeSites;
  const a = f.view.start + (mx - 15) / k,
    b = f.view.start + (mx + 15) / k;
  const left = (i: number) => {
    const id = R.id[i];
    return id >= 0 ? !f.own.has(id) : R.size[i] * k < FOLD_PX - 1e-9;
  };
  let n = 0,
    big = 0;
  for (let i = lowerBound(R.pos, a); i < R.pos.length && R.pos[i] < b; i++)
    if (left(i)) {
      n++;
      big = Math.max(big, R.big[i]);
    }
  if (m.kind === "band") {
    if (!n) return null;
    return { kind: "ridge", contig: m.contig, from: Math.max(m.BAND0, a), to: Math.min(m.BAND1, b), count: n, largest: big, listedFrom: null };
  }
  const listed = n;
  n += binsIn(m, a, b);
  if (!n) return null;
  return {
    kind: "ridge",
    contig: m.contig,
    from: Math.max(m.source.from, a),
    to: Math.min(m.source.to, b),
    count: n,
    largest: listed ? big : null,
    listedFrom: m.source.listedFrom || LARGE_MIN,
  };
}
