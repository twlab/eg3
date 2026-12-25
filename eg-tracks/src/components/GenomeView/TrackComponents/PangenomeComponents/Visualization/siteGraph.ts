import type { LinearModel } from "./linearModel";
import { pastelColor } from "./pangenomeModel";
import { BASE_COLORS } from "../../GenomeAlignComponents/Sequence";

/* ══════════════════════════════════════════════════════════════════════
   A multiallelic or nested site drawn as a graph, each node once (the
   user, 2026-12-23: "I do not want to draw all the possible alleles of the
   nested/multi inside the popup ... I want the nodes and its bp just drawn
   once"; PLAN-site-click.md in eg3/claude-memory, sections 2 and 3).

   The reference's nodes between the site's two anchors run along the top,
   blue-edged; a node only other alleles read sits under the reference node
   it stands for. The connectors between nodes are grey; one a selected
   haplotype takes (the reference is selected like any other) is drawn in
   that haplotype's colour instead, a strand for each that takes it. A stretch where no haplotype of interest leaves the
   reference's walk is folded to a dotted piece that a click opens. A
   smaller site inside with three or more ways through it has a yellow
   dashed border, the whole of a nested site a violet one.

   Three steps, none of them React's:
     siteGraphData   the site out of the model: the walk, the bases, the
                     alleles the band's tally counted, who reads which;
     prepSiteGraph   where alleles part from the reference's walk;
     drawSiteGraph   the layout and the drawing, as one SVG string.
   A string, since the card it replaces (siteDrawing.tsx: one row an
   allele) spent its time making elements: 34,880 of them and 0.6 to 0.9 s
   a click on a 6,183 bp nested site.

   The edges drawn are those the reference's walk and the counted alleles
   take, node after node. A node read on the other strand is the same
   node, drawn once, its bases forward.
   ══════════════════════════════════════════════════════════════════════ */

export type SiteGraphKind = "nested" | "multiallelic" | "neither";

export interface SiteGraphData {
  key: string;
  kind: SiteGraphKind;
  /** The pairs a merged site holds, on the walk below: [from, to, sealed]. */
  pairs: Array<[number, number, boolean]>;
  refName: string;
  contig: string;
  /** The reference's walk from the left anchor to the right one, both
      included, and where each node starts on the reference. */
  refPath: string[];
  refStarts: number[];
  /** A node's bases ("" where the band has none), its length, and how many
      haplotypes visit it. */
  seq: Record<string, string>;
  len: Record<string, number>;
  cnt: Record<string, number>;
  /** The alleles besides the reference's: the nodes between the anchors,
      and how many haplotypes read them. */
  readings: Array<{ nodes: string[]; count: number }>;
  /** How many read the reference's allele, and the haplotypes counted. */
  straight: number;
  total: number;
  /** The haplotypes with a walk in the band, the reference's included:
      what a node's visits are out of. */
  visitTotal: number;
  /** Haplotype -> the alleles it reads, by index (-1: the reference's). */
  hapReads: Record<string, number[]>;
  /** Haplotypes with a walk here and no allele counted. */
  uncounted: string[];
  /** The haplotypes of the rows on screen, in their order. */
  inView: string[];
  colors: Record<string, string>;
}

export const SITE_REF_COLOR = "#30afff";
/** A haplotype's colour; the reference's is its blue. */
export const siteHapColor = (data: SiteGraphData, name: string): string => (name === data.refName ? SITE_REF_COLOR : (data.colors[name] ?? pastelColor(name)));
/** The alleles a haplotype reads, by index; the reference reads its own (-1). */
export const siteHapReads = (data: SiteGraphData, name: string): number[] | undefined => (name === data.refName ? [-1] : data.hapReads[name]);

/** The site `key` of the model, or null where the band has no tally of it
    or the reference does not read both its anchors. */
export function siteGraphData(model: LinearModel, key: string): SiteGraphData | null {
  const carriers = model.carriers;
  const merged = carriers?.merged?.[key];
  const band = merged ?? carriers?.versions?.[key];
  if (!carriers || !band) return null;
  const [left, right] = key.split(">");
  const k0 = model.refSteps.findIndex((s) => s.id === left);
  const k1 = k0 < 0 ? -1 : model.refSteps.findIndex((s, k) => k > k0 && s.id === right);
  if (k0 < 0 || k1 < 0) return null;
  const refPath = model.refSteps.slice(k0, k1 + 1).map((s) => s.id);
  const refStarts = refPath.map((_, i) => model.origin + model.refOffset[k0 + i]);
  const readings = band.versions.map((v) => ({ nodes: v.nodes.map((n) => n.id), count: v.count }));
  const seq: Record<string, string> = {};
  const len: Record<string, number> = {};
  const cnt: Record<string, number> = {};
  const note = (id: string) => {
    if (id in seq) return;
    seq[id] = model.graph.seq.get(id) ?? carriers.versionNodes?.[id] ?? "";
    len[id] = model.lengths.get(id) ?? seq[id].length;
    cnt[id] = carriers.nodes[id] ?? 0;
  };
  refPath.forEach((id, i) => {
    note(id);
    /* The reference's own node: as long as the walk says. */
    if (!len[id] && i + 1 < refPath.length) len[id] = refStarts[i + 1] - refStarts[i];
  });
  for (const r of readings) r.nodes.forEach(note);

  /* Who reads which allele: the tally's list where the band sent one. */
  const hapReads: Record<string, number[]> = {};
  const add = (name: string, i: number) => {
    const list = (hapReads[name] ??= []);
    if (!list.includes(i)) list.push(i);
  };
  const names = carriers.versionWho;
  if (names) {
    band.versions.forEach((v, i) => (v.who ?? []).forEach((w) => names[w] !== undefined && add(names[w], i)));
    (band.straightWho ?? []).forEach((w) => names[w] !== undefined && add(names[w], -1));
  }
  /* The rows on screen: a row the list does not name is matched to an
     allele by its own steps between the two anchors (a pass on the other
     strand reads the right anchor first). */
  const lanes = (model.allLanes ?? model.lanes).filter((lane) => !lane.isReference);
  const inView = [...new Set(lanes.map((lane) => lane.label))];
  const colors: Record<string, string> = {};
  const bySteps = new Map<string, number>([[refPath.slice(1, -1).join(" "), -1]]);
  readings.forEach((r, i) => bySteps.set(r.nodes.join(" "), i));
  for (const lane of lanes) {
    colors[lane.label] = lane.color;
    if (hapReads[lane.label]) continue;
    for (const lane2 of [lane.whole ?? lane]) {
      for (const row of lane2.rows) {
        const a = row.steps.findIndex((s) => s.node === left);
        const b = a < 0 ? -1 : row.steps.findIndex((s, i) => i > a && s.node === right);
        let between: string[] | null = null;
        if (b > a && a >= 0) between = row.steps.slice(a + 1, b).map((s) => s.node);
        else {
          const c = row.steps.findIndex((s) => s.node === right);
          const d = c < 0 ? -1 : row.steps.findIndex((s, i) => i > c && s.node === left);
          if (d > c && c >= 0) between = row.steps.slice(c + 1, d).map((s) => s.node).reverse();
        }
        const found = between ? bySteps.get(between.join(" ")) : undefined;
        if (found !== undefined) add(lane.label, found);
      }
    }
  }
  const uncounted = [...new Set([...inView, ...(names ?? [])])].filter((name) => !hapReads[name] && name !== model.reference.label);

  const refIndex = new Map(refPath.map((id, i) => [id, i]));
  const pairs: Array<[number, number, boolean]> = [];
  for (const pair of merged?.pairs ?? []) {
    if (pair === key) continue;
    const [a, b] = pair.split(">");
    const ia = refIndex.get(a);
    const ib = refIndex.get(b);
    if (ia !== undefined && ib !== undefined) pairs.push([ia, ib, !!carriers.versions?.[pair]?.sealed]);
  }
  const nested = !!band.inner?.length || pairs.some(([, , sealed]) => sealed);
  const kind: SiteGraphKind = model.sites.find((one) => one.key === key)?.kind ?? (nested ? "nested" : readings.length >= 2 ? "multiallelic" : "neither");
  return {
    key,
    kind,
    pairs,
    refName: model.reference.label,
    contig: model.contig,
    refPath,
    refStarts,
    seq,
    len,
    cnt,
    readings,
    straight: band.straight,
    total: carriers.versionTotal ?? carriers.total ?? 0,
    visitTotal: carriers.total ?? carriers.versionTotal ?? 0,
    hapReads,
    uncounted,
    inView,
    colors,
  };
}

/* ── Where alleles part from the reference's walk ───────────────────── */

/* A bracket is a stretch an allele reads its own way: after the
   reference's node `a` it reads the nodes `pend` (none: a deletion) and
   comes back at the reference's node `b`. */

/** A bracket over this many reference nodes or more is drawn as an arc
    over them, not as an area. */
const LONG = 8;
/** A run of an allele's own nodes with no way in or out between its ends
    is drawn whole up to this many nodes; longer, as its first node, one
    piece for those between, and its last. */
const CHAIN_MOST = 5;
/** Where more long brackets than this have nodes of their own, only those
    a haplotype of interest reads are drawn. */
const LONGS_ALL = 8;
/** An area with more nodes off the reference's walk than this is crowded:
    only the alleles of the haplotypes of interest are drawn in it. */
const AREA_MOST = 24;
/** In a crowded area and in a long bracket, an allele's run of nodes past
    RUN_MOST is drawn as its first RUN_ENDS, one piece, and its last. */
const RUN_MOST = 6;
const RUN_ENDS = 2;

