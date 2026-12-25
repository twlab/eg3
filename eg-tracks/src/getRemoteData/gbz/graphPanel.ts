/* The graph panel's data for a band (claude-memory PLAN-graph-panel.md): the reference's steps,
   the nodes off the reference and the links, each with how many haplotypes read it, and the
   band's sites. Read off what the tally already holds of the band (countCarriers): the walks
   read in sets (sets.ts) and the reads of the walks read one at a time (pointer.ts siteReads).
   Every haplotype is counted alike, the reference's own sample left out as the tally leaves it.

   Places are bases from the contig's start. Everything is typed arrays: the reply is copied
   between the worker and the page as a few buffers. */
import { encodeNode, nodeId } from "./codec";
import type { PointerAxis } from "./pointer";
import type { PlainSets } from "./sets";

export interface GraphPanelData {
  /** Haplotypes counted in the band. */
  haplotypes: number;
  /** Where the first reference step starts; the steps follow one another. */
  refStart: number;
  /** The reference's steps: node id, bases, 1 where read on the reverse strand. */
  refId: Int32Array;
  refLen: Int32Array;
  refRev: Uint8Array;
  /** The nodes off the reference a counted walk reads between two reference steps, by id. */
  nodeId: Int32Array;
  nodeLen: Int32Array;
  nodeHaps: Int32Array;
  /** The links those walks take, as handles (2 * node id, plus 1 for the reverse strand), by
      `from` and then `to`. A link between two reference steps that do not follow one another is
      a deletion. The links between following reference steps are not listed. */
  linkFrom: Int32Array;
  linkTo: Int32Array;
  linkHaps: Int32Array;
  /** The sites, by start and then end: first base after the left anchor, reference bases
      between the anchors, haplotypes reading every reference step between them. */
  siteFrom: Int32Array;
  siteRef: Int32Array;
  siteStraight: Int32Array;
  /** Site i's ways off the reference are entries siteWay0[i] to siteWay0[i + 1] of wayBases and
      wayHaps, the way most haplotypes read first. */
  siteWay0: Int32Array;
  wayBases: Int32Array;
  wayHaps: Int32Array;
}

/** A walk's reads as the pointer gives them (pointer.ts SiteReads), as far as they are used here. */
interface WalkReads {
  anchors: Set<number>;
  bubbles: Array<{ k0: number; k1: number; version: Array<{ node: string; reverse: boolean }> }>;
}

export interface GraphPanelInput<P> {
  /** The walks read in sets; null when none is. */
  sets: PlainSets | null;
  axis: PointerAxis;
  /** Where each reference step starts; only the first is used. */
  refPos: number[];
  /** A node's bases on its forward strand. */
  seq: (id: string) => string | undefined;
  /** A trace's haplotype, as an index into `hapKeys`; -1 for a walk not read in sets. */
  hapOfTrace: Int32Array;
  /** Every haplotype with a walk in the band, the reference's included. */
  hapKeys: string[];
  /** The walks read one at a time, with their reads. */
  walksRead: P[];
  readsOf: Map<P, WalkReads>;
  keyOf: (path: P) => string;
  refSample: string | null;
}

