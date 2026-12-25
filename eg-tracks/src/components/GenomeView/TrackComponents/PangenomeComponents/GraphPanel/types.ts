/* The graph panel under the genome navigator: what it is drawn from.
   Two sources. Close in, a band of the graph itself (the worker's reply). Zoomed out, the sites of
   the files made ahead. Places are bases from the contig's start, counted from 0. */

/** A band of the graph with haplotype counts: the reference's steps, the nodes off the reference,
    the links, and the band's sites. Every array is plain numbers, so the reply costs nothing to
    send between the worker and the page. */
export interface GraphBand {
  kind: "band";
  contig: string;
  /** Haplotypes counted in the band: the top of the colour scale. */
  haplotypes: number;
  /** Where the first reference step starts. The steps follow one another without a gap. */
  refStart: number;
  /** Node id of each reference step, in the reference's order. */
  refId: Int32Array;
  /** Its bases. */
  refLen: Int32Array;
  /** 1 where the reference reads the node on its reverse strand. */
  refRev: Uint8Array;
  /** The nodes off the reference that a counted walk reads between two reference steps. */
  nodeId: Int32Array;
  /** Their bases. */
  nodeLen: Int32Array;
  /** Haplotypes that read each. */
  nodeHaps: Int32Array;
  /** The links those walks take. An end is a handle: 2 * node id, plus 1 for the reverse strand.
      A link between two reference steps that do not follow one another is a deletion. The links
      between following reference steps are not listed. */
  linkFrom: Int32Array;
  linkTo: Int32Array;
  /** Haplotypes over each link. */
  linkHaps: Int32Array;
  /** The band's sites, by start and then end. A site is the stretch between two reference steps
      (its anchors) that haplotypes read in two or more ways. */
  /** First base after the left anchor. */
  siteFrom: Int32Array;
  /** Reference bases between the anchors: 0 at an insertion point. */
  siteRef: Int32Array;
  /** Haplotypes that read every reference step between the anchors. */
  siteStraight: Int32Array;
  /** Site i's ways off the reference are wayBases/wayHaps[siteWay0[i] .. siteWay0[i + 1]),
      the way most haplotypes read first. One entry more than there are sites. */
  siteWay0: Int32Array;
  /** Bases of each way. */
  wayBases: Int32Array;
  /** Haplotypes on each way. */
  wayHaps: Int32Array;
}

/** One row of the files made ahead (PLAN-graph-files.md): a site of 50 bases or more. */
export interface FileSite {
  /** First base after the left anchor. */
  from: number;
  /** Start of the right anchor: equal to `from` at an insertion point. */
  to: number;
  /** Bases of the longest way, the reference's own included. */
  size: number;
  /** Different ways off the reference. */
  ways: number;
  /** Bases of the way most haplotypes read, off the reference. */
  topBases: number;
  /** Haplotypes on that way. */
  topHaplotypes: number;
  /** Haplotypes off the reference on any way. */
  off: number;
  /** Haplotypes reading every reference node between the anchors. */
  straight: number;
  /** Haplotypes with a walk there. */
  present: number;
  /** Haplotypes on a way with no bases where the reference has bases: a deletion. */
  deleted: number;
}

/** A stretch of a contig read from the files: its sites of 50 bases or more (or of 1 kb or more,
    when the stretch is wide) and how many smaller sites start in each bin. */
export interface FileSites {
  kind: "files";
  contig: string;
  /** The stretch that was read. */
  from: number;
  to: number;
  /** Haplotypes in the pangenome: the top of the colour scale. */
  haplotypes: number;
  /** The smallest site size in `sites`: 50, or 1,000 when the wide file was read. */
  listedFrom: number;
  /** By start and then end. */
  sites: FileSite[];
  /** Sites not in `sites`, counted: bin i covers binBases bases from binStart + i * binBases.
      A count can be a fraction when the bin comes from a zoomed-out read. */
  binStart: number;
  binBases: number;
  binCount: Float32Array;
  /** Small sites a base over the whole contig, at its 5th and 95th percentile: the ridge's scale,
      so that it does not change while panning. */
  ridgeLow: number;
  ridgeHigh: number;
}

export type GraphSource = GraphBand | FileSites;

/** What the panel shows: `bases` bases from `start`, over `width` CSS pixels. */
export interface GraphView {
  start: number;
  bases: number;
  width: number;
}