/** A stretch one or more alleles read their own way. */
interface Br {
  a: number;
  b: number;
  pend: string[];
  /** Over LONG reference nodes or more: an arc, in no area. */
  long: boolean;
  /** Its area, or -1 for a long one. */
  region: number;
}

export interface SiteGraphPrep {
  n: number;
  refIdx: Map<string, number>;
  L: string;
  R: string;
  /** Each allele's nodes between the anchors, a folded run as one key. */
  walks: string[][];
  /** A folded run's key -> how many nodes and bases it stands for, and
      the first of them. */
  chains: Map<string, { nodes: number; bp: number; first: string }>;
  /** The distinct brackets, and each allele's, in its walk's order. */
  brs: Br[];
  brOf: number[][];
  brSet: Array<Set<number>>;
  /** How many long brackets have nodes of their own. */
  longsWithNodes: number;
  /** The areas: stretches of the walk where short brackets overlap. */
  regions: Array<{ a: number; b: number }>;
  /** An area with too many nodes off the walk to draw every allele. */
  crowded: boolean[];
  /** An allele -> area -> how it reads the area. */
  depart: Array<Map<number, string>>;
  /** The ways through each area, the reference's included, and its kind. */
  ways: number[];
  regionKind: SiteGraphKind[];
  edges: Array<[string, string]>;
  edgeCount: Map<string, number>;
  samples: Array<{ sample: string; haps: Array<{ name: string; hap: string }> }>;
  /** A site small enough to be drawn whole. */
  small: boolean;
}

const prepared = new WeakMap<SiteGraphData, SiteGraphPrep>();

export function prepSiteGraph(s: SiteGraphData): SiteGraphPrep {
  const kept = prepared.get(s);
  if (kept) return kept;
  const n = s.refPath.length - 1;
  const refIdx = new Map(s.refPath.map((id, i) => [id, i]));
  const L = s.refPath[0];
  const R = s.refPath[n];
  /* A run of nodes off the reference's walk that every allele reading its
     first node reads to its last, none joining or leaving on the way, is
     one path whoever reads it: a long one is folded to one piece between
     its first node and its last (a telomere's alleles are thousands of
     nodes long). */
  const nextOf = new Map<string, Set<string>>();
  const prevOf = new Map<string, Set<string>>();
  const link = (u: string, v: string) => {
    (nextOf.get(u) ?? nextOf.set(u, new Set()).get(u)!).add(v);
    (prevOf.get(v) ?? prevOf.set(v, new Set()).get(v)!).add(u);
  };
  for (let i = 0; i < n; i++) link(s.refPath[i], s.refPath[i + 1]);
  for (const r of s.readings) {
    const ids = [L, ...r.nodes, R];
    for (let i = 0; i + 1 < ids.length; i++) link(ids[i], ids[i + 1]);
  }
  const only = (set: Set<string> | undefined) => (set && set.size === 1 ? set.values().next().value : undefined);
  const follows = (a: string) => {
    const b = only(nextOf.get(a));
    return b !== undefined && b !== a && !refIdx.has(b) && only(prevOf.get(b)) === a ? b : undefined;
  };
  const chains = new Map<string, { nodes: number; bp: number; first: string }>();
  const inChain = new Map<string, string>();
  for (const a of nextOf.keys()) {
    if (refIdx.has(a) || inChain.has(a)) continue;
    const before = only(prevOf.get(a));
    if (before !== undefined && !refIdx.has(before) && follows(before) === a) continue;
    const run = [a];
    const seen = new Set(run);
    for (let b = follows(a); b !== undefined && !seen.has(b); b = follows(b)) {
      run.push(b);
      seen.add(b);
    }
    if (run.length <= CHAIN_MOST) continue;
    const inner = run.slice(1, -1);
    const key = `C${inner[0]}`;
    chains.set(key, { nodes: inner.length, bp: inner.reduce((sum, id) => sum + (s.len[id] ?? 0), 0), first: inner[0] });
    for (const id of inner) inChain.set(id, key);
  }
  const walks = s.readings.map((r) => {
    const out: string[] = [];
    for (const id of r.nodes) {
      const key = inChain.get(id);
      if (key === undefined) out.push(id);
      else if (out[out.length - 1] !== key) out.push(key);
    }
    return out;
  });
  /* Each allele as its brackets (pointer rules 1 and 3 on the reference's
     nodes between the anchors): a node not on the walk, or one the allele
     has already passed, waits for the next reference node further on.
     Alleles that read a stretch the same way share its bracket. */
  const brs: Br[] = [];
  const brIndex = new Map<string, number>();
  const brOf: number[][] = [];
  const spans: Array<Array<[number, number]>> = [];
  for (const nodes of walks) {
    const mine: number[] = [];
    const where: Array<[number, number]> = [];
    let p = 0;
    let from = 0;
    for (let q = 0; q <= nodes.length; q++) {
      const k = q === nodes.length ? n : nodes[q] === R ? undefined : refIdx.get(nodes[q]);
      if (k === undefined || k <= p) continue;
      if (q > from || k > p + 1) {
        const pend = nodes.slice(from, q);
        const key = `${p}-${k}:${pend.join(",")}`;
        let bi = brIndex.get(key);
        if (bi === undefined) {
          bi = brs.length;
          brIndex.set(key, bi);
          brs.push({ a: p, b: k, pend, long: k - p >= LONG, region: -1 });
        }
        mine.push(bi);
        where.push([from, q]);
      }
      p = k;
      from = q + 1;
    }
    brOf.push(mine);
    spans.push(where);
  }
  const short = brs.filter((br) => !br.long).sort((x, y) => x.a - y.a || x.b - y.b);
  const regions: Array<{ a: number; b: number }> = [];
  for (const { a, b } of short) {
    const last = regions[regions.length - 1];
    if (last && a < last.b) last.b = Math.max(last.b, b);
    else regions.push({ a, b });
  }
  for (const br of brs) if (!br.long) br.region = regions.findIndex((r) => br.a >= r.a && br.b <= r.b);
  /* A crowded area: more nodes off the walk than a card can show (a
     telomere's site has a hundred alleles of hundreds of nodes in one). */
  const own = regions.map(() => new Set<string>());
  for (const br of brs) if (!br.long) for (const id of br.pend) if (!refIdx.has(id)) own[br.region].add(id);
  const crowded = own.map((set) => set.size > AREA_MOST);
  /* There, and in a long bracket, a long run is its ends and one piece. */
  const folded = brs.map((br, bi) => {
    if (!(br.long || crowded[br.region]) || br.pend.length <= RUN_MOST) return null;
    const inner = br.pend.slice(RUN_ENDS, -RUN_ENDS);
    const key = `G${bi}`;
    chains.set(key, {
      nodes: inner.reduce((sum, id) => sum + (chains.get(id)?.nodes ?? 1), 0),
      bp: inner.reduce((sum, id) => sum + (chains.get(id)?.bp ?? s.len[id] ?? 0), 0),
      first: chains.get(inner[0])?.first ?? inner[0],
    });
    return [...br.pend.slice(0, RUN_ENDS), key, ...br.pend.slice(-RUN_ENDS)];
  });
  walks.forEach((nodes, ri) => {
    for (let j = brOf[ri].length - 1; j >= 0; j--) {
      const run = folded[brOf[ri][j]];
      if (run) nodes.splice(spans[ri][j][0], spans[ri][j][1] - spans[ri][j][0], ...run);
    }
  });
  folded.forEach((run, bi) => {
    if (run) brs[bi].pend = run;
  });
  const brSet = brOf.map((list) => new Set(list));
  const depart = brOf.map((list) => {
    const m = new Map<number, string>();
    for (const bi of list) {
      const k = brs[bi].region;
      if (k >= 0) m.set(k, (m.get(k) ? `${m.get(k)}|` : "") + bi);
    }
    return m;
  });
  /* An area's ways: the reference's, and every other way a counted allele
     passes through it by nodes; an allele that skips it with a longer
     deletion has none here. Nested where a pair sealed on its own lies
     inside it; else multiallelic with three ways or more. */
  const ways = regions.map((rg, k) => {
    const set = new Set(["ref"]);
    s.readings.forEach((r, i) => {
      if (!r.count) return;
      if (brOf[i].some((bi) => brs[bi].long && brs[bi].a <= rg.a && brs[bi].b >= rg.b)) return;
      const w = depart[i].get(k);
      if (w) set.add(w);
    });
    return set.size;
  });
  const regionKind = regions.map((rg, k): SiteGraphKind => {
    const inside = s.pairs.some(([a, b, sealed]) => sealed && a >= rg.a && b <= rg.b && (a > rg.a || b < rg.b));
    return inside ? "nested" : ways[k] >= 3 ? "multiallelic" : "neither";
  });
  /* The edges: the walk's own, and those the alleles take. */
  const edgeCount = new Map<string, number>();
  const add = (u: string, v: string, c: number) => edgeCount.set(`${u}>${v}`, (edgeCount.get(`${u}>${v}`) ?? 0) + c);
  for (let i = 0; i < n; i++) add(s.refPath[i], s.refPath[i + 1], s.straight);
  s.readings.forEach((r, ri) => {
    const ids = [L, ...walks[ri], R];
    for (let i = 0; i + 1 < ids.length; i++) add(ids[i], ids[i + 1], r.count);
  });
  const edges = [...edgeCount.keys()].map((key) => key.split(">") as [string, string]).filter(([u, v]) => u !== v);
  /* The finder's list: the haplotypes with a walk here, by sample. */
  const bySample = new Map<string, Array<{ name: string; hap: string }>>();
  for (const name of [...Object.keys(s.hapReads), ...s.uncounted]) {
    const cut = name.lastIndexOf("#");
    const sample = cut < 0 ? name : name.slice(0, cut);
    const hap = cut < 0 ? "" : name.slice(cut + 1);
    const list = bySample.get(sample) ?? bySample.set(sample, []).get(sample)!;
    if (!list.some((one) => one.name === name)) list.push({ name, hap });
  }
  const samples = [...bySample.entries()]
    .map(([sample, haps]) => ({ sample, haps: haps.sort((x, y) => x.hap.localeCompare(y.hap, undefined, { numeric: true })) }))
    .sort((x, y) => x.sample.localeCompare(y.sample, undefined, { numeric: true }));
  const prep: SiteGraphPrep = {
    n,
    refIdx,
    L,
    R,
    walks,
    chains,
    brs,
    brOf,
    brSet,
    longsWithNodes: brs.filter((br) => br.long && br.pend.length).length,
    regions,
    crowded,
    depart,
    ways,
    regionKind,
    edges,
    edgeCount,
    samples,
    small: n - 1 <= 14 && regions.length <= 6,
  };
  prepared.set(s, prep);
  return prep;
}