export function graphPanelOf<P>(input: GraphPanelInput<P>): GraphPanelData {
  const { sets, axis, refPos, seq, hapOfTrace, hapKeys, walksRead, readsOf, keyOf, refSample } = input;
  const steps = axis.steps;
  const total = hapKeys.length;
  const lengths = new Map<string, number>();
  const lenOf = (id: string): number => {
    let n = lengths.get(id);
    if (n === undefined) lengths.set(id, (n = (seq(id) ?? "").length));
    return n;
  };
  /* Where each reference step starts, and one more for the end. */
  const pos = new Float64Array(steps.length + 1);
  pos[0] = refPos[0] ?? 0;
  for (let k = 0; k < steps.length; k++) pos[k + 1] = pos[k] + lenOf(steps[k].id);
  const handleOfStep = (k: number) => encodeNode(Number(steps[k].id), steps[k].reverse);

  /* A set of haplotypes as bits. */
  const words = Math.max(1, Math.ceil(total / 32));
  const countBits = (bits: Uint32Array) => {
    let n = 0;
    for (let w of bits) for (; w; w &= w - 1) n++;
    return n;
  };

  /* ── The sites: each pair of anchors with every different way between them ─── */
  type Way = { trail: number[]; bits: Uint32Array };
  type Site = { k0: number; k1: number; ways: Map<string, Way>; straight: Uint32Array | null };
  const STEPS = steps.length + 1;
  const found = new Map<number, Site>();
  const siteAt = (k0: number, k1: number) => {
    let site = found.get(k0 * STEPS + k1);
    if (!site) found.set(k0 * STEPS + k1, (site = { k0, k1, ways: new Map(), straight: null }));
    return site;
  };
  const wayOf = (site: Site, trail: number[]) => {
    const key = trail.join(",");
    let way = site.ways.get(key);
    if (!way) site.ways.set(key, (way = { trail, bits: new Uint32Array(words) }));
    return way;
  };
  if (sets) {
    for (const reads of sets.pairs.values()) {
      const site = siteAt(reads[0].k0, reads[0].k1);
      for (const read of reads) {
        if (!read.n) continue;
        const way = wayOf(site, read.trail);
        sets.each(read, (trace) => {
          const h = hapOfTrace[trace];
          if (h >= 0) way.bits[h >>> 5] |= 1 << (h & 31);
        });
      }
    }
  }
  /* The walks read one at a time: a stretch on the other strand, a further pass. */
  const hapIndex = new Map<string, number>(hapKeys.map((key, i) => [key, i]));
  const oneByOne: Array<{ h: number; reads: WalkReads }> = [];
  for (const path of walksRead) {
    const key = keyOf(path);
    if (refSample !== null && key.split("#")[0] === refSample) continue;
    const h = hapIndex.get(key);
    const reads = readsOf.get(path);
    if (h === undefined || !reads) continue;
    oneByOne.push({ h, reads });
    for (const bubble of reads.bubbles) {
      const { k0, k1 } = bubble;
      if (!(k0 >= 0) || !(k1 < steps.length) || !(k1 > k0)) continue;
      const way = wayOf(siteAt(k0, k1), bubble.version.map((step) => encodeNode(Number(step.node), step.reverse)));
      way.bits[h >>> 5] |= 1 << (h & 31);
    }
  }
  const hasReader = (way: Way) => way.bits.some((w) => w !== 0);
  const list = [...found.values()].filter((site) => [...site.ways.values()].some(hasReader));

  /* Straight: the sets' own answer, then each walk read one at a time that anchors every
     reference step from the one anchor to the other with no bubble leaving between them
     (pointer.ts readsSite). */
  for (const site of list) site.straight = new Uint32Array(words);
  if (sets) {
    for (const site of list) {
      const bits = site.straight!;
      sets.eachStraight(site.k0, site.k1, (trace) => {
        const h = hapOfTrace[trace];
        if (h >= 0) bits[h >>> 5] |= 1 << (h & 31);
      });
    }
  }
  if (oneByOne.length) {
    const anchored = new Int32Array(STEPS + 1);
    const bubbled = new Int32Array(STEPS + 1);
    for (const { h, reads } of oneByOne) {
      anchored.fill(0);
      bubbled.fill(0);
      for (const k of reads.anchors) if (k >= 0 && k < STEPS) anchored[k + 1] = 1;
      for (const bubble of reads.bubbles) if (bubble.k0 >= 0 && bubble.k0 < STEPS) bubbled[bubble.k0 + 1] = 1;
      for (let k = 1; k <= STEPS; k++) {
        anchored[k] += anchored[k - 1];
        bubbled[k] += bubbled[k - 1];
      }
      for (const site of list) {
        if (anchored[site.k1 + 1] - anchored[site.k0] === site.k1 - site.k0 + 1 && bubbled[site.k1] - bubbled[site.k0] === 0) {
          site.straight![h >>> 5] |= 1 << (h & 31);
        }
      }
    }
  }

  /* ── The nodes and links the ways take ──────────────────────────────────────── */
  const nodeBits = new Map<number, Uint32Array>();
  /* The links by the handle they leave, then the handle they reach. */
  const linkBits = new Map<number, Map<number, Uint32Array>>();
  const bitsOf = (map: Map<number, Uint32Array>, key: number) => {
    let bits = map.get(key);
    if (!bits) map.set(key, (bits = new Uint32Array(words)));
    return bits;
  };
  const linkOf = (from: number, to: number) => {
    let out = linkBits.get(from);
    if (!out) linkBits.set(from, (out = new Map()));
    return bitsOf(out, to);
  };
  const orInto = (into: Uint32Array, from: Uint32Array) => {
    for (let w = 0; w < words; w++) into[w] |= from[w];
  };
  for (const site of list) {
    const first = handleOfStep(site.k0);
    const last = handleOfStep(site.k1);
    for (const way of site.ways.values()) {
      if (!hasReader(way)) continue;
      let before = first;
      for (const handle of way.trail) {
        orInto(linkOf(before, handle), way.bits);
        orInto(bitsOf(nodeBits, nodeId(handle)), way.bits);
        before = handle;
      }
      orInto(linkOf(before, last), way.bits);
    }
  }

  /* ── Written as arrays ──────────────────────────────────────────────────────── */
  const sites = list
    .map((site) => {
      const ways = [...site.ways.values()]
        .filter(hasReader)
        .map((way) => ({ bases: way.trail.reduce((sum, handle) => sum + lenOf(String(nodeId(handle))), 0), haps: countBits(way.bits) }))
        .sort((a, b) => b.haps - a.haps || a.bases - b.bases);
      return { from: pos[site.k0 + 1], to: pos[site.k1], straight: countBits(site.straight!), ways };
    })
    .sort((a, b) => a.from - b.from || a.to - b.to);
  const wayCount = sites.reduce((sum, site) => sum + site.ways.length, 0);
  const siteFrom = new Int32Array(sites.length);
  const siteRef = new Int32Array(sites.length);
  const siteStraight = new Int32Array(sites.length);
  const siteWay0 = new Int32Array(sites.length + 1);
  const wayBases = new Int32Array(wayCount);
  const wayHaps = new Int32Array(wayCount);
  let w = 0;
  sites.forEach((site, i) => {
    siteFrom[i] = site.from;
    siteRef[i] = site.to - site.from;
    siteStraight[i] = site.straight;
    siteWay0[i] = w;
    for (const way of site.ways) {
      wayBases[w] = way.bases;
      wayHaps[w] = way.haps;
      w++;
    }
  });
  siteWay0[sites.length] = w;

  const nodes = [...nodeBits.keys()].sort((a, b) => a - b);
  const links: Array<[number, number, number]> = [];
  for (const from of [...linkBits.keys()].sort((a, b) => a - b)) {
    const out = linkBits.get(from)!;
    for (const to of [...out.keys()].sort((a, b) => a - b)) links.push([from, to, countBits(out.get(to)!)]);
  }
  return {
    haplotypes: total,
    refStart: pos[0],
    refId: Int32Array.from(steps, (step) => Number(step.id)),
    refLen: Int32Array.from(steps, (step) => lenOf(step.id)),
    refRev: Uint8Array.from(steps, (step) => (step.reverse ? 1 : 0)),
    nodeId: Int32Array.from(nodes),
    nodeLen: Int32Array.from(nodes, (id) => lenOf(String(id))),
    nodeHaps: Int32Array.from(nodes, (id) => countBits(nodeBits.get(id)!)),
    linkFrom: Int32Array.from(links, (link) => link[0]),
    linkTo: Int32Array.from(links, (link) => link[1]),
    linkHaps: Int32Array.from(links, (link) => link[2]),
    siteFrom,
    siteRef,
    siteStraight,
    siteWay0,
    wayBases,
    wayHaps,
  };
}