/* ── The drawing ────────────────────────────────────────────────────── */

export interface SiteGraphUi {
  /** The haplotypes traced, in the tags' order. */
  selected: string[];
  /** The haplotypes whose whole path is made ready, to be lit from a tag. */
  lightable: string[];
  /** The folded stretches the reader opened, each a list of areas. */
  opened: number[][];
  /** The node clicked, by its key. */
  node: string | null;
  /** Haplotypes that pass the same nodes share one line. */
  merge: boolean;
}

export interface SiteGraphDrawing {
  svg: string;
  width: number;
  height: number;
  /** A fold's key -> the areas a click on it opens. */
  folds: Record<string, number[]>;
  /** For the checks. */
  info: {
    nodes: number;
    folds: number;
    open: number;
    candidates: number;
    traced: number;
    /** How many areas the fit was let open: null, all a haplotype of
        interest leaves the walk in. */
    budget: number | null;
    /** Runs of nodes folded to one piece. */
    chains: number;
    lines: number;
    bundles: number;
    /** Each traced allele's path broken (a node or fold it could not be led through). */
    broken: number;
    boxes: Array<{ key: string; fold: boolean; x0: number; x1: number; y0: number; y1: number }>;
  };
}

interface Item {
  key: string;
  id: string;
  kind: "ref" | "alt" | "fold";
  /** A reference node's place on the walk. */
  k: number;
  lane: number;
  col: number;
  w: number;
  x0: number;
  x1: number;
  label: string;
  shortened: boolean;
  /** A folded run of an allele's own nodes. */
  chain: boolean;
  /** A fold: the walk's nodes it lies between, its bases, the areas inside. */
  i: number;
  j: number;
  bp: number;
  sites: number;
  regionKs: number[];
}

interface Edge {
  u: Item;
  v: Item;
  kind: "straight" | "s" | "arc" | "corridor";
  key: string;
  span: number;
  depth: number;
}

interface Traced {
  name: string;
  color: string;
  ri: number;
  slot: number;
  seen: string[];
  up: number;
  down: number;
  segs: Seg[];
}

interface Seg {
  key: string;
  kind: "node" | "fold" | "link";
  a: Item;
  b?: Item;
  members: number[];
  slot: number;
  label?: boolean;
  dots?: boolean;
  done?: boolean;
}

const FOLD_W = 30;
const TEXT_H = 24;
const PITCH = 4.5;
const LANE_GAP = 46;
const PAD = 10;
const BUNDLE_INK = "#d6dae0";
/* A traced haplotype's strand of a connector: its width, and the most room
   the strands of one connector take together (less on an arc, whose
   neighbours run 16 px over and under it). */
const STRAND_W = 2.6;
const SPREAD = 18;
const SPREAD_ARC = 11;

const fmt = (n: number) => n.toLocaleString("en-US");
const esc = (t: unknown) => String(t).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const baseFill = (letter: string): string => (BASE_COLORS as Record<string, string>)[letter.toUpperCase()] ?? BASE_COLORS.N;
/** A base's cell: narrower where the drawing is long. */
const cellW = (compact: boolean) => (compact ? 10 : 11);

/** A node's bases as written: all of six or fewer; of a longer one the
    four next to where alleles part. */
function labelOf(seq: string, role: "head" | "tail" | "both"): string {
  if (!seq) return "…";
  if (seq.length <= 6) return seq;
  if (role === "head") return `${seq.slice(0, 4)}…`;
  if (role === "both") return `${seq.slice(0, 2)}…${seq.slice(-2)}`;
  return `…${seq.slice(-4)}`;
}

interface Layout {
  compact: boolean;
  colGap: number;
  candidates: number;
  traced: Traced[];
  m: number;
  open: Set<number>;
  groups: Array<{ idx: number; ks: number[] }>;
  items: Map<string, Item>;
  folds: Item[];
  foldOf: (k: number) => Item | undefined;
  kinds: Map<string, Edge>;
  arcs: Edge[];
  maxDepth: number;
  anyArcLabel: boolean;
  outer: boolean;
  H: number;
  laneTop: (lane: number) => number;
  width: number;
  maxLane: number;
  refShown: number[];
  /** A node off the walk -> its area, or its long bracket. */
  homeOf: Map<string, number | string>;
  /** The alleles of the haplotypes of interest. */
  interest: Set<number>;
}

function layoutOf(s: SiteGraphData, P: SiteGraphPrep, ui: SiteGraphUi): Layout {
  const compact = !P.small;
  /* A one-base node is a cell wide: the gap keeps room for the lines that
     turn between two columns. */
  const colGap = compact ? 17 : 24;
  const n = P.n;
  /* One line an allele a traced haplotype reads (one whose walks read the
     site two ways has two). */
  const traced: Traced[] = [];
  for (const name of ui.selected) for (const ri of siteHapReads(s, name) ?? []) traced.push({ name, color: siteHapColor(s, name), ri, slot: traced.length, seen: [], up: 0, down: 0, segs: [] });
  const m = traced.length;

  /* The areas open, by the site alone (the user, 2026-12-24): all of a
     small site; else every multiallelic or nested area. A plain area (the
     reference's way and one other) and a stretch every haplotype reads one
     way are shortened. Neither the haplotypes traced nor the card's width
     has a say: tracing one more draws its line and moves nothing, and a
     drawing wider than the card scrolls. The reader opens the rest. */
  const open = new Set<number>();
  P.regions.forEach((_, k) => {
    if (P.small || P.regionKind[k] !== "neither") open.add(k);
  });
  const candidates = open.size;
  const inRange = (k: number) => k >= 0 && k < P.regions.length;
  const groups = ui.opened.map((ks, idx) => ({ idx, ks: ks.filter((k) => inRange(k) && !open.has(k)) })).filter((g) => g.ks.length);
  for (const ks of ui.opened) for (const k of ks) if (inRange(k)) open.add(k);
  const shownRef = new Set([0, n]);
  for (const k of open) for (let i = P.regions[k].a; i <= P.regions[k].b; i++) shownRef.add(i);
  /* A long bracket (a long deletion, or a long stretch read another way):
     drawn where it is the whole site, and, by the site alone, every one
     where they are few; of many (a telomere's site has hundreds), only
     those a row on screen reads. The rows on screen are the same for as
     long as the card is open, so this too holds still while haplotypes
     are traced. */
  const longShown = new Set<number>();
  const interest = new Set([...traced.map((t) => t.ri), ...[...s.inView, ...ui.lightable].flatMap((name) => siteHapReads(s, name) ?? [])]);
  const readBy = (bi: number) => {
    for (const ri of interest) if (ri >= 0 && P.brSet[ri].has(bi)) return true;
    return false;
  };
  const onScreen = new Set(s.inView.flatMap((name) => s.hapReads[name] ?? []));
  const readOnScreen = (bi: number) => {
    for (const ri of onScreen) if (ri >= 0 && P.brSet[ri].has(bi)) return true;
    return false;
  };
  const counted = new Set<number>();
  s.readings.forEach((r, ri) => {
    if (r.count) for (const bi of P.brOf[ri]) counted.add(bi);
  });
  const fewLongs = !compact || P.brs.filter((br, bi) => br.long && counted.has(bi)).length <= LONGS_ALL;
  P.brs.forEach((br, bi) => {
    if (!br.long) return;
    const read = fewLongs ? counted.has(bi) : readOnScreen(bi);
    if (read || (br.a === 0 && br.b === n)) {
      shownRef.add(br.a);
      shownRef.add(br.b);
      longShown.add(bi);
    }
  });
  /* An area with one of those ends inside it is opened: its nodes lie on
     both sides of a node drawn, in no one fold. */
  P.regions.forEach((r, k) => {
    if (open.has(k)) return;
    let inside = false;
    for (const x of shownRef) if (x > r.a && x < r.b) inside = true;
    if (!inside) return;
    open.add(k);
    for (let i = r.a; i <= r.b; i++) shownRef.add(i);
  });
  /* The brackets drawn: those of an open area or a long bracket shown; in
     a crowded area, only those a haplotype of interest reads. Their nodes
     are the nodes drawn off the walk, each in the first of its brackets. */
  const visible = new Set([...shownRef].map((k) => s.refPath[k]));
  const drawn = new Set<number>();
  const homeOf = new Map<string, number | string>();
  P.brs.forEach((br, bi) => {
    if (!br.pend.length) return;
    if (br.long ? !longShown.has(bi) : !open.has(br.region)) return;
    if (!br.long && P.crowded[br.region] && !readBy(bi)) return;
    drawn.add(bi);
    for (const id of br.pend) {
      if (P.refIdx.has(id)) continue;
      visible.add(id);
      if (!homeOf.has(id)) homeOf.set(id, br.long ? `L${bi}` : br.region);
    }
  });

  /* Items: the nodes shown, and a fold for each stretch left out. */
  const items = new Map<string, Item>();
  const blank = { col: 0, w: 0, x0: 0, x1: 0, label: "", shortened: false, chain: false, i: 0, j: 0, bp: 0, sites: 0, regionKs: [] as number[] };
  const refShown = [...shownRef].sort((x, y) => x - y);
  for (const id of visible) {
    const k = P.refIdx.get(id);
    items.set(id, { ...blank, key: id, id, kind: k === undefined ? "alt" : "ref", k: k ?? -1, lane: k === undefined ? -1 : 0 });
  }
  const folds: Item[] = [];
  const layEdges: Array<[string, string]> = [];
  for (let t = 0; t + 1 < refShown.length; t++) {
    const i = refShown[t];
    const j = refShown[t + 1];
    const hidden = P.regions.map((r, k) => ({ r, k })).filter(({ r, k }) => !open.has(k) && r.a >= i && r.b <= j);
    if (j > i + 1 || hidden.length) {
      const bp = s.refStarts[j] - (s.refStarts[i] + s.len[s.refPath[i]]);
      const f: Item = { ...blank, key: `F${i}-${j}`, id: "", kind: "fold", k: -1, i, j, bp, sites: hidden.length, regionKs: hidden.map((h) => h.k), lane: 0 };
      folds.push(f);
      items.set(f.key, f);
      layEdges.push([s.refPath[i], f.key], [f.key, s.refPath[j]]);
    }
  }
  const foldOf = (k: number) => folds.find((f) => k > f.i && k < f.j);
  /* The edges among the nodes drawn. One that leads back along the
     reference's walk (a walk that reads it out of order) is drawn but
     places no column. */
  const graphEdges = P.edges.filter(([u, v]) => visible.has(u) && visible.has(v));
  for (const [u, v] of graphEdges) {
    const ku = P.refIdx.get(u);
    const kv = P.refIdx.get(v);
    if (ku !== undefined && kv !== undefined && kv <= ku) continue;
    layEdges.push([u, v]);
  }

  /* Columns: the longest path from the left anchor, so an allele's node
     sits under the reference node it stands for and inserted nodes push
     the next reference node on. An edge that closes a loop (an allele that
     reads a node again, or goes back along the walk) is drawn but places
     no column: the walk's own edges are followed first, so none of them
     is ever the one left out. */
  const out = new Map<string, string[]>();
  const dag = new Map<string, string[]>();
  for (const key of items.keys()) {
    out.set(key, []);
    dag.set(key, []);
  }
  for (const [u, v] of layEdges) out.get(u)!.push(v);
  const state = new Map<string, 1 | 2>();
  const order: string[] = [];
  for (const root of [P.L, ...items.keys()]) {
    if (state.has(root)) continue;
    const stack: Array<[string, number]> = [[root, 0]];
    state.set(root, 1);
    while (stack.length) {
      const top = stack[stack.length - 1];
      const nexts = out.get(top[0])!;
      if (top[1] < nexts.length) {
        const v = nexts[top[1]++];
        const st = state.get(v);
        if (st === 1) continue;
        dag.get(top[0])!.push(v);
        if (!st) {
          state.set(v, 1);
          stack.push([v, 0]);
        }
      } else {
        state.set(top[0], 2);
        order.push(top[0]);
        stack.pop();
      }
    }
  }
  const col = new Map<string, number>();
  for (let q = order.length - 1; q >= 0; q--) {
    const u = order[q];
    const c = col.get(u) ?? 0;
    col.set(u, c);
    for (const v of dag.get(u)!) col.set(v, Math.max(col.get(v) ?? 0, c + 1));
  }
  for (const it of items.values()) it.col = col.get(it.key) ?? 0;

  /* Lanes: the reference's nodes on lane 0; each allele's run of other
     nodes, commonest first, on the first lane below that is free over the
     run's columns. */
  const used: Array<Set<number>> = [new Set()];
  for (const it of items.values()) if (it.lane === 0) used[0].add(it.col);
  const take = (lane: number, lo: number, hi: number) => {
    while (used.length <= lane) used.push(new Set());
    for (let c = lo; c <= hi; c++) used[lane].add(c);
  };
  const free = (lane: number, lo: number, hi: number) => {
    if (!used[lane]) return true;
    for (let c = lo; c <= hi; c++) if (used[lane].has(c)) return false;
    return true;
  };
  for (const list of P.brOf) {
    for (const bi of list) {
      if (!drawn.has(bi)) continue;
      const run = [...new Set(P.brs[bi].pend)].filter((id) => items.get(id)?.lane === -1);
      if (!run.length) continue;
      let lo = Infinity;
      let hi = -Infinity;
      for (const id of run) {
        const c = items.get(id)!.col;
        lo = Math.min(lo, c);
        hi = Math.max(hi, c);
      }
      let lane = 1;
      while (!free(lane, lo, hi)) lane++;
      take(lane, lo, hi);
      /* Two of the run's nodes in one column (a loop left them unordered):
         the later one a lane down. */
      const mine = new Set<number>();
      for (const id of run) {
        const it = items.get(id)!;
        let own = lane;
        if (mine.has(it.col)) {
          own = lane + 1;
          while (!free(own, it.col, it.col)) own++;
          take(own, it.col, it.col);
        } else mine.add(it.col);
        it.lane = own;
      }
    }
  }
  /* A node no bracket placed (it cannot happen: every node off the walk is
     in a bracket) goes under everything. */
  for (const it of items.values()) {
    if (it.lane >= 0) continue;
    let lane = used.length;
    while (!free(lane, it.col, it.col)) lane++;
    take(lane, it.col, it.col);
    it.lane = lane;
  }
  const maxLane = Math.max(0, ...[...items.values()].map((it) => it.lane));

  /* Each node's bases as written: those next to where alleles part. */
  const regionOpenAt = (k: number) => [...open].some((q) => P.regions[q].a === k);
  const regionEndsAt = (k: number) => [...open].some((q) => P.regions[q].b === k);
  for (const it of items.values()) {
    if (it.kind === "fold") {
      it.w = FOLD_W;
      continue;
    }
    const chain = P.chains.get(it.id);
    if (chain) {
      it.label = `${fmt(chain.nodes)} nodes`;
      it.w = Math.max(FOLD_W, Math.ceil(it.label.length * 6.1) + 10);
      it.shortened = true;
      it.chain = true;
      continue;
    }
    let role: "head" | "tail" | "both" = "tail";
    if (it.kind === "ref") {
      if (it.k === 0) role = "tail";
      else if (it.k === n) role = "head";
      else if (regionEndsAt(it.k) && regionOpenAt(it.k)) role = "both";
      else if (regionEndsAt(it.k)) role = "head";
    }
    it.label = labelOf(s.seq[it.id] ?? "", role);
    it.w = [...it.label].length * cellW(compact);
    it.shortened = it.label.includes("…");
  }
  const nCols = Math.max(...[...items.values()].map((it) => it.col)) + 1;
  const colW = new Array<number>(nCols).fill(0);
  for (const it of items.values()) colW[it.col] = Math.max(colW[it.col], it.w);
  const colX: number[] = [];
  let x = PAD + 6;
  for (let c = 0; c < nCols; c++) {
    colX.push(x);
    x += (colW[c] || 10) + colGap;
  }
  const width = x - colGap + PAD + 6;
  for (const it of items.values()) {
    it.x0 = colX[it.col] + (colW[it.col] - it.w) / 2;
    it.x1 = it.x0 + it.w;
  }
  /* A fold reaches from the node before it to the node after it. */
  for (const f of folds) {
    f.x0 = items.get(s.refPath[f.i])!.x1;
    f.x1 = items.get(s.refPath[f.j])!.x0;
  }

  /* A node is as tall as its bases: a traced haplotype has no line of its
     own under them (the user, 2026-12-24), so tracing one moves nothing. */
  const H = TEXT_H;
  /* How each edge runs: straight to the next column, an S between lanes,
     an arc over what lies between two reference nodes, or along the gap
     between lanes. */
  const between = (u: Item, v: Item, laneLo: number, laneHi: number) => [...items.values()].some((it) => it.col > u.col && it.col < v.col && it.lane >= laneLo && it.lane <= laneHi);
  const kinds = new Map<string, Edge>();
  const arcs: Edge[] = [];
  for (const [uk, vk] of graphEdges) {
    const u = items.get(uk)!;
    const v = items.get(vk)!;
    if (v.col <= u.col) continue;
    let kind: Edge["kind"];
    if (v.col === u.col + 1) kind = u.lane === v.lane ? "straight" : "s";
    else if (u.lane === 0 && v.lane === 0) kind = between(u, v, 0, 0) ? "arc" : "straight";
    else {
      const lo = Math.min(u.lane, v.lane);
      const hi = Math.max(u.lane, v.lane);
      kind = between(u, v, lo, hi) ? "corridor" : u.lane === v.lane ? "straight" : "s";
    }
    const e: Edge = { u, v, kind, key: `${uk}>${vk}`, span: v.col - u.col, depth: 0 };
    if (kind === "arc") arcs.push(e);
    kinds.set(e.key, e);
  }
  /* An arc's height: above every arc inside it, and apart from any arc it
     half overlaps, so no two flat tops lie on one line. */
  arcs.sort((p, q) => p.span - q.span);
  for (const a of arcs) {
    const before = arcs.filter((b) => b !== a && b.depth);
    let d = 1 + Math.max(0, ...before.filter((b) => b.u.col >= a.u.col && b.v.col <= a.v.col).map((b) => b.depth));
    const crossing = before.filter((b) => b.u.col < a.v.col && a.u.col < b.v.col && !(b.u.col >= a.u.col && b.v.col <= a.v.col));
    while (crossing.some((b) => b.depth === d)) d++;
    a.depth = d;
  }
  const maxDepth = Math.max(0, ...arcs.map((a) => a.depth));
  const deleted = (a: Edge) => s.refStarts[a.v.k] - (s.refStarts[a.u.k] + s.len[a.u.id]);
  const anyArcLabel = arcs.some((a) => a.u.kind === "ref" && a.v.kind === "ref" && deleted(a) >= 50);
  /* A site with smaller sites inside has an outline round its whole
     extent, its place on it. */
  const outer = P.regions.length > 1;
  const TOP = 34 + (maxDepth ? 8 + maxDepth * 16 + (anyArcLabel ? 14 : 0) : 0) + (outer ? 16 : 0);
  const laneTop = (lane: number) => TOP + lane * (H + LANE_GAP);
  return { compact, colGap, candidates, traced, m, open, groups, items, folds, foldOf, kinds, arcs, maxDepth, anyArcLabel, outer, H, laneTop, width, maxLane, refShown, homeOf, interest };
}

const KIND_CLASS: Record<SiteGraphKind, string> = { nested: "nested", multiallelic: "multi", neither: "plain" };

/** The site drawn for what the reader chose, no wider than `maxW` where
    folding more can keep it so. */
export function drawSiteGraph(s: SiteGraphData, ui: SiteGraphUi, maxW: number): SiteGraphDrawing {
  const P = prepSiteGraph(s);
  /* What is open is the site's own matter (layoutOf): nothing is shortened
     further to fit the card, which scrolls when the drawing is wider. A
     ring on a traced line says it leaves the walk inside a shortened
     stretch. */
  void maxW;
  const Lo = layoutOf(s, P, ui);
  const budget: number | null = null;
  const { traced, items, folds, kinds, arcs, H, laneTop, width, colGap } = Lo;
  const n = P.n;
  const mid = (lane: number) => laneTop(lane) + TEXT_H / 2;
  /* A folded run stands for its nodes: their bases together, and as many
     haplotypes as read its first. */
  const lenOf = (it: Item) => P.chains.get(it.id)?.bp ?? s.len[it.id] ?? 0;
  const cntOf = (it: Item) => s.cnt[P.chains.get(it.id)?.first ?? it.id] ?? 0;
  /* A connector leaves and reaches a node at the middle of its bases. A
     strand of it runs `off` pixels under that line (over it, negative);
     null for the plain connector. */
  const yOf = (it: Item, off: number | null) => mid(it.lane) + (off ?? 0);
  /* A blocked edge runs in the gap between lanes next to its lower end. */
  const corridor = (u: Item, v: Item, off: number | null) => {
    const lane = u.lane === v.lane ? u.lane : Math.max(u.lane, v.lane) - 1;
    return laneTop(lane) + H + LANE_GAP / 2 + 3 + (off ?? 0);
  };
  const apexOf = (a: Edge, off: number | null) => laneTop(0) - 14 - a.depth * 16 + (off ?? 0);
  /* Where a strand turns up or down: strands side by side turn one after
     the other, as on a tube map. */
  const turn = (x: number, off: number | null, down: boolean, lo: number, hi: number) => (off === null ? x : Math.max(lo, Math.min(hi, x + (down ? -1 : 1) * off)));
  /** One edge's path; `off` a strand's offset, null for the plain connector. */
  const route = (e: Pick<Edge, "u" | "v" | "kind" | "depth">, off: number | null): string => {
    const { u, v, kind } = e;
    const yu = yOf(u, off);
    const yv = yOf(v, off);
    const x1 = u.x1;
    const x2 = v.x0;
    if (kind === "straight") return `M${x1},${yu} L${x2},${yv}`;
    if (kind === "s") {
      const mx = turn((x1 + x2) / 2, off, yv > yu, x1 + 3, x2 - 3);
      return `M${x1},${yu} C${mx},${yu} ${mx},${yv} ${x2},${yv}`;
    }
    if (kind === "arc") {
      /* Up beside the node it leaves, across flat, down beside the node
         it reaches: clear of everything drawn under it. */
      const apex = apexOf(e as Edge, off);
      const rr = Math.min(34, (x2 - x1) / 2);
      return `M${x1},${yu} C${x1 + rr * 0.55},${yu} ${x1 + rr * 0.45},${apex} ${x1 + rr},${apex} L${x2 - rr},${apex} C${x2 - rr * 0.45},${apex} ${x2 - rr * 0.55},${yv} ${x2},${yv}`;
    }
    const yc = corridor(u, v, off);
    const g = colGap - 4;
    const a = turn(x1 + g / 2, off, yc > yu, x1 + 2, x1 + g - 2);
    const b = turn(x2 - g / 2, off, yv > yc, x2 - g + 2, x2 - 2);
    return `M${x1},${yu} C${a},${yu} ${a},${yc} ${a + g / 2},${yc} L${b - g / 2},${yc} C${b},${yc} ${b},${yv} ${x2},${yv}`;
  };
  const linkOf = (a: Item, b: Item): Pick<Edge, "u" | "v" | "kind" | "depth"> => kinds.get(`${a.key}>${b.key}`) ?? { u: a, v: b, kind: a.lane === b.lane ? "straight" : "s", depth: 0 };

  const parts: string[] = [];
  const push = (str: string) => parts.push(str);

  /* A stretch of the reference as the view writes places; the end's
     leading digits left out where they are the start's. */
  const placeOf = (a: number, b: number) => {
    const from = s.refStarts[a] + s.len[s.refPath[a]];
    const to = s.refStarts[b] - 1;
    if (to <= from) return fmt(from);
    const p = fmt(from).split(",");
    const q = fmt(to).split(",");
    let i = 0;
    while (i < q.length - 1 && p[i] === q[i]) i++;
    return `${p.join(",")}–${q.slice(i).join(",")}`;
  };

  /* Each area shown, and its kind; a site that is one area is in its own
     kind. Borders go behind everything, in the slot kept here. */
  interface Area {
    k: number;
    inside: Item[];
    xa: number;
    xb: number;
    ya: number;
    yb: number;
    cls: string;
    text: string;
    word: string;
  }
  const areas: Area[] = [];
  for (const k of [...Lo.open].sort((a, b) => a - b)) {
    const r = P.regions[k];
    const inside = [...items.values()].filter((it) => (it.kind === "ref" && it.k > r.a && it.k < r.b) || (it.kind === "alt" && Lo.homeOf.get(it.id) === k));
    if (!inside.length) continue;
    const xa = Math.min(...inside.map((it) => it.x0)) - 6;
    const xb = Math.max(...inside.map((it) => it.x1)) + 6;
    const lanes = Math.max(...inside.map((it) => it.lane));
    const kind = Lo.outer ? P.regionKind[k] : s.kind;
    areas.push({ k, inside, xa, xb, ya: laneTop(0) - 9, yb: laneTop(lanes) + H + (inside.some((it) => it.shortened) ? 19 : 9), cls: KIND_CLASS[kind], text: placeOf(r.a, r.b), word: kind === "neither" ? "" : kind });
  }
  const areaSlot = parts.length;
  push("");

  /* An allele's walk through what is drawn: a node, or the fold that holds it. */
  let broken = 0;
  const seenOf = (ri: number): string[] => {
    const seen: string[] = [];
    const put = (key: string | undefined) => {
      if (key === undefined) broken++;
      else if (seen[seen.length - 1] !== key) seen.push(key);
    };
    if (ri < 0) {
      s.refPath.forEach((id, k) => put(items.has(id) ? id : Lo.foldOf(k)?.key));
      return seen;
    }
    /* A node not drawn is in the fold at the allele's place on the walk. */
    let p = 0;
    for (const id of [P.L, ...P.walks[ri], P.R]) {
      const k = P.refIdx.get(id);
      if (k !== undefined && k > p) p = k;
      if (items.has(id)) put(id);
      else put((k !== undefined ? Lo.foldOf(k) : folds.find((f) => f.i <= p && p < f.j))?.key);
    }
    return seen;
  };
  for (const t of traced) {
    t.seen = seenOf(t.ri);
    /* How high and how low the walk goes: over arcs, or down to lower lanes. */
    for (let q = 0; q + 1 < t.seen.length; q++) {
      const e = kinds.get(`${t.seen[q]}>${t.seen[q + 1]}`);
      if (e && e.kind === "arc") t.up = Math.max(t.up, e.depth);
      t.down = Math.max(t.down, items.get(t.seen[q])!.lane);
    }
  }
  const brokenTraced = broken;
  /* Side by side: those that climb over arcs on top, those that go deepest
     at the bottom, so a strand leaving the others need not cross them. */
  if (ui.merge) for (const t of traced) t.slot = 0;
  else [...traced].sort((p, q) => q.up - p.up || p.down - q.down || p.slot - q.slot).forEach((t, k) => (t.slot = k));

  /* The connectors the traced haplotypes take (the user, 2026-12-24: "a
     hap path should just change the grey to the hap path if it uses that
     connector, if there are more than one hap using the connector, do a
     another strand of the hap color"). A haplotype has no line of its own:
     a connector it takes is drawn in its colour in place of the grey
     one; a connector several take is as many strands side by side, each in
     its haplotype's colour. The reference is one of them: its path is
     drawn, blue, only while it is selected ("the ref path should have to
     be selected too to be shown"). Nothing runs
     through a node, so a haplotype's path is its coloured connectors, not
     one unbroken line. Merged: one strand a connector, a shared one light
     grey with "×N". A connector is a link between two nodes drawn, or a
     stretch left out (`b` undefined). */
  interface Use {
    a: Item;
    b?: Item;
    members: number[];
  }
  interface Strand {
    names: string[];
    color: string;
    off: number;
    w: number;
  }
  const uses = new Map<string, Use>();
  const useOf = (key: string, a: Item, b: Item | undefined, ti: number) => {
    let use = uses.get(key);
    if (!use) uses.set(key, (use = { a, b, members: [] }));
    if (!use.members.includes(ti)) use.members.push(ti);
  };
  traced.forEach((t, ti) => {
    for (let q = 0; q < t.seen.length; q++) {
      const it = items.get(t.seen[q])!;
      if (it.kind === "fold") useOf(`F${it.key}`, it, undefined, ti);
      if (q + 1 < t.seen.length) {
        const nx = items.get(t.seen[q + 1])!;
        if (it.kind !== "fold" && nx.kind !== "fold") useOf(`${it.key}>${nx.key}`, it, nx, ti);
      }
    }
  });
  /* A connector's strands: one a haplotype (a haplotype whose walks read
     the site two ways has one where they share a connector), in the order
     of their slots, about the connector's middle line; closer and thinner
     where many share it, so they stay within a node's height. */
  const strandsOf = new Map<string, Strand[]>();
  for (const [key, use] of uses) {
    const names = [...new Set([...use.members].sort((p, q) => traced[p].slot - traced[q].slot || p - q).map((ti) => traced[ti].name))];
    if (ui.merge) {
      strandsOf.set(key, [{ names, color: names.length > 1 ? BUNDLE_INK : siteHapColor(s, names[0]), off: 0, w: names.length > 1 ? 3 : STRAND_W }]);
      continue;
    }
    const arc = !!use.b && linkOf(use.a, use.b).kind === "arc";
    const pitch = Math.min(PITCH, (arc ? SPREAD_ARC : SPREAD) / names.length);
    const w = Math.max(1, Math.min(STRAND_W, pitch - 1.3));
    strandsOf.set(
      key,
      names.map((name, j) => ({ names: [name], color: siteHapColor(s, name), off: (j - (names.length - 1) / 2) * pitch, w })),
    );
  }
  /** How far a connector's strands reach from its middle line. */
  const reachOf = (key: string) => Math.max(0, ...(strandsOf.get(key) ?? []).map((st) => Math.abs(st.off) + st.w / 2));
  const offOf = (key: string, name: string) => strandsOf.get(key)?.find((st) => st.names.includes(name))?.off ?? 0;

  /* The plain connectors, where no traced haplotype takes them: grey.
     First every edge between two nodes drawn but the walk's own. */
  const refNext = new Set<string>();
  for (let t = 0; t + 1 < Lo.refShown.length; t++) refNext.add(`${s.refPath[Lo.refShown[t]]}>${s.refPath[Lo.refShown[t + 1]]}`);
  const deleted = (e: Edge) => s.refStarts[e.v.k] - (s.refStarts[e.u.k] + s.len[e.u.id]);
  const tipOf = (e: Edge) => {
    const c = P.edgeCount.get(e.key) ?? 0;
    let tip = `${fmt(c)} of ${fmt(s.total)} haplotypes take this edge`;
    if (e.u.kind === "ref" && e.v.kind === "ref" && e.v.k > e.u.k + 1) tip += ` · ${fmt(deleted(e))} bp deleted`;
    return tip;
  };
  for (const e of kinds.values()) {
    if (refNext.has(e.key) && e.kind !== "arc") continue;
    if (uses.has(e.key)) continue;
    push(`<path class="edge" d="${route(e, null)}"><title>${esc(tipOf(e))}</title></path>`);
  }
  for (const a of arcs) {
    if (a.u.kind !== "ref" || a.v.kind !== "ref") continue;
    const bp = deleted(a);
    /* On a long arc, near its left end, where the card opens. */
    const far = a.v.x0 - a.u.x1 > 520;
    if (bp >= 50) push(`<text class="arclbl" x="${far ? a.u.x1 + 46 : (a.u.x1 + a.v.x0) / 2}" y="${apexOf(a, null) - 6 - reachOf(a.key)}"${far ? ' style="text-anchor:start"' : ""}>${fmt(bp)} bp deleted</text>`);
  }
  /* Then the walk's own, where no traced haplotype takes them: grey like
     the others, dotted through a stretch left out. */
  for (let t = 0; t + 1 < Lo.refShown.length; t++) {
    const u = items.get(s.refPath[Lo.refShown[t]])!;
    const v = items.get(s.refPath[Lo.refShown[t + 1]])!;
    const folded = folds.find((f) => f.i === Lo.refShown[t]);
    if (uses.has(folded ? `F${folded.key}` : `${u.key}>${v.key}`)) continue;
    const real = folded ? undefined : kinds.get(`${u.key}>${v.key}`);
    push(`<path class="${folded ? "edge gap" : "edge"}" d="M${u.x1},${mid(0)} L${v.x0},${mid(0)}">${real ? `<title>${esc(tipOf(real))}</title>` : ""}</path>`);
  }
  const boxH = (it: Item) => (it.kind === "fold" ? H : TEXT_H);

  /* The nodes: the ground, the bases' cells, the border over them. No id
     and no count on them: a click on a node says both (the note below). */
  const openRegionOf = (it: Item) => it.kind === "ref" && [...Lo.open].some((q) => it.k > P.regions[q].a && it.k < P.regions[q].b);
  for (const it of items.values()) {
    if (it.kind === "fold") continue;
    if (it.chain) {
      const top = laneTop(it.lane);
      const cx = it.x0 + it.w / 2;
      const tip = `${it.label} in a row, ${fmt(lenOf(it))} bp: no allele joins or leaves between them\n${fmt(cntOf(it))} of ${fmt(s.visitTotal)} haplotypes`;
      push(`<g class="node" data-node="${esc(it.key)}"><rect class="n-chain" x="${it.x0}" y="${top}" width="${it.w}" height="${boxH(it)}" rx="2"><title>${esc(tip)}</title></rect><text class="bases more" x="${cx}" y="${top + TEXT_H / 2 + 4}">${it.label}</text><text class="bp" x="${cx}" y="${top + boxH(it) + 12}">${fmt(lenOf(it))} bp</text></g>`);
      continue;
    }
    const cls = it.kind === "alt" ? "n-alt" : openRegionOf(it) ? "n-refal" : "n-shared";
    const seq = s.seq[it.id] ?? "";
    const tip = `node ${it.id}\n${fmt(s.len[it.id])} bp · ${fmt(s.cnt[it.id] ?? 0)} of ${fmt(s.visitTotal)} haplotypes${seq ? `\n${seq.length > 60 ? `${seq.slice(0, 60)}…` : seq}` : ""}`;
    const cx = it.x0 + it.w / 2;
    const top = laneTop(it.lane);
    push(`<g class="node" data-node="${esc(it.key)}"><rect class="${cls}" x="${it.x0}" y="${top}" width="${it.w}" height="${boxH(it)}" rx="2"><title>${esc(tip)}</title></rect>`);
    const cw = cellW(Lo.compact);
    const letters = [...it.label];
    const from = cx - (letters.length * cw) / 2;
    letters.forEach((ch, i) => {
      const more = ch === "…";
      if (!more) push(`<rect class="cell" x="${from + i * cw}" y="${top}" width="${cw}" height="${TEXT_H}" fill="${baseFill(ch)}"/>`);
      push(`<text class="bases${more ? " more" : ""}" x="${from + (i + 0.5) * cw}" y="${top + TEXT_H / 2 + 4}">${esc(ch)}</text>`);
    });
    push(`<rect class="n-edge ${cls}" x="${it.x0}" y="${top}" width="${it.w}" height="${boxH(it)}" rx="2"/>`);
    if (it.shortened) push(`<text class="bp" x="${cx}" y="${top + boxH(it) + 12}">${fmt(s.len[it.id])} bp</text>`);
    push(`</g>`);
  }
  /* The folds: how many sites are not drawn, else how many bases. */
  for (const f of folds) {
    const words = f.sites ? `${f.sites} site${f.sites > 1 ? "s" : ""}` : f.bp ? `${fmt(f.bp)} bp` : "";
    push(`<text class="bp" x="${(f.x0 + f.x1) / 2}" y="${laneTop(0) + H + 12}">${words}</text>`);
  }

  /* The traced haplotypes' strands, over the nodes: all the dark edges
     first, then all the strands, so none is broken by the one beside it. A
     strand ends where the node's box begins. Through a stretch left out it
     is dashed, with a ring where its haplotype leaves the reference's walk
     inside. */
  const casings: string[] = [];
  const strokes: string[] = [];
  let lineCount = 0;
  let bundleCount = 0;
  for (const [key, use] of uses) {
    const list = strandsOf.get(key)!;
    list.forEach((st, j) => {
      lineCount++;
      const many = st.names.length > 1;
      if (many) bundleCount++;
      const who = many ? `${st.names.length}: ${st.names.join(", ")}` : st.names[0];
      if (!use.b) {
        const y = mid(0) + st.off;
        strokes.push(`<path class="strand gap" stroke="${st.color}" stroke-width="${Math.max(1, st.w - 0.4)}" d="M${use.a.x0},${y} L${use.a.x1},${y}"><title>${esc(who)}</title></path>`);
        const leave = use.members
          .filter((ti) => st.names.includes(traced[ti].name))
          .map((ti) => ({ t: traced[ti], n: use.a.regionKs.filter((k) => traced[ti].ri >= 0 && P.depart[traced[ti].ri].has(k)).length }))
          .filter((x) => x.n);
        if (leave.length) {
          const says = leave.map((x) => `${x.t.name} leaves the reference's walk at ${x.n} site${x.n > 1 ? "s" : ""}`).join("\n");
          const cx = (use.a.x0 + use.a.x1) / 2 + (j - (list.length - 1) / 2) * 7;
          strokes.push(`<circle class="hidden-marker" stroke="${many ? BUNDLE_INK : st.color}" cx="${cx}" cy="${y}" r="${st.w >= 2 ? 3.2 : 2.6}"><title>${esc(says)} in this stretch</title></circle>`);
        }
        return;
      }
      const e = linkOf(use.a, use.b);
      const d = route(e, st.off);
      const real = kinds.get(key);
      casings.push(`<path class="strand-casing" stroke-width="${st.w + 1.6}" d="${d}"/>`);
      strokes.push(`<path class="strand" stroke="${st.color}" stroke-width="${st.w}" d="${d}"><title>${esc(who)}${real ? `\n${esc(tipOf(real))}` : ""}</title></path>`);
    });
  }
  for (const one of casings) push(one);
  for (const one of strokes) push(one);

  /* Merged: "×N" on a shared strand where it starts: at the start of the
     walk, after a stretch left out where its members changed, where it
     parts from a larger bundle, and where single strands join into a bundle
     that is not the whole trunk; the last two with a dot in each member's
     colour. Not where the trunk only loses or regains one coloured strand.
     Written over the node row, since the strand runs at the bases' height. */
  const bcounts: string[] = [];
  if (ui.merge) {
    const segs = new Map<string, Seg>();
    const segOf = (key: string, kind: Seg["kind"], a: Item, b: Item | undefined): Seg => {
      let seg = segs.get(key);
      if (!seg) {
        seg = { key, kind, a, b, members: [], slot: 0 };
        segs.set(key, seg);
      }
      return seg;
    };
    traced.forEach((t, ti) => {
      for (let q = 0; q < t.seen.length; q++) {
        const it = items.get(t.seen[q])!;
        t.segs.push(segOf(`N${it.key}`, it.kind === "fold" ? "fold" : "node", it, undefined));
        if (q + 1 < t.seen.length) {
          const nx = items.get(t.seen[q + 1])!;
          if (it.kind === "fold" || nx.kind === "fold") continue;
          t.segs.push(segOf(`E${it.key}>${nx.key}`, "link", it, nx));
        }
      }
      for (const sg of new Set(t.segs)) sg.members.push(ti);
    });
    const namesOf = (sg: Seg) => sg.members.map((ti) => traced[ti].name);
    const sameSet = (p: Seg, q: Seg) => p.members.length === q.members.length && p.members.every((x) => q.members.includes(x));
    const inOf = new Map<string, Set<Seg>>();
    const outOf = new Map<string, Set<Seg>>();
    const addTo = (map: Map<string, Set<Seg>>, key: string, sg: Seg) => (map.get(key) ?? map.set(key, new Set()).get(key)!).add(sg);
    for (const t of traced) {
      for (let q = 1; q < t.segs.length; q++) {
        const prev = t.segs[q - 1];
        const sg = t.segs[q];
        if (prev.kind === "node" && sg.kind !== "node") addTo(outOf, prev.a.key, sg);
        if (sg.kind === "node" && prev.kind !== "node") addTo(inOf, sg.a.key, prev);
      }
    }
    for (const t of traced) {
      for (let q = 1; q < t.segs.length; q++) {
        const prev = t.segs[q - 1];
        const sg = t.segs[q];
        if (prev.kind !== "node" || sg.kind === "node") continue;
        const node = segs.get(`N${prev.a.key}`);
        if (!node || sg.members.length < 2) continue;
        const outs = [...(outOf.get(prev.a.key) ?? [])];
        const ins = inOf.get(prev.a.key) ?? new Set<Seg>();
        const top = Math.max(...outs.map((o) => o.members.length), 0);
        const unique = outs.filter((o) => o.members.length === top).length === 1;
        const behind = q >= 2 ? t.segs[q - 2] : null;
        if (q === 1 || (behind && behind.kind === "fold" && !sameSet(behind, sg))) sg.label = true;
        if (!sameSet(node, sg) && !(unique && sg.members.length === top)) {
          sg.label = true;
          sg.dots = true;
        }
        if (ins.size > 1 && sameSet(node, sg) && sg.members.length * 2 <= traced.length) {
          sg.label = true;
          sg.dots = true;
        }
        if (sg.label && sg.kind === "link" && (sg.b!.kind === "alt" || kinds.get(`${sg.a.key}>${sg.b!.key}`)?.kind === "arc")) sg.dots = true;
      }
    }
    for (const sg of segs.values()) {
      if (!sg.label || sg.done) continue;
      sg.done = true;
      let x = sg.a.x1 + 2;
      let y = laneTop(sg.a.lane) - 3;
      if (sg.kind === "fold") {
        x = sg.a.x0 + 3;
        y = laneTop(0) - 3;
      } else {
        const e = kinds.get(`${sg.a.key}>${sg.b!.key}`);
        if (e && e.kind === "arc") {
          x = sg.a.x1 + Math.min(34, (sg.b!.x0 - sg.a.x1) / 2) + 4;
          y = apexOf(e, null) - 4;
        }
      }
      let mark = `<text class="bcount" x="${x}" y="${y}">×${sg.members.length}<title>${esc(namesOf(sg).join(", "))}</title></text>`;
      if (sg.dots) {
        sg.members.forEach((ti, j) => {
          mark += `<circle class="bdot" cx="${x + 15 + j * 5.5}" cy="${y - 3}" r="2.3" fill="${traced[ti].color}"><title>${esc(traced[ti].name)}</title></circle>`;
        });
      }
      bcounts.push(mark);
    }
  }
  /* Each haplotype's connectors, thicker in its own colour, ready to be
     lit while its tag is pointed at: traced or not. A traced one's lie on
     its own strands; another's on the connectors' middle lines. */
  const lit: string[] = [];
  for (const name of ui.lightable) {
    const reads = siteHapReads(s, name);
    if (!reads) continue;
    const ds: string[] = [];
    const gaps: string[] = [];
    const done = new Set<string>();
    for (const ri of reads) {
      const seen = seenOf(ri);
      for (let q = 0; q < seen.length; q++) {
        const it = items.get(seen[q])!;
        if (it.kind === "fold" && !done.has(`F${it.key}`)) {
          done.add(`F${it.key}`);
          const y = mid(0) + offOf(`F${it.key}`, name);
          gaps.push(`M${it.x0},${y} L${it.x1},${y}`);
        }
        if (q + 1 < seen.length) {
          const nx = items.get(seen[q + 1])!;
          const key = `${it.key}>${nx.key}`;
          if (it.kind === "fold" || nx.kind === "fold" || done.has(key)) continue;
          done.add(key);
          ds.push(route(linkOf(it, nx), offOf(key, name)));
        }
      }
    }
    const col = siteHapColor(s, name);
    lit.push(`<g class="lit" data-lit="${esc(name)}"><path class="casing lit-line" d="${ds.join(" ")}"/><path class="trace lit-line" stroke="${col}" d="${ds.join(" ")}"/>${gaps.length ? `<path class="trace-gap lit-line" stroke="${col}" d="${gaps.join(" ")}"/>` : ""}</g>`);
  }
  /* A fold's hit area, over the lines. */
  for (const f of folds) {
    const says = [f.bp ? `${fmt(f.bp)} bp` : "", f.sites ? `${f.sites} site${f.sites > 1 ? "s" : ""}` : ""].filter(Boolean).join(", ");
    push(`<rect class="fold" data-fold="${f.key}" x="${f.x0 + 2}" y="${laneTop(0) - 6}" width="${Math.max(0, f.x1 - f.x0 - 4)}" height="${H + 40}" rx="4"><title>${says} not drawn: click to open</title></rect>`);
  }
  for (const one of bcounts) push(one);
  for (const one of lit) push(one);

  /* The card's own site, where it holds no smaller ones: its place and
     kind on its area's top border, or under it where an arc or a line is in
     the way. The smaller sites inside a nested one have no label (the user,
     2026-12-23: "the read number, bp size, node id , region makes
     everything clutter"): a node's note says its site's place. */
  const taken: Array<{ x0: number; x1: number; y0: number; y1: number }> = [];
  const textW = (str: string, px = 6.05) => str.length * px;
  const isFree = (b: { x0: number; x1: number; y0: number; y1: number }) => !taken.some((p) => b.x0 < p.x1 && p.x0 < b.x1 && b.y0 < p.y1 && p.y0 < b.y1);
  for (const it of items.values()) {
    if (it.kind === "fold") {
      taken.push({ x0: (it.x0 + it.x1) / 2 - 26, x1: (it.x0 + it.x1) / 2 + 26, y0: laneTop(0) + H + 2, y1: laneTop(0) + H + 16 });
      continue;
    }
    const cx = it.x0 + it.w / 2;
    if (it.shortened) taken.push({ x0: cx - 18, x1: cx + 18, y0: laneTop(it.lane) + boxH(it) + 3, y1: laneTop(it.lane) + boxH(it) + 14 });
  }
  for (const a of arcs) {
    const rr = Math.min(34, (a.v.x0 - a.u.x1) / 2);
    const reach = reachOf(a.key);
    const top = apexOf(a, null) - 3 - reach;
    taken.push({ x0: a.u.x1 + rr * 0.6, x1: a.v.x0 - rr * 0.6, y0: top, y1: apexOf(a, null) + 3 + reach });
    taken.push({ x0: a.u.x1, x1: a.u.x1 + rr, y0: top, y1: laneTop(0) });
    taken.push({ x0: a.v.x0 - rr, x1: a.v.x0, y0: top, y1: laneTop(0) });
  }
  const labels: Array<{ ar: Area; cx: number; y: number; place: string; word?: string }> = [];
  const place = (ar: Area, ys: number[], texts: Array<{ place: string; word?: string }>) => {
    for (const y of ys) {
      for (const tx of texts) {
        const w = textW(tx.place) + (tx.word ? 5 + textW(tx.word, 5.6) : 0) + 4;
        const cx = Math.max(w / 2 + 2, Math.min(width - w / 2 - 2, (ar.xa + ar.xb) / 2));
        const b = { x0: cx - w / 2, x1: cx + w / 2, y0: y - 5, y1: y + 5.5 };
        if (isFree(b)) {
          taken.push(b);
          labels.push({ ar, cx, y, ...tx });
          return true;
        }
      }
    }
    return false;
  };
  for (const ar of Lo.outer ? [] : areas) {
    if (ar.cls === "plain") {
      const under = Math.max(...ar.inside.map((it) => laneTop(it.lane) + boxH(it))) + 13;
      if (!place(ar, [under, under + 11, under + 22, under + 33], [{ place: ar.text }])) labels.push({ ar, cx: (ar.xa + ar.xb) / 2, y: under + 44, place: ar.text });
    } else if (!place(ar, [ar.ya, ar.yb, ar.yb + 12, ar.yb + 24], [{ place: ar.text, word: ar.word }, { place: ar.text }])) labels.push({ ar, cx: (ar.xa + ar.xb) / 2, y: ar.yb + 36, place: ar.text });
  }
  /* A crowded area says how many alleles it does not draw. */
  const notes: Array<{ x: number; y: number; text: string }> = [];
  for (const k of Lo.open) {
    if (!P.crowded[k]) continue;
    const shown = new Set<string>();
    for (const ri of Lo.interest) if (ri >= 0 && s.readings[ri].count && P.depart[ri].has(k)) shown.add(P.depart[ri].get(k)!);
    const hidden = P.ways[k] - 1 - shown.size;
    const a = items.get(s.refPath[P.regions[k].a]);
    const b = items.get(s.refPath[P.regions[k].b]);
    if (hidden <= 0 || !a || !b) continue;
    const text = `${fmt(hidden)} more allele${hidden > 1 ? "s" : ""}`;
    const ar = areas.find((one) => one.k === k);
    const w = textW(text) + 4;
    const cx = Math.max(w / 2 + 2, Math.min(width - w / 2 - 2, (a.x1 + b.x0) / 2));
    let y = (ar ? ar.yb : laneTop(0) + H) + 13;
    while (!isFree({ x0: cx - w / 2, x1: cx + w / 2, y0: y - 5, y1: y + 5.5 }) && y < laneTop(Lo.maxLane) + H + 80) y += 11;
    taken.push({ x0: cx - w / 2, x1: cx + w / 2, y0: y - 5, y1: y + 5.5 });
    notes.push({ x: cx, y, text });
  }
  for (const nt of notes) push(`<text class="bp more-alleles" x="${nt.x}" y="${nt.y + 3.5}">${nt.text}<title>Not drawn here: find a haplotype to see its allele</title></text>`);
  for (const lb of labels) push(`<text class="pos pos-${lb.ar.cls} on-edge" x="${lb.cx}" y="${lb.y + 3.5}">${lb.place}${lb.word ? ` <tspan class="kind">${lb.word}</tspan>` : ""}</text>`);
  const bottom = Math.max(laneTop(Lo.maxLane) + H + 24, ...areas.map((ar) => ar.yb + 4), ...labels.map((lb) => lb.y + 6), ...notes.map((nt) => nt.y + 6)) + 6;
  /* The borders, behind everything: each area's. The site's own extent,
     where it holds smaller sites, has no border (the user, 2026-12-24:
     first "only the insides bordered as nested", then "remove the outer
     border"); its place is written over its left end. */
  const borders: string[] = [];
  if (Lo.outer) {
    const L0 = items.get(P.L)!;
    const top = laneTop(0) - 14 - Lo.maxDepth * 16 - (Lo.anyArcLabel ? 22 : 10);
    push(`<text class="pos pos-outer" x="${L0.x1 + 14}" y="${top + 3.5}" style="text-anchor:start">${placeOf(0, n)}</text>`);
  }
  for (const ar of areas) borders.push(`<rect class="area area-${ar.cls}" x="${ar.xa}" y="${ar.ya}" width="${ar.xb - ar.xa}" height="${ar.yb - ar.ya}" rx="6"><title>${ar.text} · ${P.ways[ar.k]} alleles</title></rect>`);
  parts[areaSlot] = borders.join("");
  const height = bottom + 14 + (Lo.groups.length ? 22 : 0);

  /* A stretch the reader opened: a thin bracket under it with a "−" that
     folds it again. */
  for (const g of Lo.groups) {
    const its = [...items.values()].filter((it) => it.kind !== "fold" && g.ks.some((k) => (it.kind === "ref" && it.k >= P.regions[k].a && it.k <= P.regions[k].b) || (it.kind === "alt" && Lo.homeOf.get(it.id) === k)));
    if (!its.length) continue;
    const xa = Math.min(...its.map((it) => it.x0));
    const xb = Math.max(...its.map((it) => it.x1));
    const y = bottom + 16;
    const cx = (xa + xb) / 2;
    push(`<g class="refold" data-refold="${g.idx}"><title>Fold this stretch again</title><path d="M${xa},${y - 5} V${y} H${xb} V${y - 5}"/><circle cx="${cx}" cy="${y}" r="7"/><path class="minus" d="M${cx - 3.5},${y} H${cx + 3.5}"/></g>`);
  }

  /* The clicked node: a ring, and a note beside it where it covers no
     other node (the user, 2026-12-23: "read amount and node id dont need
     to show clicking the node will show the read"). */
  const picked = ui.node ? items.get(ui.node) : undefined;
  if (picked && picked.kind !== "fold") {
    const it = picked;
    const ar = areas.find((one) => one.inside.includes(it));
    const rows: Array<[string, string]> = [
      [`${fmt(cntOf(it))} of ${fmt(s.visitTotal)} haplotypes`, "note-lead"],
      [it.chain ? `${it.label} · ${fmt(lenOf(it))} bp` : `node ${it.id} · ${fmt(lenOf(it))} bp`, "note-line"],
      ...(ar ? [[`${ar.text}${ar.word ? ` · ${ar.word}` : ""}`, "note-line"] as [string, string]] : []),
    ];
    const w = Math.max(...rows.map(([str, cls]) => str.length * (cls === "note-lead" ? 6.7 : 6.05))) + 16;
    const h = rows.length * 13 + 9;
    const top = laneTop(it.lane);
    const cx = it.x0 + it.w / 2;
    const clampX = (v: number) => Math.max(3, Math.min(width - w - 3, v));
    const spots = (
      [
        [clampX(cx - w / 2), top + boxH(it) + 7],
        [clampX(cx - w / 2), top - 7 - h],
        [it.x1 + 8, top + boxH(it) / 2 - h / 2],
        [it.x0 - 8 - w, top + boxH(it) / 2 - h / 2],
      ] as Array<[number, number]>
    ).filter(([px, py]) => px >= 3 && px + w <= width - 3 && py >= 3 && py + h <= height - 3);
    const others = [...items.values()].filter((o) => o !== it && o.kind !== "fold");
    const clear = ([px, py]: [number, number]) => !others.some((o) => px < o.x1 + 2 && o.x0 - 2 < px + w && py < laneTop(o.lane) + boxH(o) + 2 && laneTop(o.lane) - 2 < py + h);
    const [x, y] = spots.find(clear) ?? spots[0] ?? [clampX(cx - w / 2), top + boxH(it) + 7];
    push(`<rect class="n-picked" x="${it.x0 - 1.5}" y="${top - 1.5}" width="${it.w + 3}" height="${boxH(it) + 3}" rx="3"/>`);
    push(`<g class="note"><rect class="note-box" x="${x}" y="${y}" width="${w}" height="${h}" rx="5"/>${rows.map(([str, cls], i) => `<text class="${cls}" x="${x + 8}" y="${y + 15 + i * 13}">${esc(str)}</text>`).join("")}</g>`);
  }

  const svg = `<svg class="draw pgv-site-svg" xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${parts.join("")}</svg>`;
  const boxes = [...items.values()].map((it) => ({ key: it.key, fold: it.kind === "fold", x0: it.x0, x1: it.x1, y0: laneTop(it.lane), y1: laneTop(it.lane) + (it.kind === "fold" ? H : boxH(it)) }));
  return {
    svg,
    width,
    height,
    folds: Object.fromEntries(folds.map((f) => [f.key, f.regionKs])),
    info: {
      nodes: boxes.filter((b) => !b.fold).length,
      folds: folds.length,
      open: Lo.open.size,
      candidates: Lo.candidates,
      traced: traced.length,
      budget,
      chains: [...items.values()].filter((it) => it.chain).length,
      lines: lineCount,
      bundles: bundleCount,
      broken: brokenTraced,
      boxes,
    },
  };
}
